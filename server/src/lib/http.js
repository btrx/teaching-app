/** An error with an HTTP status and a code the UI translates (errors.<code>). */
export class HttpError extends Error {
  constructor(status, code, extra = {}) {
    super(code);
    this.status = status;
    this.code = code;
    this.extra = extra;
  }
}

export const notFound = () => new HttpError(404, 'not_found');

/** Parses request data with a Zod schema; failures become a 400 with field details. */
export function parse(schema, data) {
  const result = schema.safeParse(data);
  if (!result.success) {
    throw new HttpError(400, 'validation', {
      fields: result.error.issues.map((i) => ({ field: i.path.join('.'), code: 'invalid' })),
    });
  }
  return result.data;
}

/** Positive integer from a URL parameter, or 404. */
export function idOf(value) {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) throw notFound();
  return n;
}

/** Maps SQLite UNIQUE violations to a 409 naming the column, e.g. { field: 'nis' }. */
export function uniqueError(err) {
  if (err?.code !== 'SQLITE_CONSTRAINT_UNIQUE') return null;
  const m = /UNIQUE constraint failed: \w+\.(\w+)/.exec(err.message);
  return new HttpError(409, 'duplicate', { field: m?.[1] ?? null });
}

export function errorHandler(err, _req, res, _next) {
  const mapped = err instanceof HttpError ? err : uniqueError(err);
  if (mapped) return res.status(mapped.status).json({ error: mapped.code, ...mapped.extra });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'validation' });
  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'too_large' });
  console.error(err);
  res.status(500).json({ error: 'server_error' });
}
