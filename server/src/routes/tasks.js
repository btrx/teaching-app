import { Router } from 'express';
import { z } from 'zod';
import { HttpError, idOf, notFound, parse } from '../lib/http.js';
import {
  attachmentsFor, attachmentsInput, checkCourses, courseInfo, httpUrl, listFilter, meetingNo, optionalText,
  removeStoredFiles, storedFilesOf, syncAttachments,
} from '../lib/content.js';
import { semesterOf } from '../lib/grades.js';

export const STATUSES = ['pending', 'submitted', 'late', 'missing'];

// Due dates arrive as "2026-12-10T23:59" (datetime-local) or "2026-12-10 23:59"; stored with a space.
const dueAt = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}$/).nullish()
  .transform((v) => (v ? v.replace('T', ' ') : null));

const taskSchema = z.object({
  subject_id: z.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  kind: z.enum(['individual', 'group']).default('individual'),
  meeting_no: meetingNo,
  instructions: optionalText(20000),
  courses: z.array(z.object({ course_id: z.number().int().positive(), due_at: dueAt })).max(100).default([]),
  attachments: attachmentsInput,
  // Phase 3. Left out: the subject's first category / the semester of the earliest due date (or today).
  category_id: z.number().int().positive().nullish(),
  semester: z.enum(['ganjil', 'genap']).nullish(),
});

const scoreInput = z.number().min(0).max(100).nullable().optional();

// A field left out keeps its saved value; null or '' clears it.
const submissionsSchema = z.object({
  items: z.array(z.object({
    student_id: z.number().int().positive(),
    status: z.enum(STATUSES).optional(),
    note: z.string().trim().max(500).nullable().optional(),
    link: z.union([httpUrl, z.literal(''), z.null()]).optional(),
    score: scoreInput,
    remedial_score: scoreInput,
  })).min(1).max(300),
});

// Aliased "m" like materials, so listFilter() works for both.
const SELECT = `
  SELECT m.id, m.subject_id, s.name AS subject_name, m.title, m.kind, m.meeting_no, m.instructions,
    m.category_id, g.name AS category_name, m.semester, m.created_at, m.updated_at
  FROM tasks m JOIN subjects s ON s.id = m.subject_id LEFT JOIN grade_categories g ON g.id = m.category_id`;

// Per class: due date and how many enrolled students are in each status.
const COUNT = (status) => `(SELECT COUNT(*) FROM submissions sub
  JOIN enrollments e ON e.student_id = sub.student_id AND e.class_id = c.id
  WHERE sub.task_id = x.task_id AND sub.course_id = x.course_id AND sub.status = '${status}') AS ${status}`;
const COURSE_STATS = `, x.due_at,
  (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id) AS total,
  ${COUNT('submitted')}, ${COUNT('late')}, ${COUNT('missing')}`;

const withPending = (c) => ({ ...c, pending: Math.max(0, c.total - c.submitted - c.late - c.missing) });

