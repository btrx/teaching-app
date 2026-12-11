import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { HttpError } from '../lib/http.js';

export const COOKIE = 'token';

/** Loads req.user from the session cookie, or rejects with 401. */
export function requireAuth(db) {
  const findUser = db.prepare('SELECT id, name, username, role FROM users WHERE id = ?');
  return (req, _res, next) => {
    const token = req.cookies?.[COOKIE];
    if (!token) return next(new HttpError(401, 'unauthorized'));
    try {
      const payload = jwt.verify(token, config.jwtSecret);
      // Student-view tokens (routes/student.js) carry a student id, never a user id.
      if (payload.kind === 'student') return next(new HttpError(401, 'unauthorized'));
      const user = findUser.get(payload.sub);
      if (!user) return next(new HttpError(401, 'unauthorized'));
      req.user = user;
      next();
    } catch {
      next(new HttpError(401, 'unauthorized'));
    }
  };
}

export function requireRole(role) {
  return (req, _res, next) => (req.user?.role === role ? next() : next(new HttpError(403, 'forbidden')));
}

/** Small in-memory limiter for login: at most `limit` failed attempts per IP per window. */
export function loginLimiter({ limit = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const hits = new Map();
  const limiter = (req, _res, next) => {
    const entry = hits.get(req.ip);
    if (entry && entry.reset > Date.now() && entry.count >= limit) {
      return next(new HttpError(429, 'too_many_attempts'));
    }
    next();
  };
  limiter.fail = (ip) => {
    const now = Date.now();
    const entry = hits.get(ip);
    if (!entry || entry.reset <= now) hits.set(ip, { count: 1, reset: now + windowMs });
    else entry.count++;
  };
  limiter.reset = (ip) => hits.delete(ip);
  return limiter;
}
