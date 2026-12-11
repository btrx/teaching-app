import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { createApp } from '../src/app.js';
import { semesterOf } from '../src/lib/grades.js';

// Phase 4: access codes and the read-only student view (/siswa).
let app;
let teacher;
let uploadDir;
beforeEach(async () => {
  const db = openDb(':memory:', { log: () => {} });
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kelasku-student-'));
  app = createApp(db, { uploadDir });
  teacher = request.agent(app);
  await teacher.post('/api/auth/login').send({ username: 'guru', password: 'guru12345' }).expect(200);
});
afterEach(() => fs.rmSync(uploadDir, { recursive: true, force: true }));

const GAME_DEV = 1;
const NOW = semesterOf();

async function setup() {
  const cls = (await teacher.post('/api/classes')
    .send({ name: 'X PPLG 1', grade_level: 'X', academic_year: '2026/2027', subject_ids: [GAME_DEV] }).expect(201)).body.class;
  const rows = ['Andi', 'Bela', 'Citra'].map((name, i) => ({ rowNumber: i + 2, data: { absen_no: i + 1, name } }));
  const students = (await teacher.post(`/api/classes/${cls.id}/students/import`).send({ rows }).expect(200)).body.students;
  const courseId = cls.subjects[0].course_id;
  const task = (await teacher.post('/api/tasks').send({
    subject_id: GAME_DEV, title: 'Platformer', semester: NOW, courses: [{ course_id: courseId, due_at: null }],
  }).expect(201)).body.task;
  await teacher.put(`/api/tasks/${task.id}/courses/${courseId}/submissions`).send({
    items: [
      { student_id: students[0].id, status: 'submitted', score: 90, note: 'private teacher note', link: 'https://github.com/andi/game' },
      { student_id: students[1].id, status: 'late', score: 60 },
    ],
  }).expect(200);
  return { cls, students, task, base: `/api/classes/${cls.id}/students` };
}

const dashed = (code) => `${code.slice(0, 4).toLowerCase()}-${code.slice(4).toLowerCase()}`;

describe('access codes', () => {
  it('generates unique codes for students without one, and new codes for everyone on request', async () => {
    const { base } = await setup();
    const first = (await teacher.post(`${base}/access-codes`).send({}).expect(200)).body;
    expect(first.changed).toBe(3);
    const codes = first.students.map((s) => s.access_code);
    expect(new Set(codes).size).toBe(3);
    for (const c of codes) expect(c).toMatch(/^[A-HJKMNP-Z2-9]{8}$/);

    expect((await teacher.post(`${base}/access-codes`).send({}).expect(200)).body.changed).toBe(0);
    const again = (await teacher.post(`${base}/access-codes`).send({ regenerate: true }).expect(200)).body;
    expect(again.changed).toBe(3);
    expect(again.students.map((s) => s.access_code)).not.toEqual(codes);
  });

  it('lets a student see only their own tasks and grades, without teacher notes', async () => {
    const { base, students, task } = await setup();
    const { students: withCodes } = (await teacher.post(`${base}/access-codes`).send({})).body;
    const student = request.agent(app);

    await student.post('/api/student/login').send({ code: 'AAAA-AAAA' }).expect(401, { error: 'invalid_code' });
    await student.post('/api/student/login').send({ code: dashed(withCodes[0].access_code) }).expect(204);

    const me = (await student.get('/api/student/me').expect(200)).body.student;
    expect(me).toMatchObject({ id: students[0].id, name: 'Andi', classes: [expect.objectContaining({ name: 'X PPLG 1', absen_no: 1 })] });

    const report = (await student.get(`/api/student/report?semester=${NOW}`).expect(200)).body;
    expect(report.courses).toHaveLength(1);
    expect(report.courses[0]).toMatchObject({ subject_name: 'Game Development', kktp: 75, final: 90, passed: true });
    expect(report.courses[0].tasks).toEqual([expect.objectContaining({
      id: task.id, title: 'Platformer', status: 'submitted', score: 90, link: 'https://github.com/andi/game',
    })]);
    const text = JSON.stringify(report);
    expect(text).not.toContain('private teacher note');
    expect(text).not.toContain('Bela');
    expect(text).not.toContain('Citra');
  });

  it('never lets a student session reach the teacher API, even with the token in the teacher cookie', async () => {
    const { base } = await setup();
    const { students } = (await teacher.post(`${base}/access-codes`).send({})).body;
    const student = request.agent(app);
    const login = await student.post('/api/student/login').send({ code: students[0].access_code }).expect(204);

    await student.get('/api/overview').expect(401);
    const token = /student_token=([^;]+)/.exec(login.headers['set-cookie'].join(';'))[1];
    await request(app).get('/api/overview').set('Cookie', `token=${token}`).expect(401);
    await request(app).get('/api/auth/me').set('Cookie', `token=${token}`).expect(401);
  });

  it('a new or removed code ends the old session at once', async () => {
    const { base, students } = await setup();
    const { students: withCodes } = (await teacher.post(`${base}/access-codes`).send({})).body;
    const student = request.agent(app);
    await student.post('/api/student/login').send({ code: withCodes[0].access_code }).expect(204);

    const renewed = (await teacher.post(`${base}/${students[0].id}/access-code`).expect(200)).body.student;
    expect(renewed.access_code).not.toBe(withCodes[0].access_code);
    await student.get('/api/student/me').expect(401);
    await student.post('/api/student/login').send({ code: withCodes[0].access_code }).expect(401);

    await student.post('/api/student/login').send({ code: renewed.access_code }).expect(204);
    await teacher.delete(`${base}/${students[0].id}/access-code`).expect(200);
    await student.get('/api/student/me').expect(401);
  });

  it('hides archived classes and limits wrong-code attempts', async () => {
    const { base, cls } = await setup();
    const { students } = (await teacher.post(`${base}/access-codes`).send({})).body;
    const student = request.agent(app);
    await student.post('/api/student/login').send({ code: students[0].access_code }).expect(204);
    await teacher.patch(`/api/classes/${cls.id}/archive`).send({ archived: true }).expect(200);
    expect((await student.get('/api/student/report').expect(200)).body.courses).toEqual([]);

    const guesser = request.agent(app);
    for (let i = 0; i < 10; i++) await guesser.post('/api/student/login').send({ code: 'ZZZZZZZZ' }).expect(401);
    await guesser.post('/api/student/login').send({ code: students[1].access_code }).expect(429);
  });

  it('only the teacher can make codes', async () => {
    const { base } = await setup();
    await request(app).post(`${base}/access-codes`).send({}).expect(401);
  });
});

