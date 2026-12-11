import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatScore, parseScore, safeHref } from '../lib/format.js';
import { useSubjects } from '../components/ContentForm.jsx';
import { Alert } from '../components/Modal.jsx';
import { AttachmentList } from '../components/Attachments.jsx';
import { DueText, Progress } from '../components/TaskList.jsx';
import TaskFormModal from '../components/TaskFormModal.jsx';
import { BackIcon, LinkIcon, NoteIcon } from '../components/icons.jsx';

const STATUSES = ['pending', 'submitted', 'late', 'missing'];
const ACTIVE = {
  pending: 'border-slate-400 bg-slate-200 text-slate-800',
  submitted: 'border-emerald-600 bg-emerald-600 text-white',
  late: 'border-amber-500 bg-amber-500 text-white',
  missing: 'border-red-600 bg-red-600 text-white',
};

export default function TaskDetailPage() {
  const { t } = useI18n();
  const id = Number(useParams().id);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(false);

  const task = useQuery({ queryKey: ['task', id], queryFn: () => api(`/tasks/${id}`).then((r) => r.task) });
  const subjects = useSubjects();
  const remove = useMutation({
    mutationFn: () => api(`/tasks/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      navigate('/tasks');
    },
  });

  if (task.error) return <Alert>{errorMessage(t, task.error)}</Alert>;
  if (!task.data) return <p className="text-sm text-slate-500">{t('common.loading')}</p>;
  const tk = task.data;
  const courseId = Number(params.get('course')) || tk.courses[0]?.course_id;
  const course = tk.courses.find((c) => c.course_id === courseId) ?? tk.courses[0];

  return (
    <div className="space-y-5">
      <Link to="/tasks" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <BackIcon className="size-4" /> {t('tasks.title')}
      </Link>

      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold md:text-2xl">{tk.title}</h1>
            <p className="text-sm text-slate-500">
              {[tk.subject_name, tk.category_name, t(`task.kind.${tk.kind}`), `${t('grade.semester')} ${t(`semester.${tk.semester}`)}`,
                tk.meeting_no != null && t('material.meeting_n', { n: tk.meeting_no })]
                .filter(Boolean).join(' · ')}
            </p>
          </div>
          <div className="flex gap-2">
            <button className="btn-secondary" onClick={() => setEditing(true)}>{t('common.edit')}</button>
            <button className="btn-danger" disabled={remove.isPending}
              onClick={() => confirm(t('tasks.delete_confirm', { title: tk.title })) && remove.mutate()}>
              {t('common.delete')}
            </button>
          </div>
        </div>
        {tk.instructions && <p className="mt-3 text-sm whitespace-pre-line text-slate-700">{tk.instructions}</p>}
        {tk.attachments.length > 0 && <div className="mt-3"><AttachmentList items={tk.attachments} /></div>}
      </div>

      {remove.error && <Alert>{errorMessage(t, remove.error)}</Alert>}

      {tk.courses.length === 0 ? <p className="card p-8 text-center text-sm text-slate-500">{t('task.not_shared')}</p> : (
        <>
          {/* One tab per class */}
          <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 md:mx-0 md:flex-wrap md:px-0" role="tablist">
            {tk.courses.map((c) => {
              const active = c.course_id === course.course_id;
              return (
                <button key={c.course_id} role="tab" aria-selected={active}
                  onClick={() => setParams({ course: c.course_id }, { replace: true })}
                  className={`w-44 shrink-0 rounded-xl border px-3 py-2 text-left ${active ? 'border-indigo-500 bg-indigo-50 ring-1 ring-indigo-500' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                  <span className="block text-sm font-semibold">{c.class_name}</span>
                  <span className="block truncate text-xs"><DueText due={c.due_at} pending={c.pending} /></span>
                  <span className="mt-1.5 flex items-center gap-2">
                    <Progress done={c.total - c.pending} total={c.total} />
                    <span className="text-xs tabular-nums text-slate-500">{c.total - c.pending}/{c.total}</span>
                  </span>
                </button>
              );
            })}
          </div>
          <Submissions key={course.course_id} taskId={id} course={course}
            kktp={subjects.data?.find((s) => s.id === tk.subject_id)?.kktp ?? null} />
        </>
      )}

      {editing && <TaskFormModal initial={tk} onClose={() => setEditing(false)} />}
    </div>
  );
}

