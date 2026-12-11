import { Router } from 'express';
import { z } from 'zod';
import { idOf, notFound, parse } from '../lib/http.js';
import {
  attachmentsFor, attachmentsInput, checkCourses, courseInfo, listFilter, meetingNo, optionalText,
  removeStoredFiles, storedFilesOf, syncAttachments,
} from '../lib/content.js';

const materialSchema = z.object({
  subject_id: z.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  meeting_no: meetingNo,
  description: optionalText(20000),
  course_ids: z.array(z.number().int().positive()).max(100).default([]),
  attachments: attachmentsInput,
});

const SELECT = `
  SELECT m.id, m.subject_id, s.name AS subject_name, m.title, m.meeting_no, m.description, m.created_at, m.updated_at
  FROM materials m JOIN subjects s ON s.id = m.subject_id`;

export function materialRoutes(db, { uploadDir }) {
  const r = Router();

  function withDetails(rows) {
    const ids = rows.map((m) => m.id);
    const courses = courseInfo(db, 'material_courses', 'material_id', ids);
    const files = attachmentsFor(db, 'material_id', ids);
    return rows.map((m) => ({ ...m, courses: courses.get(m.id), attachments: files.get(m.id) }));
  }

  function load(id) {
    const row = db.prepare(`${SELECT} WHERE m.id = ?`).get(id);
    if (!row) throw notFound();
    return withDetails([row])[0];
  }

  /** Saves fields, class links and attachments; returns stored files to delete afterwards. */
  function save(id, data) {
    db.prepare(`UPDATE materials SET subject_id = ?, title = ?, meeting_no = ?, description = ?,
      updated_at = datetime('now') WHERE id = ?`).run(data.subject_id, data.title, data.meeting_no, data.description, id);
    db.prepare('DELETE FROM material_courses WHERE material_id = ?').run(id);
    const link = db.prepare('INSERT INTO material_courses (material_id, course_id) VALUES (?, ?)');
    for (const courseId of data.course_ids) link.run(id, courseId);
    return syncAttachments(db, 'material_id', id, data.attachments);
  }

  // ?class_id= (shared with that class) and/or ?subject_id=
  r.get('/', (req, res) => {
    const { sql, params } = listFilter('material_courses', 'material_id', req.query);
    const rows = db.prepare(`${SELECT} ${sql} ORDER BY m.meeting_no IS NULL, m.meeting_no, m.created_at DESC`).all(...params);
    res.json({ materials: withDetails(rows) });
  });

  r.get('/:id', (req, res) => res.json({ material: load(idOf(req.params.id)) }));

  r.post('/', (req, res) => {
    const data = parse(materialSchema, req.body);
    data.course_ids = checkCourses(db, data.subject_id, data.course_ids);
    const id = db.transaction(() => {
      const { lastInsertRowid } = db.prepare('INSERT INTO materials (subject_id, title) VALUES (?, ?)').run(data.subject_id, data.title);
      save(lastInsertRowid, data);
      return lastInsertRowid;
    })();
    res.status(201).json({ material: load(id) });
  });

  r.put('/:id', (req, res) => {
    const id = idOf(req.params.id);
    load(id);
    const data = parse(materialSchema, req.body);
    data.course_ids = checkCourses(db, data.subject_id, data.course_ids);
    const removed = db.transaction(() => save(id, data))();
    removeStoredFiles(uploadDir, removed);
    res.json({ material: load(id) });
  });

  r.delete('/:id', (req, res) => {
    const id = idOf(req.params.id);
    load(id);
    const files = storedFilesOf(db, 'material_id', id);
    db.prepare('DELETE FROM materials WHERE id = ?').run(id);
    removeStoredFiles(uploadDir, files);
    res.status(204).end();
  });

  return r;
}
