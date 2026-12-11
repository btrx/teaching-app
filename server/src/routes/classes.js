import { Router } from 'express';
import { z } from 'zod';
import { HttpError, idOf, notFound, parse } from '../lib/http.js';

const classSchema = z.object({
  name: z.string().trim().min(1).max(50),
  grade_level: z.enum(['X', 'XI', 'XII']),
  academic_year: z.string().trim().regex(/^\d{4}\/\d{4}$/),
  subject_ids: z.array(z.number().int().positive()).max(20).default([]),
  archived: z.boolean().optional(),
});

const GRADE_ORDER = "CASE c.grade_level WHEN 'X' THEN 1 WHEN 'XI' THEN 2 ELSE 3 END";
const SELECT_CLASS = `
  SELECT c.*,
    (SELECT COUNT(*) FROM enrollments e WHERE e.class_id = c.id) AS student_count,
    (SELECT json_group_array(json_object('course_id', co.id, 'subject_id', s.id, 'code', s.code, 'name', s.name))
       FROM courses co JOIN subjects s ON s.id = co.subject_id WHERE co.class_id = c.id) AS subjects
  FROM classes c`;

const toClass = (row) => row && { ...row, archived: !!row.archived, subjects: JSON.parse(row.subjects) };

export function classRoutes(db) {
  const r = Router();
  const getClass = db.prepare(`${SELECT_CLASS} WHERE c.id = ?`);

  function load(id) {
    const row = getClass.get(id);
    if (!row) throw notFound();
    return toClass(row);
  }

  function checkSubjects(ids) {
    if (!ids.length) return;
    const found = db.prepare(`SELECT COUNT(*) n FROM subjects WHERE id IN (${ids.map(() => '?').join(',')})`).get(...ids).n;
    if (found !== new Set(ids).size) throw new HttpError(400, 'validation', { fields: [{ field: 'subject_ids', code: 'invalid' }] });
  }

  /** Makes the class's courses match subjectIds (adds missing, removes the rest). */
  const syncCourses = (classId, subjectIds, teacherId) => {
    const keep = new Set(subjectIds);
    const existing = db.prepare('SELECT id, subject_id FROM courses WHERE class_id = ?').all(classId);
    for (const c of existing) if (!keep.has(c.subject_id)) db.prepare('DELETE FROM courses WHERE id = ?').run(c.id);
    const insert = db.prepare('INSERT OR IGNORE INTO courses (class_id, subject_id, teacher_id) VALUES (?, ?, ?)');
    for (const sid of keep) insert.run(classId, sid, teacherId);
  };

  r.get('/', (req, res) => {
    const archived = req.query.archived === '1' ? 1 : 0;
    const rows = db.prepare(`${SELECT_CLASS} WHERE c.archived = ? ORDER BY c.academic_year DESC, ${GRADE_ORDER}, c.name`).all(archived);
    res.json({ classes: rows.map(toClass) });
  });

  r.post('/', (req, res) => {
    const data = parse(classSchema, req.body);
    checkSubjects(data.subject_ids);
    const id = db.transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO classes (name, grade_level, academic_year) VALUES (?, ?, ?)')
        .run(data.name, data.grade_level, data.academic_year);
      syncCourses(lastInsertRowid, data.subject_ids, req.user.id);
      return lastInsertRowid;
    })();
    res.status(201).json({ class: load(id) });
  });

  r.get('/:id', (req, res) => res.json({ class: load(idOf(req.params.id)) }));

  r.put('/:id', (req, res) => {
    const id = idOf(req.params.id);
    const current = load(id);
    const data = parse(classSchema, req.body);
    checkSubjects(data.subject_ids);
    db.transaction(() => {
      db.prepare('UPDATE classes SET name = ?, grade_level = ?, academic_year = ?, archived = ? WHERE id = ?')
        .run(data.name, data.grade_level, data.academic_year, (data.archived ?? current.archived) ? 1 : 0, id);
      syncCourses(id, data.subject_ids, req.user.id);
    })();
    res.json({ class: load(id) });
  });

  r.patch('/:id/archive', (req, res) => {
    const id = idOf(req.params.id);
    load(id);
    const archived = parse(z.object({ archived: z.boolean() }), req.body).archived;
    db.prepare('UPDATE classes SET archived = ? WHERE id = ?').run(archived ? 1 : 0, id);
    res.json({ class: load(id) });
  });

  // Deleting is only allowed for empty classes; otherwise archive it.
  r.delete('/:id', (req, res) => {
    const cls = load(idOf(req.params.id));
    if (cls.student_count > 0) throw new HttpError(409, 'class_not_empty');
    db.prepare('DELETE FROM classes WHERE id = ?').run(cls.id);
    res.status(204).end();
  });

  return r;
}
