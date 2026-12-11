import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError, idOf, notFound, parse } from '../lib/http.js';
import { loginLimiter } from '../middleware/auth.js';
import { codeFingerprint, normalizeCode } from '../lib/accessCode.js';
import { gradeBookLoader, semesterOf } from '../lib/grades.js';
import { sendAttachment } from './attachments.js';

// The read-only student view: the app's home page (the teacher uses /guru). A student signs in with
// the access code from their teacher and sees only their own tasks, scores and final grades, plus the materials shared with their classes.
// Teacher notes and other students' data are never sent.

export const STUDENT_COOKIE = 'student_token';
const MAX_AGE_DAYS = 30;

const loginSchema = z.object({ code: z.string().max(40) });

export function studentPortalRoutes(db, { uploadDir }) {
  const r = Router();
  const limiter = loginLimiter();
  const byCode = db.prepare('SELECT id, access_code FROM students WHERE access_code = ?');
  const byId = db.prepare('SELECT id, name, access_code FROM students WHERE id = ?');
  const classesOf = db.prepare(`
    SELECT c.id, c.name, c.academic_year, e.absen_no
    FROM enrollments e JOIN classes c ON c.id = e.class_id
    WHERE e.student_id = ? AND c.archived = 0
    ORDER BY c.academic_year DESC, c.name`);
  const coursesOf = db.prepare(`
    SELECT co.id AS course_id, co.subject_id, s.name AS subject_name FROM courses co JOIN subjects s ON s.id = co.subject_id
    WHERE co.class_id = ? ORDER BY s.name`);
  const taskInfo = db.prepare('SELECT id, kind, instructions FROM tasks WHERE id = ?');
  const attachmentsOf = (column) => db.prepare(`SELECT id, kind, label, url, mime, size FROM attachments WHERE ${column} = ? ORDER BY position, id`);
  const taskAttachments = attachmentsOf('task_id');
  const materialAttachments = attachmentsOf('material_id');
  const materialsOf = db.prepare(`
    SELECT m.id, m.title, m.meeting_no, m.description, m.updated_at
    FROM material_courses mc JOIN materials m ON m.id = mc.material_id
    WHERE mc.course_id = ?
    ORDER BY m.meeting_no IS NULL, m.meeting_no, m.created_at, m.id`);
  const getAttachment = db.prepare('SELECT * FROM attachments WHERE id = ?');
  // A file is visible when its material or task is shared with one of the student's active classes.
  const canSee = db.prepare(`
    SELECT 1 FROM enrollments e
    JOIN classes c ON c.id = e.class_id AND c.archived = 0
    JOIN courses co ON co.class_id = e.class_id
    WHERE e.student_id = @student AND (
      EXISTS (SELECT 1 FROM material_courses mc WHERE mc.course_id = co.id AND mc.material_id = @material)
      OR EXISTS (SELECT 1 FROM task_courses tc WHERE tc.course_id = co.id AND tc.task_id = @task))
    LIMIT 1`);
  const ownLink = db.prepare('SELECT link FROM submissions WHERE task_id = ? AND course_id = ? AND student_id = ?');
  const loadBook = gradeBookLoader(db);

  /** The signed-in student, or 401. A new or removed access code ends old sessions. */
  function current(req) {
    const token = req.cookies?.[STUDENT_COOKIE];
    if (!token) throw new HttpError(401, 'unauthorized');
    let payload;
    try {
      payload = jwt.verify(token, config.jwtSecret);
    } catch {
      throw new HttpError(401, 'unauthorized');
    }
    const student = payload.kind === 'student' ? byId.get(payload.sub) : null;
    if (!student?.access_code || codeFingerprint(student.access_code) !== payload.code) {
      throw new HttpError(401, 'unauthorized');
    }
    return student;
  }

  r.post('/login', limiter, (req, res) => {
    const code = normalizeCode(parse(loginSchema, req.body).code);
    const student = code && byCode.get(code);
    if (!student) {
      limiter.fail(req.ip);
      throw new HttpError(401, 'invalid_code');
    }
    limiter.reset(req.ip);
    const token = jwt.sign({ sub: student.id, kind: 'student', code: codeFingerprint(code) }, config.jwtSecret,
      { expiresIn: `${MAX_AGE_DAYS}d` });
    res.cookie(STUDENT_COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: MAX_AGE_DAYS * 24 * 3600 * 1000,
    });
    res.status(204).end();
  });

  r.post('/logout', (_req, res) => {
    res.clearCookie(STUDENT_COOKIE);
    res.status(204).end();
  });

  r.get('/me', (req, res) => {
    const student = current(req);
    res.json({ student: { id: student.id, name: student.name, classes: classesOf.all(student.id) } });
  });

  // Own tasks and grades for one semester, per class and subject.
  r.get('/report', (req, res) => {
    const student = current(req);
    const semester = ['ganjil', 'genap'].includes(req.query.semester) ? req.query.semester : semesterOf();
    const courses = [];
    for (const cls of classesOf.all(student.id)) {
      for (const { subject_id } of coursesOf.all(cls.id)) {
        const book = loadBook(cls.id, subject_id, semester);
        const row = book?.students.find((s) => s.id === student.id);
        if (!row) continue;
        const categoryName = new Map(book.categories.map((c) => [c.id, c.name]));
        courses.push({
          class_id: cls.id,
          class_name: cls.name,
          subject_id,
          subject_name: book.course.subject_name,
          kktp: book.kktp,
          final: row.final,
          passed: row.passed,
          categories: book.categories.map((c) => ({ id: c.id, name: c.name, weight: c.weight, average: row.averages[c.id] })),
          tasks: book.tasks.map((t) => {
            const cell = row.cells[t.id];
            const info = taskInfo.get(t.id);
            return {
              id: t.id,
              title: t.title,
              kind: info.kind,
              instructions: info.instructions,
              attachments: taskAttachments.all(t.id),
              category: categoryName.get(t.category_id) ?? null,
              due_at: t.due_at,
              status: cell.status,
              score: cell.score,
              remedial_score: cell.remedial_score,
              effective: cell.effective,
              below_kktp: row.below_kktp.includes(t.id),
              link: ownLink.get(t.id, book.course.course_id, student.id)?.link ?? null,
            };
          }),
        });
      }
    }
    res.json({ semester, courses });
  });

  // Materials shared with the student's active classes, per class and subject.
  r.get('/materials', (req, res) => {
    const student = current(req);
    const courses = [];
    for (const cls of classesOf.all(student.id)) {
      for (const co of coursesOf.all(cls.id)) {
        const materials = materialsOf.all(co.course_id).map((m) => ({ ...m, attachments: materialAttachments.all(m.id) }));
        courses.push({ class_id: cls.id, class_name: cls.name, subject_id: co.subject_id, subject_name: co.subject_name, materials });
      }
    }
    res.json({ courses });
  });

  // Files of materials and tasks shared with the student's classes. Anything else is "not found".
  r.get('/attachments/:id/file', (req, res, next) => {
    const student = current(req);
    const a = getAttachment.get(idOf(req.params.id));
    if (!a || a.kind !== 'file') throw notFound();
    if (!canSee.get({ student: student.id, material: a.material_id ?? -1, task: a.task_id ?? -1 })) throw notFound();
    sendAttachment(res, next, a, uploadDir);
  });

  return r;
}
