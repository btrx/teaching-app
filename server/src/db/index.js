import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';

/** Opens (or creates) the database, applies pending migrations and seed data. */
export function openDb(file = config.dbPath, { log = console.log } = {}) {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db, log);
  seed(db, log);
  return db;
}

function migrate(db, log) {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const done = new Set(db.prepare('SELECT name FROM schema_migrations').all().map((r) => r.name));
  const files = fs.readdirSync(config.migrationsDir).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = fs.readFileSync(path.join(config.migrationsDir, f), 'utf8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT INTO schema_migrations (name) VALUES (?)').run(f);
    })();
    log(`[db] applied migration ${f}`);
  }
}

const SUBJECTS = [
  { code: 'PPLG-GD', name: 'Game Development' },
  { code: 'KKA', name: 'Koding dan Kecerdasan Artifisial' },
];

// Grade categories every subject starts with (editable in Settings).
const DEFAULT_CATEGORIES = [['Tugas', 30], ['Praktik', 40], ['Sumatif', 30]];

function seed(db, log) {
  const insertSubject = db.prepare('INSERT OR IGNORE INTO subjects (code, name) VALUES (?, ?)');
  for (const s of SUBJECTS) insertSubject.run(s.code, s.name);

  const insertCategory = db.prepare('INSERT INTO grade_categories (subject_id, name, weight, position) VALUES (?, ?, ?, ?)');
  const withoutCategories = db.prepare(
    'SELECT id FROM subjects s WHERE NOT EXISTS (SELECT 1 FROM grade_categories g WHERE g.subject_id = s.id)').all();
  for (const { id } of withoutCategories) {
    DEFAULT_CATEGORIES.forEach(([name, weight], i) => insertCategory.run(id, name, weight, i));
  }
  // Tasks made before grading existed go into their subject's first category.
  db.prepare(`UPDATE tasks SET category_id = (SELECT g.id FROM grade_categories g
    WHERE g.subject_id = tasks.subject_id ORDER BY g.position, g.id LIMIT 1) WHERE category_id IS NULL`).run();

  const hasTeacher = db.prepare("SELECT 1 FROM users WHERE role = 'teacher' LIMIT 1").get();
  if (hasTeacher) return;
  if (!config.adminPassword) {
    throw new Error('No teacher account exists yet. Set ADMIN_PASSWORD (and optionally ADMIN_USERNAME) to create one.');
  }
  db.prepare("INSERT INTO users (name, username, password_hash, role) VALUES (?, ?, ?, 'teacher')")
    .run(config.adminName, config.adminUsername, bcrypt.hashSync(config.adminPassword, 10));
  log(`[db] created teacher account "${config.adminUsername}"`);
}
