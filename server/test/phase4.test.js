import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import { semesterOf } from '../src/lib/grades.js';
import { classStats } from '../../shared/stats.js';

// Phase 4: dashboard "Perlu remedial" (final grade below KKTP) and class statistics.
let agent;
beforeEach(async () => {
  const db = openDb(':memory:', { log: () => {} });
  agent = request.agent(createApp(db, { uploadDir: 'unused' }));
  await agent.post('/api/auth/login').send({ username: 'guru', password: 'guru12345' }).expect(200);
});

const GAME_DEV = 1;
const KKA = 2;
const NOW = semesterOf();

async function makeClass(name, subjectIds, names) {
  const cls = (await agent.post('/api/classes')
    .send({ name, grade_level: 'X', academic_year: '2026/2027', subject_ids: subjectIds }).expect(201)).body.class;
  const rows = names.map((n, i) => ({ rowNumber: i + 2, data: { absen_no: i + 1, name: n } }));
  const students = (await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows }).expect(200)).body.students;
  return { cls, students, course: (subjectId) => cls.subjects.find((s) => s.subject_id === subjectId).course_id };
}

let taskNo = 0;
async function gradedTask(subjectId, courseId, scores, semester = NOW) {
  const task = (await agent.post('/api/tasks').send({
    subject_id: subjectId, title: `Tugas ${++taskNo}`, semester, courses: [{ course_id: courseId, due_at: null }],
  }).expect(201)).body.task;
  await agent.put(`/api/tasks/${task.id}/courses/${courseId}/submissions`).send({
    items: scores.map(([student, score, status = 'submitted']) => ({ student_id: student.id, status, ...(score != null ? { score } : {}) })),
  }).expect(200);
  return task;
}

describe('dashboard remedial list', () => {
  it('lists students whose final grade this semester is below the KKTP, per class and subject, lowest first', async () => {
    const a = await makeClass('X A', [GAME_DEV, KKA], ['Andi', 'Bela', 'Citra', 'Dodi']);
    const [andi, bela, citra, dodi] = a.students;
    const low = await gradedTask(GAME_DEV, a.course(GAME_DEV), [[andi, 90], [bela, 60], [citra, null, 'missing']]);
    await gradedTask(KKA, a.course(KKA), [[andi, 74], [bela, 80]]);
    // Low score but in the other semester: not counted now.
    await gradedTask(GAME_DEV, a.course(GAME_DEV), [[dodi, 10]], NOW === 'ganjil' ? 'genap' : 'ganjil');

    // Archived classes are left out.
    const old = await makeClass('X Lama', [GAME_DEV], ['Eko']);
    await gradedTask(GAME_DEV, old.course(GAME_DEV), [[old.students[0], 20]]);
    await agent.patch(`/api/classes/${old.cls.id}/archive`).send({ archived: true }).expect(200);

    const { body } = await agent.get('/api/overview').expect(200);
    expect(body.semester).toBe(NOW);
    expect(body.remedial).toEqual([
      expect.objectContaining({
        class_name: 'X A', subject_id: GAME_DEV, kktp: 75,
        students: [{ id: citra.id, name: 'Citra', absen_no: 3, final: 0 }, { id: bela.id, name: 'Bela', absen_no: 2, final: 60 }],
      }),
      expect.objectContaining({ class_name: 'X A', subject_id: KKA, students: [expect.objectContaining({ name: 'Andi', final: 74 })] }),
    ]);

    // Subjects without a KKTP are skipped; a remedial score that lifts the final grade removes the student.
    const kka = (await agent.get('/api/overview/subjects')).body.subjects.find((s) => s.id === KKA);
    await agent.put(`/api/grades/subjects/${KKA}`).send({ kktp: null, categories: kka.categories }).expect(200);
    await agent.put(`/api/tasks/${low.id}/courses/${a.course(GAME_DEV)}/submissions`)
      .send({ items: [{ student_id: bela.id, remedial_score: 100 }] }).expect(200);

    const after = (await agent.get('/api/overview')).body.remedial;
    expect(after).toHaveLength(1);
    expect(after[0].students.map((s) => s.name)).toEqual(['Citra']);
  });
});

describe('class statistics', () => {
  it('summarises a grade book: average, pass rate, on-time rate, score bands, task averages', async () => {
    const a = await makeClass('X B', [GAME_DEV], ['Andi', 'Bela', 'Citra', 'Dodi']);
    const [andi, bela, citra] = a.students;
    const t1 = await gradedTask(GAME_DEV, a.course(GAME_DEV), [[andi, 95], [bela, 70, 'late'], [citra, null, 'missing']]);
    const t2 = await gradedTask(GAME_DEV, a.course(GAME_DEV), [[andi, 85], [bela, 80]]);

    const book = (await agent.get(`/api/grades/book?class_id=${a.cls.id}&subject_id=${GAME_DEV}&semester=${NOW}`)).body;
    const stats = classStats(book);
    // Both tasks are in the first category, so finals are plain averages: Andi 90, Bela 75, Citra 0, Dodi none.
    expect(stats).toMatchObject({
      total: 4, graded: 3, average: 55, passed: 2, pass_rate: 67,
      status_counts: { submitted: 3, late: 1, missing: 1 }, on_time_rate: 60,
    });
    expect(Object.fromEntries(stats.bands.map((b) => [b.key, b.count]))).toEqual({ 90: 1, 80: 0, 70: 1, 60: 0, 0: 1 });
    expect(stats.task_averages).toEqual({ [t1.id]: 55, [t2.id]: 82.5 });

    expect(classStats({ ...book, kktp: null })).toMatchObject({ passed: null, pass_rate: null });
    expect(classStats({ kktp: 75, tasks: [], students: [] })).toMatchObject({ average: null, pass_rate: null, on_time_rate: null });
  });
});
