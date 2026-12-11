import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import { openDb } from '../src/db/index.js';
import { createApp } from '../src/app.js';

// Phase 2: materials, tasks, student records, attachments, dashboard "due soon".
let agent;
let app;
let uploadDir;

beforeEach(async () => {
  uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kelasku-test-'));
  const db = openDb(':memory:', { log: () => {} });
  app = createApp(db, { uploadDir, maxUploadBytes: 1024 });
  agent = request.agent(app);
  await agent.post('/api/auth/login').send({ username: 'guru', password: 'guru12345' }).expect(200);
});
afterEach(() => fs.rmSync(uploadDir, { recursive: true, force: true }));

const GAME_DEV = 1;
const KKA = 2;

async function createClass(name, subject_ids = [GAME_DEV]) {
  const res = await agent.post('/api/classes')
    .send({ name, grade_level: name.split(' ')[0], academic_year: '2026/2027', subject_ids }).expect(201);
  return res.body.class;
}
const courseOf = (cls, subjectId = GAME_DEV) => cls.subjects.find((s) => s.subject_id === subjectId).course_id;

async function addStudents(cls, names) {
  const rows = names.map((name, i) => ({ rowNumber: i + 2, data: { absen_no: i + 1, name } }));
  const res = await agent.post(`/api/classes/${cls.id}/students/import`).send({ rows }).expect(200);
  return res.body.students;
}

/** Local time as stored: 'YYYY-MM-DD HH:MM'. */
function localTime(offsetDays) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

const settle = () => new Promise((r) => setTimeout(r, 50)); // file removal runs after the response

describe('materials', () => {
  it('is written once, shared with several classes, edited and deleted', async () => {
    const a = await createClass('XI PPLG 1');
    const b = await createClass('XI PPLG 2');
    const created = await agent.post('/api/materials').send({
      subject_id: GAME_DEV, title: 'Pengenalan Godot', meeting_no: 1, description: 'Instalasi dan antarmuka',
      course_ids: [courseOf(a), courseOf(b)],
      attachments: [{ kind: 'link', label: 'Repo contoh', url: 'https://github.com/example/godot-intro' }],
    }).expect(201);
    const m = created.body.material;
    expect(m.courses.map((c) => c.class_name)).toEqual(['XI PPLG 1', 'XI PPLG 2']);
    expect(m.attachments).toMatchObject([{ kind: 'link', label: 'Repo contoh' }]);

    expect((await agent.get(`/api/materials?class_id=${b.id}`)).body.materials).toHaveLength(1);

    // Stop sharing with class B, replace the link.
    const edited = await agent.put(`/api/materials/${m.id}`).send({
      subject_id: GAME_DEV, title: 'Pengenalan Godot 4', meeting_no: 1, course_ids: [courseOf(a)],
      attachments: [{ kind: 'link', url: 'https://youtu.be/abc' }],
    }).expect(200);
    expect(edited.body.material).toMatchObject({ title: 'Pengenalan Godot 4', description: null });
    expect(edited.body.material.attachments.map((x) => x.url)).toEqual(['https://youtu.be/abc']);
    expect((await agent.get(`/api/materials?class_id=${b.id}`)).body.materials).toHaveLength(0);

    await agent.delete(`/api/materials/${m.id}`).expect(204);
    await agent.get(`/api/materials/${m.id}`).expect(404);
  });

  it('rejects a class that does not have the subject, and non-web links', async () => {
    const kkaOnly = await createClass('X PPLG 1', [KKA]);
    const res = await agent.post('/api/materials')
      .send({ subject_id: GAME_DEV, title: 'Salah kelas', course_ids: [courseOf(kkaOnly, KKA)] }).expect(400);
    expect(res.body.fields).toEqual([{ field: 'course_ids', code: 'invalid' }]);
    await agent.post('/api/materials').send({
      subject_id: KKA, title: 'Link aneh', attachments: [{ kind: 'link', url: 'javascript:alert(1)' }],
    }).expect(400);
  });
});

