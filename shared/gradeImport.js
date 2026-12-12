// Reading a grade spreadsheet (one row per student, one column per task) into scores.
// Used by the import preview in the browser and by the server tests. No dependencies.
import { mapHeader } from './student.js';

const key = (v) => String(v ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const NO_DATA = /^[-–—](\s*[-–—])*$/;

/**
 * One spreadsheet cell -> score. Returns null (empty: keep the saved score), a number 0–100,
 * or undefined (not a valid score). Accepts Excel numbers, "85,5" and "85.5".
 */
export function cellScore(v) {
  if (v === null || v === undefined) return null;
  if (typeof v === 'number') return Number.isFinite(v) && v >= 0 && v <= 100 ? Math.round(v * 100) / 100 : undefined;
  const s = String(v).trim();
  if (s === '' || NO_DATA.test(s)) return null;
  if (!/^\d{1,3}([.,]\d+)?$/.test(s)) return undefined;
  return cellScore(Number(s.replace(',', '.')));
}

/** Finds the enrolled student for a row: NIS first, then NISN, then the exact name. */
function studentMatcher(students) {
  const index = (field, norm) => {
    const map = new Map();
    for (const s of students) if (s[field]) map.set(norm(s[field]), [...(map.get(norm(s[field])) ?? []), s]);
    return map;
  };
  const padNisn = (v) => String(v).trim().padStart(10, '0');
  const nis = index('nis', key);
  const nisn = index('nisn', padNisn);
  const name = index('name', key);
  return (data) => {
    const tries = [
      data.nis != null && key(data.nis) && nis.get(key(data.nis)),
      data.nisn != null && /^\d{1,10}$/.test(String(data.nisn).trim()) && nisn.get(padNisn(data.nisn)),
      data.name != null && name.get(key(data.name)),
    ];
    for (const found of tries) {
      if (!found) continue;
      return found.length === 1 ? { student: found[0] } : { error: 'ambiguous_student' };
    }
    return { error: 'unknown_student' };
  };
}

/**
 * cells: 2D array (first sheet). students: [{ id, name, nis, nisn }]. tasks: [{ id, title }].
 * Finds the header row (a Nama, NIS or NISN column) in the first 15 rows and the task columns
 * by title. Other columns (averages, final grade…) are listed in `ignored` and not read.
 * Returns { error } or { tasks, ignored, rows: [{ rowNumber, name, student, scores, errors }] },
 * where scores maps task id -> score and errors are { code, task_id?, value?, row? }.
 */
export function readGradeSheet(cells, { students, tasks }) {
  const isId = (c) => ['name', 'nis', 'nisn'].includes(mapHeader(c));
  const headerIdx = cells.slice(0, 15).findIndex((row) => (row ?? []).some(isId));
  if (headerIdx === -1) return { error: 'grade_import.no_student_column' };

  const byTitle = new Map();
  for (const t of tasks) byTitle.set(key(t.title), byTitle.has(key(t.title)) ? null : t); // null: two tasks share a title
  const fields = [];
  const taskCols = [];
  const ignored = [];
  cells[headerIdx].forEach((h, col) => {
    const f = mapHeader(h);
    if (f) { fields[col] = f; return; }
    const task = byTitle.get(key(h));
    if (task && !taskCols.some((c) => c.task.id === task.id)) taskCols.push({ col, task });
    else if (key(h)) ignored.push(String(h).trim());
  });
  if (!taskCols.length) return { error: 'grade_import.no_task_columns' };

  const match = studentMatcher(students);
  const seen = new Map();
  const rows = [];
  for (let i = headerIdx + 1; i < cells.length; i++) {
    const row = cells[i] ?? [];
    if (row.every((c) => c === null || c === undefined || String(c).trim() === '')) continue;
    const data = {};
    fields.forEach((f, col) => { if (f && data[f] == null) data[f] = row[col]; });
    // A line with no name/NIS/NISN (e.g. "class average" under the table) is not a student.
    if ([data.name, data.nis, data.nisn].every((v) => v == null || String(v).trim() === '')) continue;
    const errors = [];
    const { student, error } = match(data);
    if (error) errors.push({ code: error });
    else if (seen.has(student.id)) errors.push({ code: 'duplicate_student', row: seen.get(student.id) });
    else seen.set(student.id, i + 1);
    const scores = {};
    for (const { col, task } of taskCols) {
      const score = cellScore(row[col]);
      if (score === undefined) errors.push({ code: 'invalid_score', task_id: task.id, value: String(row[col]) });
      else if (score !== null) scores[task.id] = score;
    }
    rows.push({
      rowNumber: i + 1,
      name: student?.name ?? (data.name == null ? '' : String(data.name).trim()),
      student: student ?? null,
      scores,
      errors,
    });
  }
  return { tasks: taskCols.map((c) => c.task), ignored, rows };
}
