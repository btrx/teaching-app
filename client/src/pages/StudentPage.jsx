import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatDue, formatScore, safeHref, semesterOf } from '../lib/format.js';
import { Alert, Field } from '../components/Modal.jsx';
import { AttachmentList } from '../components/Attachments.jsx';
import { BookIcon, GlobeIcon, LinkIcon, LogoutIcon, TaskIcon } from '../components/icons.jsx';

const FILES = '/api/student/attachments';

// Read-only student view: sign in with the access code from the teacher, see only your own data.

const STATUS_STYLE = {
  submitted: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  late: 'bg-amber-50 text-amber-800 ring-amber-200',
  missing: 'bg-red-50 text-red-700 ring-red-200',
  pending: 'bg-slate-50 text-slate-600 ring-slate-200',
};

function useStudent() {
  return useQuery({
    queryKey: ['student-me'],
    queryFn: async () => {
      try {
        return (await api('/student/me')).student;
      } catch (err) {
        if (err.status === 401) return null;
        throw err;
      }
    },
    retry: false,
  });
}

function LangSwitch() {
  const { t, lang, setLang } = useI18n();
  return (
    <button className="btn-ghost text-xs" onClick={() => setLang(lang === 'id' ? 'en' : 'id')}>
      <GlobeIcon className="size-4" /> {t('nav.switch_lang')}
    </button>
  );
}

/** "k7mp4q" → "K7MP-4Q" while typing. */
const typedCode = (text) => {
  const raw = text.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return raw.length > 4 ? `${raw.slice(0, 4)}-${raw.slice(4)}` : raw;
};

function CodeForm() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [code, setCode] = useState('');
  const login = useMutation({
    mutationFn: () => api('/student/login', { method: 'POST', body: { code } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['student-me'] }),
  });

  return (
    <div className="grid min-h-dvh place-items-center bg-gradient-to-b from-indigo-50 to-slate-50 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <img src="/favicon.svg" alt="" className="mx-auto mb-3 size-12" />
          <h1 className="text-2xl font-semibold tracking-tight">{t('portal.title')}</h1>
          <p className="mt-1 text-sm text-slate-500">{t('portal.intro')}</p>
        </div>
        <form className="card space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); login.mutate(); }}>
          {login.error && <Alert>{errorMessage(t, login.error)}</Alert>}
          <Field label={t('portal.code_label')} htmlFor="code" hint={t('portal.code_hint')}>
            <input id="code" className="input text-center font-mono text-xl tracking-[0.2em] uppercase" required autoFocus
              autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXX-XXXX"
              value={code} onChange={(e) => { login.reset(); setCode(typedCode(e.target.value)); }} />
          </Field>
          <button type="submit" className="btn-primary w-full" disabled={login.isPending || code.length < 9}>
            {login.isPending ? t('common.loading') : t('portal.submit')}
          </button>
        </form>
        <div className="mt-4 flex items-center justify-center gap-2">
          <LangSwitch />
          <a href="/guru" className="btn-ghost text-xs">{t('portal.teacher_link')}</a>
        </div>
      </div>
    </div>
  );
}

