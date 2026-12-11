import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { createApp } from '../src/app.js';

// Each test gets a fresh in-memory database with the default dev teacher (guru / guru12345).
let agent;
beforeEach(async () => {
  const db = openDb(':memory:', { log: () => {} });
  agent = request.agent(createApp(db));
  await agent.post('/api/auth/login').send({ username: 'guru', password: 'guru12345' }).expect(200);
});

async function createClass(body = {}) {
  const res = await agent.post('/api/classes').send({
    name: 'XI PPLG 1', grade_level: 'XI', academic_year: '2026/2027', subject_ids: [1], ...body,
  }).expect(201);
  return res.body.class;
}

describe('auth', () => {
  it('rejects requests without login', async () => {
    const db = openDb(':memory:', { log: () => {} });
    await request(createApp(db)).get('/api/classes').expect(401);
  });

  it('rejects a wrong password', async () => {
    const db = openDb(':memory:', { log: () => {} });
    const res = await request(createApp(db)).post('/api/auth/login').send({ username: 'guru', password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('invalid_credentials');
  });

  it('returns the logged-in user and logs out', async () => {
    const me = await agent.get('/api/auth/me').expect(200);
    expect(me.body.user).toMatchObject({ username: 'guru', role: 'teacher' });
    await agent.post('/api/auth/logout').expect(204);
    await agent.get('/api/auth/me').expect(401);
  });

  it('changes the password', async () => {
    await agent.post('/api/auth/password').send({ current: 'wrong', next: 'newpassword1' }).expect(400);
    await agent.post('/api/auth/password').send({ current: 'guru12345', next: 'newpassword1' }).expect(204);
    await agent.post('/api/auth/logout');
    await agent.post('/api/auth/login').send({ username: 'guru', password: 'newpassword1' }).expect(200);
  });
});

describe('classes', () => {
  it('creates, lists, updates and archives a class', async () => {
    const cls = await createClass();
    expect(cls.subjects.map((s) => s.code)).toEqual(['PPLG-GD']);

    const list = await agent.get('/api/classes').expect(200);
    expect(list.body.classes).toHaveLength(1);

    const upd = await agent.put(`/api/classes/${cls.id}`).send({
      name: 'X PPLG 1', grade_level: 'X', academic_year: '2026/2027', subject_ids: [1, 2],
    }).expect(200);
    expect(upd.body.class.subjects).toHaveLength(2);

    await agent.patch(`/api/classes/${cls.id}/archive`).send({ archived: true }).expect(200);
    expect((await agent.get('/api/classes')).body.classes).toHaveLength(0);
    expect((await agent.get('/api/classes?archived=1')).body.classes).toHaveLength(1);
  });

  it('rejects duplicate class names in the same year and bad input', async () => {
    await createClass();
    const dup = await agent.post('/api/classes').send({ name: 'XI PPLG 1', grade_level: 'XI', academic_year: '2026/2027' });
    expect(dup.status).toBe(409);
    await agent.post('/api/classes').send({ name: '', grade_level: 'XIII', academic_year: '2026' }).expect(400);
  });

  it('only deletes empty classes', async () => {
    const cls = await createClass();
    await agent.post(`/api/classes/${cls.id}/students`).send({ name: 'Budi' }).expect(201);
    const res = await agent.delete(`/api/classes/${cls.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('class_not_empty');
  });
});

describe('students', () => {
  it('adds, edits and removes a student', async () => {
    const cls = await createClass();
    const add = await agent.post(`/api/classes/${cls.id}/students`)
      .send({ absen_no: 1, nis: '12345', nisn: '81234567', name: 'Siti Aminah', gender: 'Perempuan' }).expect(201);
    expect(add.body.student).toMatchObject({ nisn: '0081234567', gender: 'P', absen_no: 1 });

    const dup = await agent.post(`/api/classes/${cls.id}/students`).send({ nis: '12345', name: 'Other' });
    expect(dup.status).toBe(409);

    const id = add.body.student.id;
    await agent.put(`/api/classes/${cls.id}/students/${id}`).send({ nis: '12345', name: 'Siti A.', gender: 'P', absen_no: 2 }).expect(200);
    await agent.delete(`/api/classes/${cls.id}/students/${id}`).expect(204);
    expect((await agent.get(`/api/classes/${cls.id}/students`)).body.students).toHaveLength(0);
  });

  it('imports rows, and re-importing updates instead of duplicating', async () => {
    const cls = await createClass();
    const rows = [
      { rowNumber: 2, data: { absen_no: 1, nis: '1001', name: 'Andi', gender: 'L' } },
      { rowNumber: 3, data: { absen_no: 2, nis: '1002', name: 'Bela', gender: 'P' } },
    ];
    const first = await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows }).expect(200);
    expect(first.body).toMatchObject({ created: 2, updated: 0 });

    rows[0].data.name = 'Andi Pratama';
    const second = await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows }).expect(200);
    expect(second.body).toMatchObject({ created: 0, updated: 2 });
    expect(second.body.students.map((s) => s.name)).toEqual(['Andi Pratama', 'Bela']);
  });

  it('saves nothing when any import row is invalid', async () => {
    const cls = await createClass();
    const res = await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows: [
      { rowNumber: 2, data: { nis: '1001', name: 'Andi', gender: 'L' } },
      { rowNumber: 3, data: { nis: '1001', name: '', gender: 'X' } },
    ] });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('import_invalid');
    expect(res.body.rows.map((e) => `${e.row}:${e.field}:${e.code}`).sort())
      .toEqual(['3:gender:gender_format', '3:name:required', '3:nis:duplicate_in_file']);
    expect((await agent.get(`/api/classes/${cls.id}/students`)).body.students).toHaveLength(0);
  });

  it('treats an empty or "-" NISN (and other optional fields) as no data', async () => {
    const cls = await createClass();
    const res = await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows: [
      { rowNumber: 2, data: { absen_no: 1, nis: '3001', nisn: '-', name: 'Dewi', gender: 'P' } },
      { rowNumber: 3, data: { absen_no: 2, nis: '3002', nisn: ' - ', name: 'Eko', gender: 'L' } },
      { rowNumber: 4, data: { absen_no: '–', nis: '3003', nisn: '', name: 'Fitri', gender: '-' } },
    ] }).expect(200);
    expect(res.body).toMatchObject({ created: 3 });
    expect(res.body.students.map((s) => [s.name, s.nisn, s.gender, s.absen_no])).toEqual([
      ['Dewi', null, 'P', 1], ['Eko', null, 'L', 2], ['Fitri', null, null, null],
    ]);
    // A real NISN is still checked.
    await agent.post(`/api/classes/${cls.id}/students`).send({ name: 'Gilang', nisn: '12-34' }).expect(400);
  });

  it('moves a student to a new class next year by NIS without losing the old record', async () => {
    const old = await createClass({ name: 'X PPLG 1', grade_level: 'X', academic_year: '2025/2026' });
    const next = await createClass();
    await agent.post(`/api/classes/${old.id}/students`).send({ nis: '2001', name: 'Citra' }).expect(201);
    await agent.post(`/api/classes/${next.id}/students`).send({ nis: '2001', name: 'Citra' }).expect(201);
    const overview = await agent.get('/api/overview').expect(200);
    expect(overview.body.counts.students).toBe(1);
    expect((await agent.get(`/api/classes/${old.id}/students`)).body.students).toHaveLength(1);
  });
});
