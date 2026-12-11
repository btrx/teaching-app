import { Router } from 'express';
import { gradeBookLoader, semesterOf } from '../lib/grades.js';

// Counts, plus (Phase 2) tasks due within a week either side of now in active classes.
// Phase 4: students whose final grade this semester is below the KKTP ("Perlu remedial").
export function overviewRoutes(db) {
  const r = Router();

  const dueSoon = db.prepare(`
    SELECT tc.task_id, t.title, tc.course_id, c.id AS class_id, c.name AS class_name, s.name AS subject_name, tc.due_at,
      tc.due_at < strftime('%Y-%m-%d %H:%M', 'now', 'localtime') AS overdue,
      (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id) AS total,
      (SELECT COUNT(*) FROM submissions sub JOIN enrollments e ON e.student_id = sub.student_id AND e.class_id = c.id
        WHERE sub.task_id = tc.task_id AND sub.course_id = tc.course_id AND sub.status <> 'pending') AS recorded
    FROM task_courses tc
    JOIN tasks t ON t.id = tc.task_id
    JOIN courses co ON co.id = tc.course_id
    JOIN classes c ON c.id = co.class_id
    JOIN subjects s ON s.id = co.subject_id
    WHERE c.archived = 0 AND tc.due_at IS NOT NULL
      AND tc.due_at BETWEEN strftime('%Y-%m-%d %H:%M', 'now', 'localtime', '-7 days')
                        AND strftime('%Y-%m-%d %H:%M', 'now', 'localtime', '+7 days')
    ORDER BY tc.due_at, c.name
    LIMIT 50`);

  const loadBook = gradeBookLoader(db);
  const activeCourses = db.prepare(`
    SELECT co.class_id, co.subject_id FROM courses co
    JOIN classes c ON c.id = co.class_id JOIN subjects s ON s.id = co.subject_id
    WHERE c.archived = 0 AND s.kktp IS NOT NULL
    ORDER BY c.name COLLATE NOCASE, s.id`);

  // One group per class + subject that has students below the KKTP, lowest final grade first.
  function remedial(semester) {
    const groups = [];
    for (const { class_id, subject_id } of activeCourses.all()) {
      const book = loadBook(class_id, subject_id, semester);
      const students = book.students.filter((s) => s.passed === false)
        .map(({ id, name, absen_no, final }) => ({ id, name, absen_no, final }))
        .sort((a, b) => a.final - b.final);
      if (!students.length) continue;
      const { course } = book;
      groups.push({ class_id, class_name: course.class_name, subject_id, subject_name: course.subject_name, kktp: book.kktp, students });
    }
    return groups;
  }

  r.get('/', (_req, res) => {
    const counts = db.prepare(`
      SELECT
        (SELECT COUNT(*) FROM classes WHERE archived = 0) AS classes,
        (SELECT COUNT(DISTINCT e.student_id) FROM enrollments e
           JOIN classes c ON c.id = e.class_id WHERE c.archived = 0) AS students,
        (SELECT COUNT(*) FROM courses co JOIN classes c ON c.id = co.class_id WHERE c.archived = 0) AS courses
    `).get();
    const due = dueSoon.all().map(({ overdue, recorded, ...d }) => ({ ...d, overdue: !!overdue, pending: d.total - recorded }));
    const semester = semesterOf();
    res.json({ counts, due, semester, remedial: remedial(semester) });
  });

  r.get('/subjects', (_req, res) => {
    // With grading settings: KKTP and weighted categories (Phase 3).
    const rows = db.prepare(`
      SELECT s.id, s.code, s.name, s.kktp,
        (SELECT json_group_array(json_object('id', g.id, 'name', g.name, 'weight', g.weight))
           FROM (SELECT * FROM grade_categories WHERE subject_id = s.id ORDER BY position, id) g) AS categories
      FROM subjects s ORDER BY s.id`).all();
    res.json({ subjects: rows.map((s) => ({ ...s, categories: JSON.parse(s.categories) })) });
  });

  return r;
}