describe('tasks and student records', () => {
  it('tracks each student per class and keeps records when the due date changes', async () => {
    const a = await createClass('XI PPLG 1');
    const b = await createClass('XI PPLG 2');
    const [andi, bela, citra] = await addStudents(a, ['Andi', 'Bela', 'Citra']);
    await addStudents(b, ['Dodi', 'Eka']);

    const task = (await agent.post('/api/tasks').send({
      subject_id: GAME_DEV, title: 'Game platformer sederhana', kind: 'group',
      courses: [{ course_id: courseOf(a), due_at: '2026-12-10T23:59' }, { course_id: courseOf(b), due_at: null }],
    }).expect(201)).body.task;
    expect(task.courses).toMatchObject([
      { class_name: 'XI PPLG 1', due_at: '2026-12-10 23:59', total: 3, pending: 3 },
      { class_name: 'XI PPLG 2', due_at: null, total: 2, pending: 2 },
    ]);

    const url = `/api/tasks/${task.id}/courses/${courseOf(a)}/submissions`;
    const list = (await agent.get(url).expect(200)).body;
    expect(list.course.class_name).toBe('XI PPLG 1');
    expect(list.students.map((s) => [s.name, s.status])).toEqual([['Andi', 'pending'], ['Bela', 'pending'], ['Citra', 'pending']]);

    const saved = (await agent.put(url).send({ items: [
      { student_id: andi.id, status: 'submitted', link: 'https://github.com/andi/platformer' },
      { student_id: bela.id, status: 'late', note: 'Kumpul hari Senin' },
      { student_id: citra.id, status: 'missing' },
    ] }).expect(200)).body.students;
    expect(saved.map((s) => s.status)).toEqual(['submitted', 'late', 'missing']);

    // Changing only the status keeps the link; '' clears a note.
    await agent.put(url).send({ items: [{ student_id: andi.id, status: 'late' }, { student_id: bela.id, note: '' }] }).expect(200);
    const after = (await agent.get(url)).body.students;
    expect(after[0]).toMatchObject({ status: 'late', link: 'https://github.com/andi/platformer' });
    expect(after[1]).toMatchObject({ status: 'late', note: null });

    // A student from another class cannot be recorded here; bad links are rejected.
    const dodi = (await agent.get(`/api/classes/${b.id}/students`)).body.students[0];
    await agent.put(url).send({ items: [{ student_id: dodi.id, status: 'submitted' }] }).expect(400);
    await agent.put(url).send({ items: [{ student_id: andi.id, link: 'not a url' }] }).expect(400);

    // New due date for class A, class B removed: A keeps its records, B's are gone.
    const edited = (await agent.put(`/api/tasks/${task.id}`).send({
      subject_id: GAME_DEV, title: 'Game platformer sederhana', kind: 'group',
      courses: [{ course_id: courseOf(a), due_at: '2026-12-12 23:59' }],
    }).expect(200)).body.task;
    expect(edited.courses).toMatchObject([{ due_at: '2026-12-12 23:59', submitted: 0, late: 2, missing: 1, pending: 0 }]);
    await agent.get(`/api/tasks/${task.id}/courses/${courseOf(b)}/submissions`).expect(404);

    expect((await agent.get(`/api/tasks?class_id=${b.id}`)).body.tasks).toHaveLength(0);
    expect((await agent.get(`/api/tasks?subject_id=${GAME_DEV}`)).body.tasks).toHaveLength(1);
  });

  it('keeps the task when a class stops taking the subject', async () => {
    const a = await createClass('XI PPLG 1');
    const task = (await agent.post('/api/tasks').send({
      subject_id: GAME_DEV, title: 'Tugas 1', courses: [{ course_id: courseOf(a) }],
    }).expect(201)).body.task;
    await agent.put(`/api/classes/${a.id}`)
      .send({ name: 'XI PPLG 1', grade_level: 'XI', academic_year: '2026/2027', subject_ids: [KKA] }).expect(200);
    expect((await agent.get(`/api/tasks/${task.id}`)).body.task.courses).toEqual([]);
  });

  it('lists tasks due within a week on the dashboard with pending counts', async () => {
    const a = await createClass('XI PPLG 1');
    const [andi] = await addStudents(a, ['Andi', 'Bela']);
    const make = (title, due_at) => agent.post('/api/tasks')
      .send({ subject_id: GAME_DEV, title, courses: [{ course_id: courseOf(a), due_at }] }).expect(201);
    const soon = (await make('Besok', localTime(1))).body.task;
    await make('Kemarin', localTime(-1));
    await make('Bulan depan', localTime(30));
    await make('Tanpa tenggat', null);
    await agent.put(`/api/tasks/${soon.id}/courses/${courseOf(a)}/submissions`)
      .send({ items: [{ student_id: andi.id, status: 'submitted' }] }).expect(200);

    const { due } = (await agent.get('/api/overview').expect(200)).body;
    expect(due.map((d) => [d.title, d.overdue, d.pending])).toEqual([['Kemarin', true, 2], ['Besok', false, 1]]);
  });
});