function TaskRow({ task, kktp }) {
  const { t, lang } = useI18n();
  const due = formatDue(task.due_at, lang);
  return (
    <li className="py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-medium">{task.title}</p>
          <p className="text-xs text-slate-500">
            {[task.category, t(`task.kind.${task.kind}`), due ? `${t('task.due')} ${due}` : t('portal.no_due')].filter(Boolean).join(' · ')}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${STATUS_STYLE[task.status]}`}>
            {t(task.status === 'missing' ? 'status.missing_long' : `status.${task.status}`)}
          </span>
          <span className={`text-lg font-semibold tabular-nums ${task.below_kktp ? 'text-red-600' : ''}`}>
            {task.effective != null ? formatScore(task.effective, lang) : <span className="text-sm font-normal text-slate-400">{t('grade.not_graded')}</span>}
          </span>
        </div>
      </div>
      {(task.remedial_score != null || task.below_kktp) && (
        <p className="mt-1 text-xs text-slate-600">
          {task.remedial_score != null && <>{t('grade.score')} {formatScore(task.score ?? 0, lang)} · {t('portal.remedial', { score: formatScore(task.remedial_score, lang) })} · {t('portal.counted', { score: formatScore(task.effective, lang) })}</>}
          {task.remedial_score == null && task.below_kktp && <span className="text-red-600">{t('portal.below_kktp', { kktp })}</span>}
        </p>
      )}
      {(task.instructions || task.attachments.length > 0) && (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs text-indigo-600">{t('task.instructions')}</summary>
          {task.instructions && <p className="mt-1 whitespace-pre-line text-slate-700">{task.instructions}</p>}
          {task.attachments.length > 0 && <div className="mt-2"><AttachmentList items={task.attachments} fileBase={FILES} /></div>}
        </details>
      )}
      {safeHref(task.link) && (
        <a className="mt-1 inline-flex items-center gap-1 text-xs text-indigo-600 hover:underline" href={safeHref(task.link)}
          target="_blank" rel="noreferrer"><LinkIcon className="size-3.5" />{t('portal.your_link')}</a>
      )}
    </li>
  );
}

function CourseCard({ course }) {
  const { t, lang } = useI18n();
  return (
    <section className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-semibold">{course.subject_name}</h2>
          <p className="text-xs text-slate-500">
            {course.class_name} · {course.kktp != null ? `${t('grade.kktp')} ${course.kktp}` : t('grade.kktp_none')}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-slate-500">{t('grade.final')}</p>
          <p className={`text-3xl font-semibold tabular-nums ${course.passed === false ? 'text-red-600' : ''}`}>
            {course.final ?? '–'}
          </p>
          {course.passed != null && (
            <span className={`text-xs font-medium ${course.passed ? 'text-emerald-700' : 'text-red-600'}`}>
              {t(course.passed ? 'grade.passed' : 'grade.not_passed')}
            </span>
          )}
        </div>
      </div>
      {course.final != null && <p className="mt-1 text-xs text-slate-500">{t('portal.final_hint')}</p>}

      <div className="mt-3 flex flex-wrap gap-2">
        {course.categories.map((c) => (
          <span key={c.id} className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-700">
            {c.name} ({c.weight}%): <b className="tabular-nums">{c.average != null ? formatScore(c.average, lang) : '–'}</b>
          </span>
        ))}
      </div>

      {course.tasks.length === 0
        ? <p className="mt-3 text-sm text-slate-500">{t('portal.no_tasks')}</p>
        : <ul className="mt-2 divide-y divide-slate-100">{course.tasks.map((task) => <TaskRow key={task.id} task={task} kktp={course.kktp} />)}</ul>}
    </section>
  );
}

function MaterialsTab() {
  const { t } = useI18n();
  const materials = useQuery({ queryKey: ['student-materials'], queryFn: () => api('/student/materials'), retry: false });
  if (materials.isLoading) return <p className="text-sm text-slate-500">{t('common.loading')}</p>;
  if (materials.error) return <Alert>{errorMessage(t, materials.error)}</Alert>;
  const courses = materials.data.courses;
  if (!courses.length) return <p className="card p-6 text-center text-sm text-slate-500">{t('portal.no_courses')}</p>;
  return courses.map((c) => (
    <section key={`${c.class_id}-${c.subject_id}`} className="card p-4">
      <h2 className="font-semibold">{c.subject_name}</h2>
      <p className="text-xs text-slate-500">{c.class_name}</p>
      {c.materials.length === 0
        ? <p className="mt-3 text-sm text-slate-500">{t('portal.no_materials')}</p>
        : (
          <ul className="mt-2 divide-y divide-slate-100">
            {c.materials.map((m) => (
              <li key={m.id} className="py-3">
                <p className="font-medium">
                  {m.meeting_no != null && <span className="mr-1.5 text-xs font-normal text-slate-500">{t('portal.meeting', { n: m.meeting_no })}</span>}
                  {m.title}
                </p>
                {m.description && <p className="mt-1 whitespace-pre-line text-sm text-slate-700">{m.description}</p>}
                {m.attachments.length > 0 && <div className="mt-2"><AttachmentList items={m.attachments} fileBase={FILES} /></div>}
              </li>
            ))}
          </ul>
        )}
    </section>
  ));
}

function Report({ student }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [tab, setTab] = useState('grades');
  const [semester, setSemester] = useState(semesterOf());
  const report = useQuery({
    queryKey: ['student-report', semester],
    queryFn: () => api(`/student/report?semester=${semester}`),
    retry: false,
  });
  const logout = useMutation({
    mutationFn: () => api('/student/logout', { method: 'POST' }),
    onSuccess: () => { qc.removeQueries({ queryKey: ['student-report'] }); qc.removeQueries({ queryKey: ['student-materials'] }); qc.setQueryData(['student-me'], null); },
  });
  // A code replaced or removed by the teacher ends this session: back to the code form.
  const expired = report.error?.status === 401;
  useEffect(() => {
    if (expired) { qc.removeQueries({ queryKey: ['student-report'] }); qc.removeQueries({ queryKey: ['student-materials'] }); qc.setQueryData(['student-me'], null); }
  }, [expired, qc]);

  return (
    <div className="mx-auto min-h-dvh max-w-2xl space-y-4 px-4 py-5">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold">{t('portal.hello', { name: student.name })}</h1>
          <p className="text-sm text-slate-500">{student.classes.map((c) => c.name).join(', ')}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <LangSwitch />
          <button className="btn-ghost text-xs" onClick={() => logout.mutate()}><LogoutIcon className="size-4" /> {t('portal.logout')}</button>
        </div>
      </header>

      <Alert tone="info">{t('portal.read_only')}</Alert>

      <div className="flex gap-1 border-b border-slate-200" role="tablist">
        {[['grades', TaskIcon], ['materials', BookIcon]].map(([key, Icon]) => (
          <button key={key} role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm font-medium ${tab === key
              ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            <Icon className="size-4" /> {t(`portal.tab.${key}`)}
          </button>
        ))}
      </div>

      {tab === 'materials' ? <MaterialsTab /> : <>
      <div className="flex gap-1" role="group" aria-label={t('grade.semester')}>
        {['ganjil', 'genap'].map((s) => (
          <button key={s} aria-pressed={semester === s} onClick={() => setSemester(s)}
            className={`btn flex-1 border text-sm ${semester === s ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-white'}`}>
            {t('grade.semester')} {t(`semester.${s}`)}
          </button>
        ))}
      </div>

      {report.isLoading ? <p className="text-sm text-slate-500">{t('common.loading')}</p>
        : report.error ? <Alert>{errorMessage(t, report.error)}</Alert>
        : report.data.courses.length === 0 ? <p className="card p-6 text-center text-sm text-slate-500">{t('portal.no_courses')}</p>
        : report.data.courses.map((c) => <CourseCard key={`${c.class_id}-${c.subject_id}`} course={c} />)}
      </>}
    </div>
  );
}

export default function StudentPage() {
  const { t } = useI18n();
  const me = useStudent();
  if (me.isLoading) return <div className="grid min-h-dvh place-items-center text-sm text-slate-500">{t('common.loading')}</div>;
  return me.data ? <Report student={me.data} /> : <CodeForm />;
}
