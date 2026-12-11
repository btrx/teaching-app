# Kelasku — plan

One teacher (SMK, Game Development for PPLG X–XII, KKA for X) managing many rombel.
Bahasa Indonesia first, English second. Runs on a Synology NAS in Docker.

The original Phase 1 plan was not saved; this file was written at the start of Phase 2
from what Phase 1 set up (schema, UI notes, README) and the teacher's answers.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 1 | Login, classes (rombel) with subjects, students, Excel/CSV import, ID/EN, phone layout, Docker | Done |
| 2 | Materials and tasks, shared across rombel; per-student task tracking; dashboard "due soon" | Built 2026-12-07 (Docker check still to do) |
| 3 | Grading: scores, weighted categories, KKTP and remedial, grade book, Excel export | Built 2026-12-07 |
| 4 | Dashboard remedial list (final grade below KKTP) and class statistics on the Nilai tab | Built 2026-12-07 |
| Later | Student logins (the `users.role = 'student'` and `students.user_id` columns are ready) | Idea |

## Phase 2: Materi & Tugas (agreed 2026-12-07)

Decisions from the teacher:
- **Share across rombel:** write a material or task once, tick the classes that get it. Each class has its own due date.
- **No student uploads.** The teacher records each student's status. Student logins stay "later".
- **Small files only.** Large projects live on GitHub, so links come first and file uploads are capped at 20 MB
  (`MAX_UPLOAD_MB`). Each student's task record has a link field (e.g. their GitHub repo).
- Nothing else from the original brief belongs in this phase.

### Materials (Materi)
- Title, optional meeting number ("Pertemuan"), description.
- Attachments: links (GitHub, YouTube, Drive, itch.io) and small files (PDF, PPT, images, ZIP).
- Shown by meeting number on the class page and on the Materials page.

### Tasks (Tugas)
- Title, instructions, type (individual / group), optional meeting number, attachments.
- Assigned to one or more classes, each with its own due date (optional).
- Per class, a checklist of every student: Belum / Sudah / Terlambat / Tidak mengumpulkan,
  with an optional note and link. "Mark all remaining as submitted" for speed.
- Phase 3 adds the score to these same records.

### Dashboard
- Tasks due in the next 7 days and overdue tasks from the last 7 days, per class, with how many students are still pending.

### Technical (Phase 2)
- Migration `002_materials_tasks.sql`: `materials`, `material_courses`, `tasks`, `task_courses` (due date),
  `attachments`, `submissions`. A course is one subject in one class; unticking a subject on a class removes
  that class's links to materials/tasks and its task records, but the material/task itself stays in the library.
- Files go to `UPLOAD_DIR` (`/data/uploads` in Docker, so the existing `data/` backup covers them).
  Downloads require login. Only PDFs and images open in the browser; everything else downloads.
- API tests for every route; click-through on laptop and phone widths in both languages; Docker run with a mounted `data/`.

## Phase 3: Penilaian (agreed 2026-12-07)

Decisions from the teacher:
- **Final grade = weighted categories.** Each subject has categories with weights (default Tugas 30, Praktik 40,
  Sumatif 30), editable in Settings. Every task belongs to one category.
- **Missing work counts as 0.** A task marked "Tidak mengumpulkan" with no score typed counts as 0.
- **Remedial is recorded separately, capped at KKTP.** The score used is the higher of the original and the
  remedial score, but a remedial score counts for at most the KKTP.
- **KKTP default 75** per subject, editable (empty = no KKTP).

How the final grade is calculated (per class, subject and semester):
1. A task's score = the remedial rule above applied to the typed score (or 0 if missing; not yet scored = left out).
2. Category score = average of its task scores.
3. Final = weighted average of the categories that have at least one score (so a semester with no Sumatif yet
  is not dragged down), rounded to a whole number. Below KKTP = needs remedial.

Screens:
- Score (and remedial score) next to each student on the task checklist; Enter jumps to the next student.
- A "Nilai" tab on each class: grade book per subject and semester (Ganjil/Genap), a "needs remedial" list,
  and an Excel export for the report card.
- Each task gets a category and a semester (default from the due date: July–December is Ganjil).

Technical: migration `003_grading.sql` adds `subjects.kktp`, `grade_categories`, `tasks.category_id`,
`tasks.semester`, `submissions.score` and `submissions.remedial_score`. Calculation lives in `server/src/lib/grades.js`.

## Phase 4: Remedial & statistik (agreed 2026-12-07)

Decisions from the teacher:

- **Dashboard "Perlu remedial":** students in active classes whose *final grade* for the current semester is below the subject's KKTP (not every single low task score). Grouped by class and subject, lowest first, linking to that class's Nilai tab. Subjects with no KKTP are skipped.
- **Statistics live on each class's Nilai tab**, not on a separate page: class average of final grades, % tuntas (of students with a grade), % of recorded work handed in on time, a score-spread chart, and a class-average row per task in the grade book.
- **No teaching schedule (jadwal).** "Today" on the dashboard means what is due or needs remedial now.

Built on the Phase 3 grade book: `gradeBookLoader(db)` in `server/src/lib/grades.js` is shared by `/api/grades/book` and `/api/overview`; the statistics are a pure function in `shared/stats.js`.

### Phase 4 addition: student access codes (built 2026-12-07)

The teacher asked for "a button to auto generate random code so my student can see only their data".

- Class page → Siswa → **Kode akses siswa**: create codes for students without one, replace one or all, remove one, print code slips, or download them as Excel.
- Codes are 8 characters with no look-alikes (shown as `K7MP-4QXT`), unique, stored in `students.access_code` (migration 004).
- Students open the home page `/` (the teacher app moved to `/guru`; old `/siswa` links forward to `/`), type the code and see only their own tasks, status, scores, remedial, category averages and final grade per subject. It is view-only. Teacher notes and other students are never sent.
- A new or removed code ends the old session at once. Wrong codes are rate-limited (10 per 15 min per IP). Student tokens are rejected by every teacher route.
- Code: `server/src/routes/student.js`, `server/src/lib/accessCode.js`, `client/src/pages/StudentPage.jsx`, `client/src/components/AccessCodesModal.jsx`; tests in `server/test/student-access.test.js`.
- The student page also has a **Materi** tab: every material shared with the student's active classes, with links and files. Task files show under each task. Files are served by `/api/student/attachments/:id/file`, only when the material or task is shared with one of the student's active classes.
