import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { config } from '../config.js';
import { HttpError, parse } from '../lib/http.js';
import { COOKIE, requireAuth, loginLimiter } from '../middleware/auth.js';

const loginSchema = z.object({ username: z.string().trim().min(1), password: z.string().min(1) });
const passwordSchema = z.object({ current: z.string().min(1), next: z.string().min(8).max(200) });

const publicUser = (u) => ({ id: u.id, name: u.name, username: u.username, role: u.role });

export function authRoutes(db) {
  const r = Router();
  const limiter = loginLimiter();
  const findByUsername = db.prepare('SELECT * FROM users WHERE username = ?');

  r.post('/login', limiter, (req, res) => {
    const { username, password } = parse(loginSchema, req.body);
    const user = findByUsername.get(username);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      limiter.fail(req.ip);
      throw new HttpError(401, 'invalid_credentials');
    }
    limiter.reset(req.ip);
    const token = jwt.sign({ sub: user.id, role: user.role }, config.jwtSecret, { expiresIn: '7d' });
    res.cookie(COOKIE, token, {
      httpOnly: true, sameSite: 'lax', secure: config.cookieSecure, maxAge: 7 * 24 * 3600 * 1000,
    });
    res.json({ user: publicUser(user) });
  });

  r.post('/logout', (_req, res) => {
    res.clearCookie(COOKIE);
    res.status(204).end();
  });

  r.get('/me', requireAuth(db), (req, res) => res.json({ user: publicUser(req.user) }));

  r.post('/password', requireAuth(db), (req, res) => {
    const { current, next } = parse(passwordSchema, req.body);
    const user = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!bcrypt.compareSync(current, user.password_hash)) throw new HttpError(400, 'wrong_password');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 10), req.user.id);
    res.status(204).end();
  });

  return r;
}
