import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import cookieParser from 'cookie-parser';
import { config } from './config.js';
import { errorHandler, HttpError } from './lib/http.js';
import { requireAuth, requireRole } from './middleware/auth.js';
import { authRoutes } from './routes/auth.js';
import { classRoutes } from './routes/classes.js';
import { studentRoutes } from './routes/students.js';
import { overviewRoutes } from './routes/overview.js';
import { materialRoutes } from './routes/materials.js';
import { taskRoutes } from './routes/tasks.js';
import { attachmentRoutes } from './routes/attachments.js';
import { gradeRoutes } from './routes/grades.js';
import { studentPortalRoutes } from './routes/student.js';

/** `options` lets tests use their own upload folder and size limit. */
export function createApp(db, options = {}) {
  const files = {
    uploadDir: options.uploadDir ?? config.uploadDir,
    maxUploadBytes: options.maxUploadBytes ?? config.maxUploadBytes,
  };
  const app = express();
  app.disable('x-powered-by');
  if (config.trustProxy) app.set('trust proxy', true);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api/auth', authRoutes(db));
  // Read-only student view, signed in with an access code (its own session, never the teacher's).
  app.use('/api/student', studentPortalRoutes(db, files));

  // Everything below is for the teacher only.
  const teacher = [requireAuth(db), requireRole('teacher')];
  app.use('/api/overview', teacher, overviewRoutes(db));
  app.use('/api/classes/:classId/students', teacher, studentRoutes(db));
  app.use('/api/classes', teacher, classRoutes(db));
  app.use('/api/materials', teacher, materialRoutes(db, files));
  app.use('/api/tasks', teacher, taskRoutes(db, files));
  app.use('/api/attachments', teacher, attachmentRoutes(db, files));
  app.use('/api/grades', teacher, gradeRoutes(db));

  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'not_found')));

  // In production the built React app is served from the same process.
  const indexHtml = path.join(config.clientDist, 'index.html');
  if (fs.existsSync(indexHtml)) {
    app.use(express.static(config.clientDist, { index: false, maxAge: '1h' }));
    app.get(/.*/, (_req, res) => res.sendFile(indexHtml));
  }

  app.use(errorHandler);
  return app;
}
