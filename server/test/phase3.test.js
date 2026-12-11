import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import { effectiveScore } from '../src/lib/grades.js';

// Phase 3: scores, weighted categories, KKTP and remedial, grade book, grading settings.
let agent;
beforeEach(async () => {
  const db = openDb(':memory:', { log: () => {} });
  agent = request.agent(createApp(db, { uploadDir: 'unused' }));
  await agent.post('/api/auth/login').send({ username: 'guru', password: 'guru12345' }).expect(200);
});

const GAME_DEV = 1;

async function setup() {
  const cls = (await agent.post('/api/classes')
    .send({ name: 'XI PPLG 1', grade_level: 'XI', academic_year: '2026/2027', subject_ids: [GAME_DEV] }).expect(201)).body.class;
  const rows = ['Andi', 'Bela', 'Citra'].map((name, i) => ({ rowNumber: i + 2, data: { absen_no: i + 1, name } }));
  const students = (await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows }).expect(200)).body.students;
  const subject = (await agent.get('/api/overview/subjects')).body.subjects.find((s) => s.id === GAME_DEV);
  const cat = Object.fromEntries(subject.categories.map((c) => [c.name, c.id]));
  const courseId = cls.subjects[0].course_id;
  const task = async (title, category, due = '2026-12-10 23:59') => (await agent.post('/api/tasks').send({
    subject_id: GAME_DEV, title, category_id: cat[category], courses: [{ course_id: courseId, due_at: due }],
  }).expect(201)).body.task;
  const record = (t, items) => agent.put(`/api/tasks/${t.id}/courses/${courseId}/submissions`).send({ items });
  return { cls, students, subject, cat, task, record };
}

describe('grading rules', () => {
  it('scores missing work as 0 and caps remedial at the KKTP', () => {
    expect(effectiveScore(undefined, 75)).toBe(null);
    expect(effectiveScore({ status: 'submitted', score: null }, 75)).toBe(null);
    expect(effectiveScore({ status: 'missing', score: null }, 75)).toBe(0);
    expect(effectiveScore({ status: 'submitted', score: 50, remedial_score: 90 }, 75)).toBe(75);
    expect(effectiveScore({ status: 'submitted', score: 80, remedial_score: 70 }, 75)).toBe(80);
    expect(effectiveScore({ status: 'submitted', score: 50, remedial_score: 90 }, null)).toBe(90);
  });
});

