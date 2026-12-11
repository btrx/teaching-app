import { Router } from 'express';
import { z } from 'zod';
import { normalizeStudent } from '../../../shared/student.js';
import { HttpError, idOf, notFound, parse, uniqueError } from '../lib/http.js';
import { assignCode } from '../lib/accessCode.js';

const importSchema = z.object({
  rows: z.array(z.object({ rowNumber: z.number().int().positive(), data: z.record(z.string(), z.any()) })).min(1).max(1000),
});

export function studentRoutes(db) {
  const r = Router({ mergeParams: true });

  const classExists = db.prepare('SELECT id FROM classes WHERE id = ?');
  const listStudents = db.prepare(`
    SELECT s.id, s.nis, s.nisn, s.name, s.gender, e.absen_no, s.access_code
    FROM enrollments e JOIN students s ON s.id = e.student_id
    WHERE e.class_id = ?
    ORDER BY e.absen_no IS NULL, e.absen_no, s.name COLLATE NOCASE`);
  const getEnrolled = db.prepare(`
    SELECT s.id, s.nis, s.nisn, s.name, s.gender, e.absen_no, s.access_code
    FROM enrollments e JOIN students s ON s.id = e.student_id WHERE e.class_id = ? AND s.id = ?`);
  const byNis = db.prepare('SELECT * FROM students WHERE nis = ?');
  const byNisn = db.prepare('SELECT * FROM students WHERE nisn = ?');
  const isEnrolled = db.prepare('SELECT 1 FROM enrollments WHERE class_id = ? AND student_id = ?');
  const insertStudent = db.prepare('INSERT INTO students (nis, nisn, name, gender) VALUES (?, ?, ?, ?)');
  const updateStudent = db.prepare('UPDATE students SET nis = ?, nisn = ?, name = ?, gender = ? WHERE id = ?');
  const enroll = db.prepare(`INSERT INTO enrollments (class_id, student_id, absen_no) VALUES (?, ?, ?)
    ON CONFLICT (class_id, student_id) DO UPDATE SET absen_no = excluded.absen_no`);

  function classIdOf(req) {
    const id = idOf(req.params.classId);
    if (!classExists.get(id)) throw notFound();
    return id;
  }

  function validate(body) {
    const { value, errors } = normalizeStudent(body ?? {});
    if (errors.length) throw new HttpError(400, 'validation', { fields: errors });
    return value;
  }

  /**
   * Finds an existing student by NIS (then NISN). A student found that way is
   * reused, e.g. when they move up to a new class next school year.
   */
  function findExisting(s) {
    return (s.nis && byNis.get(s.nis)) || (s.nisn && byNisn.get(s.nisn)) || null;
  }

  function save(classId, s, existing) {
    if (existing) {
      updateStudent.run(s.nis ?? existing.nis, s.nisn ?? existing.nisn, s.name, s.gender ?? existing.gender, existing.id);
      enroll.run(classId, existing.id, s.absen_no);
      return existing.id;
    }
    const { lastInsertRowid } = insertStudent.run(s.nis, s.nisn, s.name, s.gender);
    enroll.run(classId, lastInsertRowid, s.absen_no);
    return lastInsertRowid;
  }

  r.get('/', (req, res) => res.json({ students: listStudents.all(classIdOf(req)) }));

  // Manual add. Adding a NIS that is already in this class is a duplicate.
  r.post('/', (req, res) => {
    const classId = classIdOf(req);
    const s = validate(req.body);
    const existing = findExisting(s);
    if (existing && isEnrolled.get(classId, existing.id)) {
      throw new HttpError(409, 'duplicate', { field: existing.nis === s.nis ? 'nis' : 'nisn' });
    }
    const id = db.transaction(() => save(classId, s, existing))();
    res.status(201).json({ student: getEnrolled.get(classId, id) });
  });

  r.put('/:studentId', (req, res) => {
    const classId = classIdOf(req);
    const studentId = idOf(req.params.studentId);
    if (!isEnrolled.get(classId, studentId)) throw notFound();
    const s = validate(req.body);
    db.transaction(() => {
      updateStudent.run(s.nis, s.nisn, s.name, s.gender, studentId);
      enroll.run(classId, studentId, s.absen_no);
    })();
    res.json({ student: getEnrolled.get(classId, studentId) });
  });

  // Removes the student from this class. A student left in no class at all is deleted.
  r.delete('/:studentId', (req, res) => {
    const classId = classIdOf(req);
    const studentId = idOf(req.params.studentId);
    if (!isEnrolled.get(classId, studentId)) throw notFound();
    db.transaction(() => {
      db.prepare('DELETE FROM enrollments WHERE class_id = ? AND student_id = ?').run(classId, studentId);
      db.prepare('DELETE FROM students WHERE id = ? AND NOT EXISTS (SELECT 1 FROM enrollments WHERE student_id = ?)')
        .run(studentId, studentId);
    })();
    res.status(204).end();
  });

  // Import: all rows are checked first; nothing is saved unless every row is valid.
  // Rows whose NIS/NISN already exists update that student (so re-importing is safe).
  r.post('/import', (req, res) => {
    const classId = classIdOf(req);
    const { rows } = parse(importSchema, req.body);

    const errors = [];
    const seen = { nis: new Map(), nisn: new Map() };
    const clean = rows.map(({ rowNumber, data }) => {
      const { value, errors: rowErrors } = normalizeStudent(data);
      for (const e of rowErrors) errors.push({ row: rowNumber, ...e });
      for (const field of ['nis', 'nisn']) {
        if (!value[field]) continue;
        if (seen[field].has(value[field])) errors.push({ row: rowNumber, field, code: 'duplicate_in_file' });
        else seen[field].set(value[field], rowNumber);
      }
      return { rowNumber, value };
    });
    if (errors.length) throw new HttpError(400, 'import_invalid', { rows: errors });

    let created = 0;
    let updated = 0;
    // A failure inside the transaction rolls back every row.
    db.transaction(() => {
      for (const { rowNumber, value } of clean) {
        const existing = findExisting(value);
        try {
          save(classId, value, existing);
        } catch (err) {
          const dup = uniqueError(err);
          if (dup) throw new HttpError(400, 'import_invalid', { rows: [{ row: rowNumber, field: dup.extra.field, code: 'duplicate' }] });
          throw err;
        }
        if (existing) updated++; else created++;
      }
    })();
    res.json({ created, updated, students: listStudents.all(classId) });
  });

  // Access codes for the read-only student view (/siswa).
  // Generates codes for students who have none, or new codes for everyone with { regenerate: true }.
  r.post('/access-codes', (req, res) => {
    const classId = classIdOf(req);
    const regenerate = req.body?.regenerate === true;
    const changed = db.transaction(() => {
      let n = 0;
      for (const s of listStudents.all(classId)) {
        if (s.access_code && !regenerate) continue;
        assignCode(db, s.id);
        n++;
      }
      return n;
    })();
    res.json({ changed, students: listStudents.all(classId) });
  });

  // A new code for one student; their old code stops working at once.
  r.post('/:studentId/access-code', (req, res) => {
    const classId = classIdOf(req);
    const studentId = idOf(req.params.studentId);
    if (!isEnrolled.get(classId, studentId)) throw notFound();
    db.transaction(() => assignCode(db, studentId))();
    res.json({ student: getEnrolled.get(classId, studentId) });
  });

  r.delete('/:studentId/access-code', (req, res) => {
    const classId = classIdOf(req);
    const studentId = idOf(req.params.studentId);
    if (!isEnrolled.get(classId, studentId)) throw notFound();
    db.prepare('UPDATE students SET access_code = NULL WHERE id = ?').run(studentId);
    res.json({ student: getEnrolled.get(classId, studentId) });
  });

  return r;
}
