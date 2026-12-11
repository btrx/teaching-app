// How grades are calculated (agreed with the teacher, see docs/PLAN.md, Phase 3).

const round1 = (x) => Math.round(x * 10) / 10;

/** Semester for a date: January–June is Genap, July–December is Ganjil. */
export function semesterOf(date = new Date()) {
  return date.getMonth() < 6 ? 'genap' : 'ganjil';
}

/**
 * The score that counts for one task, or null when it is not graded yet.
 * - A task marked "missing" with no score counts as 0.
 * - A remedial score replaces a lower original score, but counts for at most the KKTP.
 */
export function effectiveScore(sub, kktp) {
  if (!sub) return null;
  let score = sub.score ?? (sub.status === 'missing' ? 0 : null);
  if (sub.remedial_score != null) {
    const remedial = kktp != null ? Math.min(sub.remedial_score, kktp) : sub.remedial_score;
    score = Math.max(score ?? 0, remedial);
  }
  return score;
}

/**
 * Loads and calculates the grade book for one class + subject + semester from the database.
 * Returns null when the class does not take that subject. Used by /api/grades/book and the dashboard.
 */
export function gradeBookLoader(db) {
  const categoriesOf = db.prepare('SELECT id, name, weight FROM grade_categories WHERE subject_id = ? ORDER BY position, id');
  const getCourse = db.prepare(`
    SELECT co.id AS course_id, c.id AS class_id, c.name AS class_name, c.academic_year,
      s.id AS subject_id, s.name AS subject_name, s.kktp
    FROM courses co JOIN classes c ON c.id = co.class_id JOIN subjects s ON s.id = co.subject_id
    WHERE co.class_id = ? AND co.subject_id = ?`);
  const tasksOf = db.prepare(`
    SELECT t.id, t.title, t.category_id, t.meeting_no, tc.due_at
    FROM task_courses tc JOIN tasks t ON t.id = tc.task_id
    LEFT JOIN grade_categories g ON g.id = t.category_id
    WHERE tc.course_id = ? AND t.semester = ?
    ORDER BY g.position, tc.due_at IS NULL, tc.due_at, t.created_at, t.id`);
  const studentsOf = db.prepare(`
    SELECT st.id, st.name, st.nis, st.nisn, e.absen_no
    FROM enrollments e JOIN students st ON st.id = e.student_id
    WHERE e.class_id = ?
    ORDER BY e.absen_no IS NULL, e.absen_no, st.name COLLATE NOCASE`);
  const subsOf = db.prepare('SELECT task_id, student_id, status, score, remedial_score FROM submissions WHERE course_id = ?');

  return (classId, subjectId, semester) => {
    const course = getCourse.get(classId, subjectId);
    if (!course) return null;
    const categories = categoriesOf.all(course.subject_id);
    const tasks = tasksOf.all(course.course_id, semester);
    const students = gradeBook({
      kktp: course.kktp, categories, tasks, students: studentsOf.all(course.class_id), subs: subsOf.all(course.course_id),
    });
    return { course, semester, kktp: course.kktp, categories, tasks, students };
  };
}

/**
 * Grade book for one class + subject + semester.
 * categories: [{ id, name, weight }]; tasks: [{ id, category_id }];
 * students: [{ id, ... }]; subs: [{ task_id, student_id, status, score, remedial_score }].
 * Returns students with per-task cells, per-category averages, the final grade and,
 * when there is a KKTP, whether they passed and which tasks are below it.
 */
export function gradeBook({ kktp, categories, tasks, students, subs }) {
  const byKey = new Map(subs.map((s) => [`${s.task_id}:${s.student_id}`, s]));

  return students.map((student) => {
    const cells = {};
    const perCategory = new Map(categories.map((c) => [c.id, []]));
    const below = [];
    for (const task of tasks) {
      const sub = byKey.get(`${task.id}:${student.id}`);
      const effective = effectiveScore(sub, kktp);
      cells[task.id] = {
        status: sub?.status ?? 'pending',
        score: sub?.score ?? null,
        remedial_score: sub?.remedial_score ?? null,
        effective,
      };
      if (effective == null) continue;
      perCategory.get(task.category_id)?.push(effective);
      if (kktp != null && effective < kktp) below.push(task.id);
    }

    const averages = {};
    let weighted = 0;
    let weights = 0;
    const present = [];
    for (const c of categories) {
      const list = perCategory.get(c.id);
      if (!list.length) { averages[c.id] = null; continue; }
      const avg = list.reduce((a, b) => a + b, 0) / list.length;
      averages[c.id] = round1(avg);
      present.push(avg);
      weighted += avg * c.weight;
      weights += c.weight;
    }
    // Weighted over the categories that have scores; if all their weights are 0, a plain average.
    const raw = !present.length ? null
      : weights > 0 ? weighted / weights
      : present.reduce((a, b) => a + b, 0) / present.length;
    const final = raw == null ? null : Math.round(raw);

    return {
      ...student,
      cells,
      averages,
      final,
      passed: final == null || kktp == null ? null : final >= kktp,
      below_kktp: below,
    };
  });
}
