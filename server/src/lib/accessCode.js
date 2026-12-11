import crypto from 'node:crypto';

// Student access codes: 8 characters, no look-alikes (0/O, 1/I/L), stored without the dash.
// 31^8 ≈ 850 billion codes, and the login is rate-limited, so guessing one is not practical.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const LENGTH = 8;

export function randomCode() {
  let code = '';
  for (let i = 0; i < LENGTH; i++) code += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return code;
}

/** "k7mp-4qxt " → "K7MP4QXT"; returns null when it cannot be a code. */
export function normalizeCode(input) {
  const code = String(input ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  return code.length === LENGTH ? code : null;
}

/** Short fingerprint of a code, kept in the student's session so a new code logs the old one out. */
export const codeFingerprint = (code) => crypto.createHash('sha256').update(code).digest('base64url').slice(0, 12);

/** Sets a fresh, unused code on a student and returns it. */
export function assignCode(db, studentId) {
  const taken = db.prepare('SELECT 1 FROM students WHERE access_code = ?');
  let code;
  do code = randomCode(); while (taken.get(code));
  db.prepare('UPDATE students SET access_code = ? WHERE id = ?').run(code, studentId);
  return code;
}
