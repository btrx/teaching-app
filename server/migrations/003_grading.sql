-- Phase 3: grading. Scores live on the Phase 2 submissions. The final grade is a
-- weighted average of categories (per subject). Default categories and the
-- category of existing tasks are filled in by seed() in src/db/index.js, because on a
-- fresh database the subjects themselves are only created after the migrations run.

-- Passing grade (KKTP). NULL = no KKTP.
ALTER TABLE subjects ADD COLUMN kktp INTEGER DEFAULT 75 CHECK (kktp IS NULL OR kktp BETWEEN 0 AND 100);

CREATE TABLE grade_categories (
  id         INTEGER PRIMARY KEY,
  subject_id INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  weight     INTEGER NOT NULL CHECK (weight BETWEEN 0 AND 100),
  position   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX idx_grade_categories_subject ON grade_categories(subject_id);

-- A category in use cannot be deleted (no ON DELETE action: the delete fails).
ALTER TABLE tasks ADD COLUMN category_id INTEGER REFERENCES grade_categories(id);
ALTER TABLE tasks ADD COLUMN semester TEXT NOT NULL DEFAULT 'ganjil' CHECK (semester IN ('ganjil', 'genap'));

-- Existing tasks: semester from the earliest due date, else from when they were made.
-- January–June is Genap, July–December is Ganjil.
UPDATE tasks SET semester = CASE
  WHEN CAST(strftime('%m', COALESCE(
    (SELECT MIN(tc.due_at) FROM task_courses tc WHERE tc.task_id = tasks.id),
    datetime(created_at, 'localtime'))) AS INTEGER) <= 6 THEN 'genap' ELSE 'ganjil' END;

ALTER TABLE submissions ADD COLUMN score REAL CHECK (score IS NULL OR score BETWEEN 0 AND 100);
ALTER TABLE submissions ADD COLUMN remedial_score REAL CHECK (remedial_score IS NULL OR remedial_score BETWEEN 0 AND 100);
