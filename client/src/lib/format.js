// Date and size formatting for materials and tasks.

/** Stored due date 'YYYY-MM-DD HH:MM' (local time) → Date, or null. */
export function parseDue(due) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(due ?? '');
  return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5]) : null;
}

/** For <input type="datetime-local">. */
export const dueToInput = (due) => (due ? due.replace(' ', 'T') : '');

export const isOverdue = (due) => {
  const d = parseDue(due);
  return !!d && d.getTime() < Date.now();
};

export function formatDue(due, lang) {
  const d = parseDue(due);
  if (!d) return null;
  return new Intl.DateTimeFormat(lang === 'id' ? 'id-ID' : 'en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
  }).format(d);
}

export function formatSize(bytes) {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

/** January–June is Genap, July–December is Ganjil (same rule as the server). */
export const semesterOf = (date = new Date()) => (date.getMonth() < 6 ? 'genap' : 'ganjil');

/** "87,5" or "87.5" → 87.5; '' → null; anything else (or outside 0–100) → undefined. */
export function parseScore(text) {
  const s = String(text ?? '').trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : undefined;
}

/** 87.5 → "87,5" in Indonesian, "87.5" in English; whole numbers stay whole. */
export const formatScore = (n, lang) => (n == null ? '' : lang === 'id' ? String(n).replace('.', ',') : String(n));

/** Only web links are rendered as links. */
export const safeHref = (url) => (/^https?:\/\//i.test(url ?? '') ? url : undefined);
