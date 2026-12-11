// Student data rules shared by the server (source of truth) and the browser
// (import preview). Plain JavaScript with no dependencies so both sides can use it.

function clean(v) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

// Placeholders school lists use for "no data" in optional columns: "-", "--",
// en/em dashes, and dashes with spaces between them.
const NO_DATA = /^[-–—](\s*[-–—])*$/;

/** Like clean(), but a dash placeholder also counts as empty. For optional fields. */
function optional(v) {
  const s = clean(v);
  return s && NO_DATA.test(s) ? null : s;
}

const MALE = ['L', 'LAKI-LAKI', 'LAKI LAKI', 'LAKI', 'M', 'MALE', 'PRIA'];
const FEMALE = ['P', 'PEREMPUAN', 'F', 'FEMALE', 'W', 'WANITA'];

/** Returns 'L', 'P', null (empty) or undefined (not recognised). */
export function normalizeGender(v) {
  const s = optional(v);
  if (!s) return null;
  const u = s.toUpperCase();
  if (MALE.includes(u)) return 'L';
  if (FEMALE.includes(u)) return 'P';
  return undefined;
}

/**
 * Cleans one student record. Returns { value, errors } where errors is a list of
 * { field, code }. Codes are translated in the UI (fieldErrors.<code>).
 */
export function normalizeStudent(input = {}) {
  const errors = [];

  const name = clean(input.name);
  if (!name) errors.push({ field: 'name', code: 'required' });
  else if (name.length > 100) errors.push({ field: 'name', code: 'too_long' });

  const nis = optional(input.nis);
  if (nis && !/^[0-9A-Za-z./-]{1,30}$/.test(nis)) errors.push({ field: 'nis', code: 'invalid' });

  // NISN is 10 digits. Excel stores it as a number and drops leading zeros,
  // so shorter all-digit values are padded back to 10. Empty or "-" means no NISN yet.
  let nisn = optional(input.nisn);
  if (nisn) {
    if (/^\d{1,10}$/.test(nisn)) nisn = nisn.padStart(10, '0');
    else errors.push({ field: 'nisn', code: 'nisn_format' });
  }

  const gender = normalizeGender(input.gender);
  if (gender === undefined) errors.push({ field: 'gender', code: 'gender_format' });

  let absen_no = null;
  const absen = optional(input.absen_no);
  if (absen !== null) {
    const n = Number(absen);
    if (Number.isInteger(n) && n >= 1 && n <= 999) absen_no = n;
    else errors.push({ field: 'absen_no', code: 'invalid' });
  }

  return { value: { name, nis, nisn, gender: gender ?? null, absen_no }, errors };
}

// Spreadsheet header -> field. Lower-cased, dots and repeated spaces collapsed first.
const HEADER_MAP = {
  'no': 'absen_no', 'no absen': 'absen_no', 'nomor absen': 'absen_no', 'absen': 'absen_no',
  'no urut': 'absen_no', 'nomor': 'absen_no', 'number': 'absen_no',
  'nis': 'nis', 'nipd': 'nis',
  'nisn': 'nisn',
  'nama': 'name', 'nama lengkap': 'name', 'nama siswa': 'name', 'nama peserta didik': 'name',
  'name': 'name', 'full name': 'name', 'student name': 'name',
  'l/p': 'gender', 'lp': 'gender', 'l / p': 'gender', 'jk': 'gender', 'jenis kelamin': 'gender',
  'gender': 'gender', 'sex': 'gender',
};

export function mapHeader(h) {
  const key = String(h ?? '').toLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
  return HEADER_MAP[key] ?? null;
}

/**
 * Turns a 2D array of cells (first sheet) into student objects. Finds the header
 * row within the first 15 rows, because school files often have title rows above it.
 * Returns { rows: [{ rowNumber, data }], missingName }.
 */
export function rowsFromSheet(cells) {
  const headerIdx = cells.slice(0, 15).findIndex((row) => (row ?? []).some((c) => mapHeader(c) === 'name'));
  if (headerIdx === -1) return { rows: [], missingName: true };
  const fields = cells[headerIdx].map(mapHeader);
  const rows = [];
  for (let i = headerIdx + 1; i < cells.length; i++) {
    const row = cells[i] ?? [];
    if (row.every((c) => clean(c) === null)) continue; // skip empty lines
    const data = {};
    fields.forEach((f, col) => { if (f && data[f] == null) data[f] = row[col]; });
    rows.push({ rowNumber: i + 1, data });
  }
  return { rows, missingName: false };
}