describe('attachments', () => {
  it('uploads, serves and removes files', async () => {
    const task = (await agent.post('/api/tasks').send({ subject_id: KKA, title: 'Lembar kerja' }).expect(201)).body.task;
    const up = await agent.post(`/api/attachments?owner=task&id=${task.id}`)
      .attach('file', Buffer.from('%PDF-1.4 test'), 'Lembar Kerja 1.pdf').expect(201);
    const pdf = up.body.attachment;
    expect(pdf).toMatchObject({ kind: 'file', label: 'Lembar Kerja 1.pdf', mime: 'application/pdf', size: 13 });
    expect(pdf.stored_name).toBeUndefined();

    const view = await agent.get(`/api/attachments/${pdf.id}/file`).expect(200);
    expect(view.headers['content-type']).toMatch(/application\/pdf/);
    expect(view.headers['content-disposition']).toMatch(/^inline/);

    // Anything that is not a PDF or image is downloaded, never shown, even HTML.
    const html = (await agent.post(`/api/attachments?owner=task&id=${task.id}`)
      .attach('file', Buffer.from('<script>alert(1)</script>'), 'x.html').expect(201)).body.attachment;
    const dl = await agent.get(`/api/attachments/${html.id}/file`).expect(200);
    expect(dl.headers['content-type']).toMatch(/application\/octet-stream/);
    expect(dl.headers['content-disposition']).toMatch(/^attachment/);
    expect(dl.headers['x-content-type-options']).toBe('nosniff');

    // Login required.
    await request(app).get(`/api/attachments/${pdf.id}/file`).expect(401);

    // Too big (limit is 1 KB in tests); unknown owner.
    const big = await agent.post(`/api/attachments?owner=task&id=${task.id}`)
      .attach('file', Buffer.alloc(2048), 'besar.zip').expect(413);
    expect(big.body.error).toBe('file_too_large');
    await agent.post('/api/attachments?owner=task&id=999').attach('file', Buffer.from('x'), 'a.txt').expect(404);
    await settle();
    expect(fs.readdirSync(uploadDir)).toHaveLength(2);

    // Saving the task without the HTML file deletes it; deleting the task deletes the rest.
    const kept = (await agent.put(`/api/tasks/${task.id}`)
      .send({ subject_id: KKA, title: 'Lembar kerja', attachments: [{ id: pdf.id }] }).expect(200)).body.task;
    expect(kept.attachments.map((x) => x.id)).toEqual([pdf.id]);
    await settle();
    expect(fs.readdirSync(uploadDir)).toHaveLength(1);
    await agent.delete(`/api/tasks/${task.id}`).expect(204);
    await settle();
    expect(fs.readdirSync(uploadDir)).toHaveLength(0);
  });
});