export function taskRoutes(db, { uploadDir }) {
  const r = Router();

  function withDetails(rows) {
    const ids = rows.map((t) => t.id);
    const courses = courseInfo(db, 'task_courses', 'task_id', ids, COURSE_STATS);
    const files = attachmentsFor(db, 'task_id', ids);
    return rows.map((t) => ({ ...t, courses: courses.get(t.id).map(withPending), attachments: files.get(t.id) }));
  }

  function load(id) {
    const row = db.prepare(`${SELECT} WHERE m.id = ?`).get(id);
    if (!row) throw notFound();
    return withDetails([row])[0];
  }

  /**
   * Saves fields, classes and attachments. Classes that stay keep their student
   * records (only the due date changes); classes that are removed lose them.
   */
  function save(id, data) {
    db.prepare(`UPDATE tasks SET subject_id = ?, title = ?, kind = ?, meeting_no = ?, instructions = ?,
      category_id = ?, semester = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(data.subject_id, data.title, data.kind, data.meeting_no, data.instructions, data.category_id, data.semester, id);
    const keep = new Set(data.courses.map((c) => c.course_id));
    for (const { course_id } of db.prepare('SELECT course_id FROM task_courses WHERE task_id = ?').all(id)) {
      if (!keep.has(course_id)) db.prepare('DELETE FROM task_courses WHERE task_id = ? AND course_id = ?').run(id, course_id);
    }
    const upsert = db.prepare(`INSERT INTO task_courses (task_id, course_id, due_at) VALUES (?, ?, ?)
      ON CONFLICT (task_id, course_id) DO UPDATE SET due_at = excluded.due_at`);
    for (const c of data.courses) upsert.run(id, c.course_id, c.due_at);
    return syncAttachments(db, 'task_id', id, data.attachments);
  }

  function validate(body) {
    const data = parse(taskSchema, body);
    const unique = new Map(data.courses.map((c) => [c.course_id, c]));
    data.courses = [...unique.values()];
    checkCourses(db, data.subject_id, [...unique.keys()]);

    if (data.category_id) {
      if (!db.prepare('SELECT 1 FROM grade_categories WHERE id = ? AND subject_id = ?').get(data.category_id, data.subject_id)) {
        throw new HttpError(400, 'validation', { fields: [{ field: 'category_id', code: 'invalid' }] });
      }
    } else {
      data.category_id = db.prepare('SELECT id FROM grade_categories WHERE subject_id = ? ORDER BY position, id LIMIT 1')
        .get(data.subject_id)?.id ?? null;
    }
    if (!data.semester) {
      const firstDue = data.courses.map((c) => c.due_at).filter(Boolean).sort()[0];
      data.semester = semesterOf(firstDue ? new Date(firstDue.replace(' ', 'T')) : new Date());
    }
    return data;
  }

  // ?class_id= (given to that class) and/or ?subject_id=
  r.get('/', (req, res) => {
    const { sql, params } = listFilter('task_courses', 'task_id', req.query);
    const rows = db.prepare(`${SELECT} ${sql} ORDER BY m.created_at DESC, m.id DESC`).all(...params);
    res.json({ tasks: withDetails(rows) });
  });

  r.get('/:id', (req, res) => res.json({ task: load(idOf(req.params.id)) }));

  r.post('/', (req, res) => {
    const data = validate(req.body);
    const id = db.transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO tasks (subject_id, title) VALUES (?, ?)').run(data.subject_id, data.title);
      save(lastInsertRowid, data);
      return lastInsertRowid;
    })();
    res.status(201).json({ task: load(id) });
  });

  r.put('/:id', (req, res) => {
    const id = idOf(req.params.id);
    load(id);
    const data = validate(req.body);
    const removed = db.transaction(() => save(id, data))();
    removeStoredFiles(uploadDir, removed);
    res.json({ task: load(id) });
  });

  r.delete('/:id', (req, res) => {
    const id = idOf(req.params.id);
    load(id);
    const files = storedFilesOf(db, 'task_id', id);
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    removeStoredFiles(uploadDir, files);
    res.status(204).end();
  });

  // ---- Student records for one class ----

  const getTaskCourse = db.prepare(`
    SELECT tc.task_id, tc.course_id, tc.due_at, c.id AS class_id, c.name AS class_name
    FROM task_courses tc JOIN courses co ON co.id = tc.course_id JOIN classes c ON c.id = co.class_id
    WHERE tc.task_id = ? AND tc.course_id = ?`);
  const listSubmissions = db.prepare(`
    SELECT st.id, st.name, st.nis, st.gender, e.absen_no,
      COALESCE(sub.status, 'pending') AS status, sub.note, sub.link, sub.score, sub.remedial_score, sub.updated_at
    FROM enrollments e JOIN students st ON st.id = e.student_id
    LEFT JOIN submissions sub ON sub.task_id = ? AND sub.course_id = ? AND sub.student_id = st.id
    WHERE e.class_id = ?
    ORDER BY e.absen_no IS NULL, e.absen_no, st.name COLLATE NOCASE`);

  function taskCourse(req) {
    const tc = getTaskCourse.get(idOf(req.params.id), idOf(req.params.courseId));
    if (!tc) throw notFound();
    return tc;
  }
  const studentsOf = (tc) => listSubmissions.all(tc.task_id, tc.course_id, tc.class_id);

  r.get('/:id/courses/:courseId/submissions', (req, res) => {
    const tc = taskCourse(req);
    res.json({ course: tc, students: studentsOf(tc) });
  });

  r.put('/:id/courses/:courseId/submissions', (req, res) => {
    const tc = taskCourse(req);
    const { items } = parse(submissionsSchema, req.body);
    const current = new Map(studentsOf(tc).map((s) => [s.id, s]));
    for (const item of items) {
      if (!current.has(item.student_id)) {
        throw new HttpError(400, 'validation', { fields: [{ field: 'student_id', code: 'invalid' }] });
      }
    }
    const upsert = db.prepare(`INSERT INTO submissions
        (task_id, course_id, student_id, status, note, link, score, remedial_score, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
      ON CONFLICT (task_id, course_id, student_id) DO UPDATE SET
        status = excluded.status, note = excluded.note, link = excluded.link, score = excluded.score,
        remedial_score = excluded.remedial_score, updated_at = excluded.updated_at`);
    const remove = db.prepare('DELETE FROM submissions WHERE task_id = ? AND course_id = ? AND student_id = ?');
    db.transaction(() => {
      for (const item of items) {
        const old = current.get(item.student_id);
        const status = item.status ?? old.status;
        const note = item.note !== undefined ? item.note || null : old.note;
        const link = item.link !== undefined ? item.link || null : old.link;
        const score = item.score !== undefined ? item.score : old.score;
        const remedial = item.remedial_score !== undefined ? item.remedial_score : old.remedial_score;
        // "Pending" with nothing written down is the same as no record.
        if (status === 'pending' && !note && !link && score == null && remedial == null) {
          remove.run(tc.task_id, tc.course_id, item.student_id);
        } else {
          upsert.run(tc.task_id, tc.course_id, item.student_id, status, note, link, score, remedial);
        }
      }
    })();
    res.json({ course: tc, students: studentsOf(tc) });
  });

  return r;
}
