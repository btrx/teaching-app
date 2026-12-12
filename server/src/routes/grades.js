import { Router } from 'express';
import { z } from 'zod';
import { HttpError, idOf, notFound, parse } from '../lib/http.js';
import { gradeBookLoader, semesterOf } from '../lib/grades.js';

const subjectSettingsSchema = z.object({
  kktp: z.number().int().min(0).max(100).nullable(),
  categories: z.array(z.object({
    id: z.number().int().positive().optional(),
    name: z.string().trim().min(1).max(40),
    weight: z.number().int().min(0).max(100),
  })).min(1).max(10),
});

const importSchema = z.object({
  class_id: z.number().int().positive(),
  subject_id: z.number().int().positive(),
  scores: z.array(z.object({
    task_id: z.number().int().positive(),
    student_id: z.number().int().positive(),
    score: z.number().min(0).max(100),
  })).min(1).max(10000), // well within the 2 MB JSON limit
});

export function gradeRoutes(db) {
  const r = Router();

  const categoriesOf = db.prepare('SELECT id, name, weight FROM grade_categories WHERE subject_id = ? ORDER BY position, id');
  const loadBook = gradeBookLoader(db);

  // GET /api/grades/book?class_id=&subject_id=&semester=ganjil|genap (default: current semester)
  r.get('/book', (req, res) => {
    const semester = ['ganjil', 'genap'].includes(req.query.semester) ? req.query.semester : semesterOf();
    const book = loadBook(idOf(req.query.class_id), idOf(req.query.subject_id), semester);
    if (!book) throw notFound();
    res.json(book);
  });

  // POST /api/grades/import — many scores at once (from a spreadsheet). Only the score changes;
  // a student still "pending" becomes "submitted", like typing the score in by hand. All or nothing.
  r.post('/import', (req, res) => {
    const data = parse(importSchema, req.body);
    const course = db.prepare('SELECT id FROM courses WHERE class_id = ? AND subject_id = ?').get(data.class_id, data.subject_id);
    if (!course) throw notFound();
    const taskIds = new Set(db.prepare('SELECT task_id FROM task_courses WHERE course_id = ?').pluck().all(course.id));
    const studentIds = new Set(db.prepare('SELECT student_id FROM enrollments WHERE class_id = ?').pluck().all(data.class_id));
    for (const s of data.scores) {
      if (!taskIds.has(s.task_id)) throw new HttpError(400, 'validation', { fields: [{ field: 'task_id', code: 'invalid' }] });
      if (!studentIds.has(s.student_id)) throw new HttpError(400, 'validation', { fields: [{ field: 'student_id', code: 'invalid' }] });
    }
    const upsert = db.prepare(`INSERT INTO submissions (task_id, course_id, student_id, status, score, updated_at)
      VALUES (?, ?, ?, 'submitted', ?, datetime('now'))
      ON CONFLICT (task_id, course_id, student_id) DO UPDATE SET
        score = excluded.score,
        status = CASE WHEN status = 'pending' THEN 'submitted' ELSE status END,
        updated_at = excluded.updated_at`);
    db.transaction(() => {
      for (const s of data.scores) upsert.run(s.task_id, course.id, s.student_id, s.score);
    })();
    res.json({ saved: data.scores.length });
  });

  // PUT /api/grades/subjects/:id — KKTP and categories (listed ones are kept/added, the rest deleted).
  r.put('/subjects/:id', (req, res) => {
    const subjectId = idOf(req.params.id);
    if (!db.prepare('SELECT 1 FROM subjects WHERE id = ?').get(subjectId)) throw notFound();
    const data = parse(subjectSettingsSchema, req.body);

    const existing = categoriesOf.all(subjectId);
    for (const c of data.categories) {
      if (c.id && !existing.some((e) => e.id === c.id)) {
        throw new HttpError(400, 'validation', { fields: [{ field: 'categories', code: 'invalid' }] });
      }
    }
    const inUse = db.prepare('SELECT COUNT(*) n FROM tasks WHERE category_id = ?');
    db.transaction(() => {
      db.prepare('UPDATE subjects SET kktp = ? WHERE id = ?').run(data.kktp, subjectId);
      for (const e of existing) {
        if (data.categories.some((c) => c.id === e.id)) continue;
        if (inUse.get(e.id).n > 0) throw new HttpError(409, 'category_in_use', { name: e.name });
        db.prepare('DELETE FROM grade_categories WHERE id = ?').run(e.id);
      }
      const update = db.prepare('UPDATE grade_categories SET name = ?, weight = ?, position = ? WHERE id = ?');
      const insert = db.prepare('INSERT INTO grade_categories (subject_id, name, weight, position) VALUES (?, ?, ?, ?)');
      data.categories.forEach((c, i) => (c.id ? update.run(c.name, c.weight, i, c.id) : insert.run(subjectId, c.name, c.weight, i)));
    })();
    const subject = db.prepare('SELECT id, code, name, kktp FROM subjects WHERE id = ?').get(subjectId);
    res.json({ subject: { ...subject, categories: categoriesOf.all(subjectId) } });
  });

  return r;
}