describe('student materials and files', () => {
  it('shows materials of their own classes and only serves files shared with them', async () => {
    const { base, cls, task } = await setup();
    const { students } = (await teacher.post(`${base}/access-codes`).send({})).body;
    const other = (await teacher.post('/api/classes')
      .send({ name: 'X PPLG 2', grade_level: 'X', academic_year: '2026/2027', subject_ids: [GAME_DEV] }).expect(201)).body.class;

    const mine = (await teacher.post('/api/materials').send({
      subject_id: GAME_DEV, title: 'Pengenalan Godot', meeting_no: 1, course_ids: [cls.subjects[0].course_id],
      attachments: [{ kind: 'link', label: 'Docs', url: 'https://docs.godotengine.org' }],
    }).expect(201)).body.material;
    const theirs = (await teacher.post('/api/materials').send({
      subject_id: GAME_DEV, title: 'Materi kelas lain', course_ids: [other.subjects[0].course_id],
    }).expect(201)).body.material;
    const upload = (owner, id, name) => teacher.post(`/api/attachments?owner=${owner}&id=${id}`)
      .attach('file', Buffer.from('%PDF-1.4 test'), name).expect(201).then((r) => r.body.attachment);
    const myFile = await upload('material', mine.id, 'Modul 1.pdf');
    const taskFile = await upload('task', task.id, 'Soal.pdf');
    const otherFile = await upload('material', theirs.id, 'Rahasia.pdf');

    const student = request.agent(app);
    await student.get(`/api/student/attachments/${myFile.id}/file`).expect(401);
    await student.post('/api/student/login').send({ code: students[0].access_code }).expect(204);

    const { courses } = (await student.get('/api/student/materials').expect(200)).body;
    expect(courses).toHaveLength(1);
    expect(courses[0].materials.map((m) => m.title)).toEqual(['Pengenalan Godot']);
    expect(courses[0].materials[0].attachments.map((a) => a.label)).toEqual(['Docs', 'Modul 1.pdf']);
    expect(JSON.stringify(courses)).not.toContain('stored_name');

    const report = (await student.get(`/api/student/report?semester=${NOW}`)).body;
    expect(report.courses[0].tasks[0].attachments).toEqual([expect.objectContaining({ id: taskFile.id, label: 'Soal.pdf' })]);

    const file = await student.get(`/api/student/attachments/${myFile.id}/file`).expect(200);
    expect(file.headers['content-disposition']).toMatch(/^inline/);
    await student.get(`/api/student/attachments/${taskFile.id}/file`).expect(200);
    await student.get(`/api/student/attachments/${otherFile.id}/file`).expect(404);

    // Archived class: its files are no longer served.
    await teacher.patch(`/api/classes/${cls.id}/archive`).send({ archived: true }).expect(200);
    await student.get(`/api/student/attachments/${myFile.id}/file`).expect(404);
    expect((await student.get('/api/student/materials')).body.courses).toEqual([]);
  });
});
