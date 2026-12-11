-- Phase 2: materials and tasks. Each is written once (for one subject) and shared
-- with one or more courses (a subject in a class). Removing a course removes only
-- that class's link and task records; the material/task stays in the library.

CREATE TABLE materials (
  id          INTEGER PRIMARY KEY,
  subject_id  INTEGER NOT NULL REFERENCES subjects(id),
  title       TEXT NOT NULL,
  meeting_no  INTEGER,                          -- "Pertemuan ke-"
  description TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE material_courses (
  material_id INTEGER NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  course_id   INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  PRIMARY KEY (material_id, course_id)
);
CREATE INDEX idx_material_courses_course ON material_courses(course_id);

CREATE TABLE tasks (
  id           INTEGER PRIMARY KEY,
  subject_id   INTEGER NOT NULL REFERENCES subjects(id),
  title        TEXT NOT NULL,
  kind         TEXT NOT NULL DEFAULT 'individual' CHECK (kind IN ('individual', 'group')),
  meeting_no   INTEGER,
  instructions TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now'))
);

-- A task given to a class. due_at is local time 'YYYY-MM-DD HH:MM' (or NULL: no deadline).
CREATE TABLE task_courses (
  task_id   INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  course_id INTEGER NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  due_at    TEXT,
  PRIMARY KEY (task_id, course_id)
);
CREATE INDEX idx_task_courses_course ON task_courses(course_id);

-- Links and small files attached to a material or a task (exactly one of the two).
CREATE TABLE attachments (
  id            INTEGER PRIMARY KEY,
  material_id   INTEGER REFERENCES materials(id) ON DELETE CASCADE,
  task_id       INTEGER REFERENCES tasks(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('link', 'file')),
  label         TEXT,                           -- link text / original file name
  url           TEXT,                           -- links only
  stored_name   TEXT UNIQUE,                    -- files only: random name in UPLOAD_DIR
  mime          TEXT,
  size          INTEGER,
  position      INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  CHECK ((material_id IS NULL) <> (task_id IS NULL))
);
CREATE INDEX idx_attachments_material ON attachments(material_id);
CREATE INDEX idx_attachments_task ON attachments(task_id);

-- One student's record for a task in a class. No row means "pending" (Belum).
-- Phase 3 adds the score here.
CREATE TABLE submissions (
  task_id    INTEGER NOT NULL,
  course_id  INTEGER NOT NULL,
  student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  status     TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'submitted', 'late', 'missing')),
  note       TEXT,
  link       TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (task_id, course_id, student_id),
  FOREIGN KEY (task_id, course_id) REFERENCES task_courses(task_id, course_id) ON DELETE CASCADE
);