describe('grading', () => {
  it('starts every subject with KKTP 75 and three weighted categories; tasks get a category and semester', async () => {
    const { subject, cat, task } = await setup();
    expect(subject.kktp).toBe(75);
    expect(subject.categories.map((c) => [c.name, c.weight])).toEqual([['Tugas', 30], ['Praktik', 40], ['Sumatif', 30]]);

    const plain = (await agent.post('/api/tasks').send({ subject_id: GAME_DEV, title: 'Tanpa kategori' }).expect(201)).body.task;
    expect(plain).toMatchObject({ category_id: cat.Tugas, category_name: 'Tugas' });
    expect((await task('Desember', 'Praktik')).semester).toBe('ganjil');
    expect((await task('Februari', 'Praktik', '2027-02-01 10:00')).semester).toBe('genap');

    await agent.post('/api/tasks').send({ subject_id: 2, title: 'Kategori mapel lain', category_id: cat.Tugas }).expect(400);
  });

  it('builds the grade book: weighted categories, missing = 0, remedial capped, empty categories left out', async () => {
    const { cls, students: [andi, bela], cat, task, record } = await setup();
    const t1 = await task('Tugas 1', 'Tugas');
    const t2 = await task('Tugas 2', 'Tugas');
    const p1 = await task('Praktik 1', 'Praktik');
    await task('Semester genap', 'Sumatif', '2027-03-01 10:00'); // not in the Ganjil book

    await record(t1, [{ student_id: andi.id, status: 'submitted', score: 80 }, { student_id: bela.id, status: 'missing' }]).expect(200);
    await record(t2, [{ student_id: andi.id, status: 'submitted', score: 90 }, { student_id: bela.id, status: 'late', score: 60 }]).expect(200);
    await record(p1, [
      { student_id: andi.id, status: 'submitted', score: 70 },
      { student_id: bela.id, status: 'submitted', score: 50, remedial_score: 90 },
    ]).expect(200);

    const book = (await agent.get(`/api/grades/book?class_id=${cls.id}&subject_id=${GAME_DEV}&semester=ganjil`).expect(200)).body;
    expect(book.kktp).toBe(75);
    expect(book.tasks.map((t) => t.title)).toEqual(['Tugas 1', 'Tugas 2', 'Praktik 1']);
    const [a, b, c] = book.students;

    // Andi: Tugas (80+90)/2 = 85, Praktik 70, no Sumatif yet → (85×30 + 70×40) / 70 = 76.4 → 76
    expect(a.averages).toEqual({ [cat.Tugas]: 85, [cat.Praktik]: 70, [cat.Sumatif]: null });
    expect(a).toMatchObject({ final: 76, passed: true, below_kktp: [p1.id] });

    // Bela: Tugas (0+60)/2 = 30, Praktik remedial 90 capped to 75 → (30×30 + 75×40) / 70 = 55.7 → 56
    expect(b.cells[t1.id]).toMatchObject({ status: 'missing', score: null, effective: 0 });
    expect(b.cells[p1.id]).toMatchObject({ score: 50, remedial_score: 90, effective: 75 });
    expect(b).toMatchObject({ final: 56, passed: false, below_kktp: [t1.id, t2.id] });

    // Citra: nothing graded yet.
    expect(c).toMatchObject({ final: null, passed: null, below_kktp: [] });

    const genap = (await agent.get(`/api/grades/book?class_id=${cls.id}&subject_id=${GAME_DEV}&semester=genap`)).body;
    expect(genap.tasks.map((t) => t.title)).toEqual(['Semester genap']);
    await agent.get(`/api/grades/book?class_id=${cls.id}&subject_id=2`).expect(404); // class does not take KKA
  });

  it('validates scores and keeps them when other fields change', async () => {
    const { students: [andi], task, record } = await setup();
    const t1 = await task('Tugas 1', 'Tugas');
    await record(t1, [{ student_id: andi.id, score: 101 }]).expect(400);
    await record(t1, [{ student_id: andi.id, score: -1 }]).expect(400);
    await record(t1, [{ student_id: andi.id, status: 'submitted', score: 87.5 }]).expect(200);
    const after = (await record(t1, [{ student_id: andi.id, note: 'bagus' }]).expect(200)).body.students[0];
    expect(after).toMatchObject({ status: 'submitted', score: 87.5, note: 'bagus' });
    const cleared = (await record(t1, [{ student_id: andi.id, score: null }]).expect(200)).body.students[0];
    expect(cleared).toMatchObject({ status: 'submitted', score: null });
  });

  it('saves KKTP and categories per subject, and protects categories in use', async () => {
    const { cls, students: [andi], cat, task, record } = await setup();
    const t1 = await task('Tugas 1', 'Tugas');
    await record(t1, [{ student_id: andi.id, status: 'submitted', score: 60 }]).expect(200);

    // Sumatif is unused: it can be removed; Tugas is renamed; a new category is added.
    const saved = (await agent.put(`/api/grades/subjects/${GAME_DEV}`).send({
      kktp: null,
      categories: [{ id: cat.Tugas, name: 'Tugas harian', weight: 50 }, { id: cat.Praktik, name: 'Praktik', weight: 30 },
        { name: 'Proyek', weight: 20 }],
    }).expect(200)).body.subject;
    expect(saved.kktp).toBe(null);
    expect(saved.categories.map((c) => [c.name, c.weight])).toEqual([['Tugas harian', 50], ['Praktik', 30], ['Proyek', 20]]);

    // No KKTP: nothing is "passed" or "below".
    const book = (await agent.get(`/api/grades/book?class_id=${cls.id}&subject_id=${GAME_DEV}&semester=ganjil`)).body;
    expect(book.students[0]).toMatchObject({ final: 60, passed: null, below_kktp: [] });

    // Tugas harian is used by a task.
    const res = await agent.put(`/api/grades/subjects/${GAME_DEV}`).send({
      kktp: 75, categories: [{ id: cat.Praktik, name: 'Praktik', weight: 100 }],
    }).expect(409);
    expect(res.body).toEqual({ error: 'category_in_use', name: 'Tugas harian' });
    await agent.put(`/api/grades/subjects/${GAME_DEV}`).send({ kktp: 101, categories: [{ name: 'X', weight: 10 }] }).expect(400);
  });
});
