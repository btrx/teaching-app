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