/** The checklist for one class: tap a status; notes and links open per student. */
function Submissions({ taskId, course, kktp }) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const key = ['submissions', taskId, course.course_id];
  const url = `/tasks/${taskId}/courses/${course.course_id}/submissions`;
  const [open, setOpen] = useState(null); // student id with note/link editor open

  const list = useQuery({ queryKey: key, queryFn: () => api(url).then((r) => r.students) });

  const save = useMutation({
    mutationFn: (items) => api(url, { method: 'PUT', body: { items } }).then((r) => r.students),
    // Show the change at once; the server's answer replaces it.
    onMutate: async (items) => {
      await qc.cancelQueries({ queryKey: key });
      const before = qc.getQueryData(key);
      const byId = new Map(items.map((i) => [i.student_id, i]));
      qc.setQueryData(key, (rows) => rows?.map((s) => (byId.has(s.id) ? { ...s, ...byId.get(s.id) } : s)));
      return { before };
    },
    onError: (_err, _items, ctx) => qc.setQueryData(key, ctx?.before),
    onSuccess: (students) => qc.setQueryData(key, students),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['task', taskId] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      qc.invalidateQueries({ queryKey: ['gradebook'] });
    },
  });
  // Typing a score for someone still "Belum" also marks them as submitted.
  const saveScore = (s, score) => save.mutate([{ student_id: s.id, score, ...(score != null && s.status === 'pending' ? { status: 'submitted' } : {}) }]);

  if (list.error) return <Alert>{errorMessage(t, list.error)}</Alert>;
  if (!list.data) return <p className="text-sm text-slate-500">{t('common.loading')}</p>;
  const students = list.data;
  if (!students.length) return <p className="card p-8 text-center text-sm text-slate-500">{t('task.no_students')}</p>;

  const count = Object.fromEntries(STATUSES.map((s) => [s, students.filter((x) => x.status === s).length]));
  const markAll = () => {
    const pending = students.filter((s) => s.status === 'pending');
    if (confirm(t('task.mark_all_confirm', { n: pending.length }))) {
      save.mutate(pending.map((s) => ({ student_id: s.id, status: 'submitted' })));
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold">{t('task.students_title')} · {course.class_name}</h2>
          <p className="text-xs text-slate-500">{t('task.summary', count)}</p>
        </div>
        <button className="btn-secondary" disabled={!count.pending || save.isPending} onClick={markAll}>{t('task.mark_all')}</button>
      </div>
      {save.error && <Alert>{errorMessage(t, save.error)}</Alert>}

      <ul className="card divide-y divide-slate-100">
        {students.map((s, index) => (
          <li key={s.id} className="px-3 py-2.5 sm:px-4">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="w-6 text-right text-sm tabular-nums text-slate-400">{s.absen_no ?? ''}</span>
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate text-sm font-medium">{s.name}</p>
                {(s.note || s.link || s.remedial_score != null) && open !== s.id && (
                  <p className="flex items-center gap-2 truncate text-xs text-slate-500">
                    {s.link && (
                      <a href={safeHref(s.link)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-indigo-600 hover:underline">
                        <LinkIcon className="size-3.5" />{s.link.replace(/^https?:\/\/(www\.)?/, '')}
                      </a>
                    )}
                    {s.remedial_score != null && (
                      <span className="shrink-0 rounded bg-amber-50 px-1 text-amber-800">
                        {t('grade.remedial_used')} {formatScore(s.remedial_score, lang)}
                      </span>
                    )}
                    {s.note && <span className="truncate">{s.note}</span>}
                  </p>
                )}
              </div>
              <div className="flex w-full items-center gap-1 sm:w-auto">
                <div className="grid flex-1 grid-cols-4 gap-1 sm:flex-none" role="group" aria-label={s.name}>
                  {STATUSES.map((st) => (
                    <button key={st} type="button" aria-pressed={s.status === st} title={t(st === 'missing' ? 'status.missing_long' : `status.${st}`)}
                      onClick={() => s.status !== st && save.mutate([{ student_id: s.id, status: st }])}
                      className={`rounded-md border px-2 py-1.5 text-xs font-medium sm:min-w-20 ${s.status === st ? ACTIVE[st] : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'}`}>
                      {t(`status.${st}`)}
                    </button>
                  ))}
                </div>
                <ScoreInput student={s} index={index} kktp={kktp} onSave={(score) => saveScore(s, score)} />
                <button type="button" className={`btn-ghost px-2 py-1.5 ${s.note || s.link || s.remedial_score != null ? 'text-indigo-600' : ''}`}
                  aria-label={t('task.note_link')} aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}>
                  <NoteIcon className="size-4" />
                </button>
              </div>
            </div>
            {open === s.id && (
              <NoteEditor student={s} saving={save.isPending}
                onSave={(fields) => save.mutate([{ student_id: s.id, ...fields }], { onSuccess: () => setOpen(null) })} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Score box. Saves when it loses focus; Enter saves and jumps to the next student's box,
 * so a whole class can be graded from the keyboard. Accepts "87,5" and "87.5".
 */
function ScoreInput({ student, index, kktp, onSave }) {
  const { t, lang } = useI18n();
  const [text, setText] = useState(formatScore(student.score, lang));
  const lastSent = useRef(student.score);
  useEffect(() => {
    setText(formatScore(student.score, lang));
    lastSent.current = student.score;
  }, [student.score, lang]);

  const value = parseScore(text);
  const invalid = value === undefined;
  const below = kktp != null && value != null && !invalid && value < kktp;
  const commit = () => {
    if (invalid || value === lastSent.current) return;
    lastSent.current = value;
    onSave(value);
  };

  return (
    <input data-score-index={index} inputMode="decimal" autoComplete="off" placeholder={t('grade.score')}
      aria-label={`${t('grade.score')} ${student.name}`} aria-invalid={invalid} title={invalid ? t('grade.invalid_score') : undefined}
      className={`input w-16 shrink-0 px-2 py-1.5 text-center tabular-nums ${invalid ? 'input-error' : below ? 'border-red-300 text-red-600' : ''}`}
      value={text} onChange={(e) => setText(e.target.value)} onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        commit();
        document.querySelector(`[data-score-index="${index + 1}"]`)?.focus();
      }} />
  );
}

function NoteEditor({ student, saving, onSave }) {
  const { t, lang } = useI18n();
  const [note, setNote] = useState(student.note ?? '');
  const [link, setLink] = useState(student.link ?? '');
  const [remedial, setRemedial] = useState(formatScore(student.remedial_score, lang));
  const linkOk = !link.trim() || /^https?:\/\/\S+$/i.test(link.trim());
  const remedialValue = parseScore(remedial);
  const ok = linkOk && remedialValue !== undefined;
  return (
    <form className="mt-2 grid gap-2 sm:ml-9 sm:grid-cols-[1fr_1fr_8rem_auto]"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave({ note: note.trim(), link: link.trim(), remedial_score: remedialValue });
      }}>
      <input className="input" placeholder={t('task.note')} aria-label={t('task.note')} maxLength={500} autoFocus
        value={note} onChange={(e) => setNote(e.target.value)} />
      <div>
        <input type="url" className={`input ${linkOk ? '' : 'input-error'}`} placeholder={t('task.link')} aria-label={t('task.link')}
          value={link} onChange={(e) => setLink(e.target.value)} />
        {!linkOk && <p className="mt-1 text-xs text-red-600">{t('attach.invalid_url')}</p>}
      </div>
      <div>
        <input inputMode="decimal" className={`input ${remedialValue === undefined ? 'input-error' : ''}`}
          placeholder={t('grade.remedial')} aria-label={t('grade.remedial')} value={remedial} onChange={(e) => setRemedial(e.target.value)} />
        {remedialValue === undefined && <p className="mt-1 text-xs text-red-600">{t('grade.invalid_score')}</p>}
      </div>
      <button type="submit" className="btn-primary" disabled={saving || !ok}>{t('common.save')}</button>
    </form>
  );
}
