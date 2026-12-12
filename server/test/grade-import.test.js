import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import { cellScore, readGradeSheet } from '../../shared/gradeImport.js';

// Importing scores from a spreadsheet: reading the file (shared) and saving it (POST /api/grades/import).

describe('reading a grade sheet', () => {
  const students = [
    { id: 1, name: 'Andi Saputra', nis: '1001', nisn: '0081234567' },
    { id: 2, name: 'Bela', nis: '1002', nisn: null },
    { id: 3, name: 'Citra', nis: null, nisn: null },
    { id: 4, name: 'Dewi', nis: null, nisn: null },
    { id: 5, name: 'Dewi', nis: null, nisn: null },
  ];
  const tasks = [{ id: 10, title: 'Kuis 1' }, { id: 11, title: 'Proyek Game' }];

  it('reads scores in many formats', () => {
    expect(cellScore(85)).toBe(85);
    expect(cellScore('85,5')).toBe(85.5);
    expect(cellScore(' 90.25 ')).toBe(90.25);
    expect(cellScore('')).toBe(null);
    expect(cellScore('-')).toBe(null);
    expect(cellScore(null)).toBe(null);
    expect(cellScore(101)).toBe(undefined);
    expect(cellScore('A')).toBe(undefined);
    expect(cellScore('-5')).toBe(undefined);
  });

  it('matches students and task columns, ignores the rest and reports problems', () => {
    const cells = [
      ['Rekap Nilai — Game Dev'],
      [],
      ['No. Absen', 'NIS', 'NISN', 'Nama', 'KUIS 1', 'Proyek  Game', 'Nilai akhir'],
      [1, '1001', null, 'Andi (nama beda)', 80, '75,5', 78],  // NIS wins over a different name
      [2, null, 81234567, 'Andi Saputra', null, null, null],  // NISN without its leading zero -> Andi again
      [3, null, null, 'citra', '-', 'A', null],                // name match, bad score
      [4, null, null, 'Dewi', 90, 90, null],                   // two students called Dewi
      [5, null, null, 'Eko', 70, 70, null],                    // not in the class
      [null, null, null, null, null, null, 81],                // class-average line, no student
    ];
    const res = readGradeSheet(cells, { students, tasks });
    expect(res.tasks.map((t) => t.id)).toEqual([10, 11]);
    expect(res.ignored).toEqual(['Nilai akhir']);
    expect(res.rows).toHaveLength(5);
    const [andi, again, citra, dewi, eko] = res.rows;
    expect(andi).toMatchObject({ rowNumber: 4, student: { id: 1 }, scores: { 10: 80, 11: 75.5 }, errors: [] });
    expect(again.errors).toEqual([{ code: 'duplicate_student', row: 4 }]);
    expect(citra.student.id).toBe(3);
    expect(citra.errors).toEqual([{ code: 'invalid_score', task_id: 11, value: 'A' }]);
    expect(dewi.errors).toEqual([{ code: 'ambiguous_student' }]);
    expect(eko).toMatchObject({ name: 'Eko', student: null, errors: [{ code: 'unknown_student' }] });
  });

  it('explains a file it cannot use', () => {
    expect(readGradeSheet([['Siswa', 'Kuis 1']], { students, tasks })).toEqual({ error: 'grade_import.no_student_column' });
    expect(readGradeSheet([['Nama', 'Ulangan']], { students, tasks })).toEqual({ error: 'grade_import.no_task_columns' });
  });
});

describe('POST /api/grades/import', () => {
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
    const rows = ['Andi', 'Bela'].map((name, i) => ({ rowNumber: i + 2, data: { absen_no: i + 1, name } }));
    const students = (await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows }).expect(200)).body.students;
    const courseId = cls.subjects[0].course_id;
    const task = (await agent.post('/api/tasks').send({
      subject_id: GAME_DEV, title: 'Kuis 1', semester: 'ganjil', courses: [{ course_id: courseId, due_at: '2026-12-10 23:59' }],
    }).expect(201)).body.task;
    return { cls, students, courseId, task };
  }

  it('saves scores, marks pending students as submitted and keeps other statuses', async () => {
    const { cls, students: [andi, bela], courseId, task } = await setup();
    await agent.put(`/api/tasks/${task.id}/courses/${courseId}/submissions`)
      .send({ items: [{ student_id: bela.id, status: 'late', note: 'sakit' }] }).expect(200);

    const res = await agent.post('/api/grades/import').send({
      class_id: cls.id, subject_id: GAME_DEV,
      scores: [{ task_id: task.id, student_id: andi.id, score: 88 }, { task_id: task.id, student_id: bela.id, score: 72.5 }],
    }).expect(200);
    expect(res.body).toEqual({ saved: 2 });

    const subs = (await agent.get(`/api/tasks/${task.id}/courses/${courseId}/submissions`)).body.students;
    expect(subs.find((s) => s.id === andi.id)).toMatchObject({ status: 'submitted', score: 88 });
    expect(subs.find((s) => s.id === bela.id)).toMatchObject({ status: 'late', score: 72.5, note: 'sakit' });

    const book = (await agent.get(`/api/grades/book?class_id=${cls.id}&subject_id=${GAME_DEV}&semester=ganjil`)).body;
    expect(book.students.find((s) => s.id === andi.id).cells[task.id].effective).toBe(88);
  });

  it('rejects tasks and students outside the class, and saves nothing', async () => {
    const { cls, students: [andi], task } = await setup();
    const other = (await agent.post('/api/classes')
      .send({ name: 'XI PPLG 2', grade_level: 'XI', academic_year: '2026/2027', subject_ids: [GAME_DEV] }).expect(201)).body.class;
    const [stranger] = (await agent.post(`/api/classes/${other.id}/students/import`)
      .send({ rows: [{ rowNumber: 2, data: { name: 'Zaki' } }] }).expect(200)).body.students;
    const otherTask = (await agent.post('/api/tasks').send({
      subject_id: GAME_DEV, title: 'Lain', courses: [{ course_id: other.subjects[0].course_id }],
    }).expect(201)).body.task;

    const send = (scores) => agent.post('/api/grades/import').send({ class_id: cls.id, subject_id: GAME_DEV, scores });
    await send([{ task_id: task.id, student_id: andi.id, score: 90 }, { task_id: task.id, student_id: stranger.id, score: 90 }]).expect(400);
    await send([{ task_id: otherTask.id, student_id: andi.id, score: 90 }]).expect(400);
    await send([{ task_id: task.id, student_id: andi.id, score: 101 }]).expect(400);
    await agent.post('/api/grades/import')
      .send({ class_id: cls.id, subject_id: 999, scores: [{ task_id: task.id, student_id: andi.id, score: 90 }] }).expect(404);

    const book = (await agent.get(`/api/grades/book?class_id=${cls.id}&subject_id=${GAME_DEV}&semester=ganjil`)).body;
    expect(book.students.find((s) => s.id === andi.id).cells[task.id].score).toBe(null);
  });

  it('is for teachers only', async () => {
    await request(createApp(openDb(':memory:', { log: () => {} }), { uploadDir: 'unused' }))
      .post('/api/grades/import').send({ class_id: 1, subject_id: 1, scores: [] }).expect(401);
  });
});
