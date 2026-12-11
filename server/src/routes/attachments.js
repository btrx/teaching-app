import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { HttpError, idOf, notFound } from '../lib/http.js';
import { removeStoredFiles } from '../lib/content.js';

// Only these open in the browser; every other file is downloaded. (No SVG/HTML: they can run scripts.)
const INLINE_TYPES = {
  pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
};
const OWNERS = { material: { table: 'materials', column: 'material_id' }, task: { table: 'tasks', column: 'task_id' } };

const extOf = (name) => {
  const ext = path.extname(name).slice(1).toLowerCase();
  return /^[a-z0-9]{1,10}$/.test(ext) ? ext : '';
};

/** Browsers send UTF-8 file names, which the multipart parser may read as latin1. */
function originalName(name) {
  if (/[^\u0000-ÿ]/.test(name)) return name;
  const utf8 = Buffer.from(name, 'latin1').toString('utf8');
  return utf8.includes('�') ? name : utf8;
}

export function attachmentRoutes(db, { uploadDir, maxUploadBytes }) {
  const r = Router();

  const upload = multer({
    storage: multer.diskStorage({
      destination: (_req, _file, cb) => fs.mkdir(uploadDir, { recursive: true }, (err) => cb(err, uploadDir)),
      filename: (_req, file, cb) => {
        const ext = extOf(file.originalname);
        cb(null, crypto.randomBytes(16).toString('hex') + (ext ? `.${ext}` : ''));
      },
    }),
    limits: { fileSize: maxUploadBytes, files: 1, fields: 5 },
  }).single('file');

  const getAttachment = db.prepare('SELECT * FROM attachments WHERE id = ?');

  // POST /api/attachments?owner=material|task&id=123 with one multipart field "file".
  // The owner is checked before the upload is accepted.
  r.post('/', (req, res, next) => {
    const owner = OWNERS[req.query.owner];
    if (!owner) return next(new HttpError(400, 'validation', { fields: [{ field: 'owner', code: 'invalid' }] }));
    const ownerId = idOf(req.query.id);
    if (!db.prepare(`SELECT 1 FROM ${owner.table} WHERE id = ?`).get(ownerId)) return next(notFound());

    upload(req, res, (err) => {
      if (err?.code === 'LIMIT_FILE_SIZE') {
        return next(new HttpError(413, 'file_too_large', { max_mb: Math.round(maxUploadBytes / 1024 / 1024) }));
      }
      if (err) return next(err instanceof multer.MulterError ? new HttpError(400, 'validation') : err);
      if (!req.file) return next(new HttpError(400, 'validation', { fields: [{ field: 'file', code: 'required' }] }));

      const label = originalName(req.file.originalname).slice(0, 200);
      const mime = INLINE_TYPES[extOf(label)] ?? 'application/octet-stream';
      try {
        const { lastInsertRowid } = db.prepare(`
          INSERT INTO attachments (${owner.column}, kind, label, stored_name, mime, size, position)
          VALUES (?, 'file', ?, ?, ?, ?, (SELECT COALESCE(MAX(position), -1) + 1 FROM attachments WHERE ${owner.column} = ?))`)
          .run(ownerId, label, req.file.filename, mime, req.file.size, ownerId);
        const { stored_name: _hidden, ...attachment } = getAttachment.get(lastInsertRowid);
        res.status(201).json({ attachment });
      } catch (dbErr) {
        removeStoredFiles(uploadDir, [req.file.filename]);
        next(dbErr);
      }
    });
  });

  // Download (or view, for PDFs and images). Requires login like every other route.
  r.get('/:id/file', (req, res, next) => {
    const a = getAttachment.get(idOf(req.params.id));
    if (!a || a.kind !== 'file') throw notFound();
    sendAttachment(res, next, a, uploadDir);
  });

  return r;
}

/** Streams a stored file. PDFs and images open in the browser; anything else is downloaded. */
export function sendAttachment(res, next, a, uploadDir) {
  const inline = Object.values(INLINE_TYPES).includes(a.mime);
  res.attachment(a.label || 'file');
  if (inline) {
    res.set('Content-Disposition', res.get('Content-Disposition').replace(/^attachment/, 'inline'));
    res.type(a.mime);
  } else {
    res.type('application/octet-stream');
  }
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'private, max-age=3600' });
  res.sendFile(path.join(uploadDir, path.basename(a.stored_name)), (err) => {
    if (err && !res.headersSent) next(err.code === 'ENOENT' ? notFound() : err);
  });
}
