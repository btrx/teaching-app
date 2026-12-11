// Helpers shared by materials and tasks: course checks, attachments and stored files.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { HttpError } from './http.js';

export const httpUrl = z.string().trim().max(2000).url().refine((u) => /^https?:\/\//i.test(u));

/**
 * Attachments as the client sends them when saving: existing ones by id (anything
 * left out is deleted), new links in full. Files are uploaded separately.
 */
export const attachmentsInput = z.array(z.union([
  z.object({ id: z.number().int().positive() }),
  z.object({ kind: z.literal('link'), label: z.string().trim().max(200).nullish(), url: httpUrl }),
])).max(30).default([]);

export const optionalText = (max) => z.string().trim().max(max).nullish().transform((v) => v || null);
export const meetingNo = z.number().int().min(1).max(99).nullish().transform((v) => v ?? null);

/** Every course must exist and belong to the subject. */
export function checkCourses(db, subjectId, courseIds) {
  const ids = [...new Set(courseIds)];
  if (!db.prepare('SELECT 1 FROM subjects WHERE id = ?').get(subjectId)) {
    throw new HttpError(400, 'validation', { fields: [{ field: 'subject_id', code: 'invalid' }] });
  }
  if (!ids.length) return ids;
  const found = db.prepare(`SELECT COUNT(*) n FROM courses WHERE subject_id = ? AND id IN (${ids.map(() => '?').join(',')})`)
    .get(subjectId, ...ids).n;
  if (found !== ids.length) throw new HttpError(400, 'validation', { fields: [{ field: 'course_ids', code: 'invalid' }] });
  return ids;
}

const ATTACHMENT_COLUMNS = 'id, kind, label, url, mime, size, position, material_id, task_id';

/** Attachments of several materials or tasks, grouped by owner id. */
export function attachmentsFor(db, ownerColumn, ids) {
  const map = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return map;
  const rows = db.prepare(`SELECT ${ATTACHMENT_COLUMNS} FROM attachments
    WHERE ${ownerColumn} IN (${ids.map(() => '?').join(',')}) ORDER BY position, id`).all(...ids);
  for (const { material_id, task_id, ...a } of rows) map.get(material_id ?? task_id)?.push(a);
  return map;
}

/**
 * Makes an owner's attachments match the saved list: keeps listed ids (in the
 * given order), replaces links, deletes the rest. Returns stored file names to
 * remove from disk once the transaction has committed.
 */
export function syncAttachments(db, ownerColumn, ownerId, list) {
  const existing = db.prepare(`SELECT id, stored_name FROM attachments WHERE ${ownerColumn} = ?`).all(ownerId);
  const keep = new Set(list.filter((a) => a.id).map((a) => a.id));
  for (const id of keep) {
    if (!existing.some((e) => e.id === id)) throw new HttpError(400, 'validation', { fields: [{ field: 'attachments', code: 'invalid' }] });
  }
  const removedFiles = [];
  for (const e of existing) {
    if (keep.has(e.id)) continue;
    db.prepare('DELETE FROM attachments WHERE id = ?').run(e.id);
    if (e.stored_name) removedFiles.push(e.stored_name);
  }
  const insert = db.prepare(`INSERT INTO attachments (${ownerColumn}, kind, label, url, position) VALUES (?, 'link', ?, ?, ?)`);
  const move = db.prepare('UPDATE attachments SET position = ? WHERE id = ?');
  list.forEach((a, i) => (a.id ? move.run(i, a.id) : insert.run(ownerId, a.label || null, a.url, i)));
  return removedFiles;
}

/** Stored file names of an owner, read before it is deleted (the rows cascade away). */
export function storedFilesOf(db, ownerColumn, ownerId) {
  return db.prepare(`SELECT stored_name FROM attachments WHERE ${ownerColumn} = ? AND stored_name IS NOT NULL`)
    .all(ownerId).map((r) => r.stored_name);
}

export function removeStoredFiles(uploadDir, names) {
  for (const name of names) {
    fs.rm(path.join(uploadDir, path.basename(name)), { force: true }, (err) => {
      if (err) console.error(`[uploads] could not remove ${name}: ${err.message}`);
    });
  }
}

const CLASS_ORDER = "c.academic_year DESC, CASE c.grade_level WHEN 'X' THEN 1 WHEN 'XI' THEN 2 ELSE 3 END, c.name";

/** The classes a material/task is shared with, grouped by owner id. `extra` adds columns from x (the link row). */
export function courseInfo(db, table, ownerColumn, ids, extra = '') {
  const map = new Map(ids.map((id) => [id, []]));
  if (!ids.length) return map;
  const rows = db.prepare(`
    SELECT x.${ownerColumn} AS owner_id, x.course_id, c.id AS class_id, c.name AS class_name,
      c.grade_level, c.archived${extra}
    FROM ${table} x JOIN courses co ON co.id = x.course_id JOIN classes c ON c.id = co.class_id
    WHERE x.${ownerColumn} IN (${ids.map(() => '?').join(',')})
    ORDER BY ${CLASS_ORDER}`).all(...ids);
  for (const { owner_id, archived, ...r } of rows) map.get(owner_id)?.push({ ...r, archived: !!archived });
  return map;
}

/** SQL filter for "shared with this class" / "for this subject", used by both list routes. */
export function listFilter(table, ownerColumn, query) {
  const where = [];
  const params = [];
  const classId = Number(query.class_id);
  const subjectId = Number(query.subject_id);
  if (Number.isInteger(classId) && classId > 0) {
    where.push(`EXISTS (SELECT 1 FROM ${table} x JOIN courses co ON co.id = x.course_id
      WHERE x.${ownerColumn} = m.id AND co.class_id = ?)`);
    params.push(classId);
  }
  if (Number.isInteger(subjectId) && subjectId > 0) {
    where.push('m.subject_id = ?');
    params.push(subjectId);
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}
