-- Phase 4: read-only student view. Each student can get a random access code from the teacher;
-- with it they see only their own tasks, scores and final grades. A new code replaces the old one.

ALTER TABLE students ADD COLUMN access_code TEXT;
CREATE UNIQUE INDEX idx_students_access_code ON students(access_code) WHERE access_code IS NOT NULL;
