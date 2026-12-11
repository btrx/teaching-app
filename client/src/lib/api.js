export class ApiError extends Error {
  constructor(status, body) {
    super(body?.error || `HTTP ${status}`);
    this.status = status;
    this.body = body;
  }
}

/** Calls the backend. Throws ApiError (with the server's error code) on failure. */
export async function api(path, { method = 'GET', body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError(0, { error: 'network' });
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data ?? { error: 'server_error' });
  return data;
}

/** Uploads one file as multipart field "file". Same errors as api(). */
export async function upload(path, file) {
  const form = new FormData();
  form.append('file', file);
  let res;
  try {
    res = await fetch(`/api${path}`, { method: 'POST', body: form, credentials: 'same-origin' });
  } catch {
    throw new ApiError(0, { error: 'network' });
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data ?? { error: res.status === 413 ? 'file_too_large' : 'server_error' });
  return data;
}

/** Message for an error, translated. */
export function errorMessage(t, err) {
  return t(`errors.${err?.body?.error || 'server_error'}`, err?.body);
}

/** Server field errors as { field: code }, for highlighting form inputs. */
export function fieldErrors(err) {
  const out = {};
  if (err?.body?.error === 'duplicate' && err.body.field) out[err.body.field] = 'duplicate';
  for (const f of err?.body?.fields ?? []) out[f.field] = f.code;
  return out;
}
