-- Phase 1: accounts, subjects, classes, courses (class + subject), students.
-- Materials, tasks and submissions are added by later migrations.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE subjects (
  id   INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL
);

CREATE TABLE classes (
  id            INTEGER PRIMARY KEY,
  name          TEXT NOT NULL,                  -- "XI PPLG 1"
  grade_level   TEXT NOT NULL CHECK (grade_level IN ('X', 'XI', 'XII')),
  academic_year TEXT NOT NULL,                  -- "2026/2027"
  archived      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (name, academic_year)
);

-- A course is one subject taught in one class. Materials and tasks will belong here.
CREATE TABLE courses (
  id         INTEGER PRIMARY KEY,
  class_id   INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject_id INTEGER NOT NULL REFERENCES subjects(id),
  teacher_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (class_id, subject_id)
);

CREATE TABLE students (
  id         INTEGER PRIMARY KEY,
  nis        TEXT UNIQUE,                       -- NULLs allowed, duplicates not
  nisn       TEXT UNIQUE,
  name       TEXT NOT NULL,
  gender     TEXT CHECK (gender IN ('L', 'P')),
  user_id    INTEGER UNIQUE REFERENCES users(id) ON DELETE SET NULL,  -- for student login later
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Students can move to a new class each school year; history stays.
CREATE TABLE enrollments (
  class_id   INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  absen_no   INTEGER,
  PRIMARY KEY (class_id, student_id)
);
CREATE INDEX idx_enrollments_student ON enrollments(student_id);
CREATE INDEX idx_courses_class ON courses(class_id);
