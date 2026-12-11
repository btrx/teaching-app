import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { DueText } from '../components/TaskList.jsx';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import ClassCard from '../components/ClassCard.jsx';
import ClassFormModal from '../components/ClassFormModal.jsx';
import { PlusIcon } from '../components/icons.jsx';

function Stat({ label, value }) {
  return (
    <div className="card p-4">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value ?? '–'}</p>
    </div>
  );
}

const REMEDIAL_SHOWN = 8;

/** Phase 4: students whose final grade this semester is below the KKTP, per class and subject. */
function RemedialSection({ semester, groups }) {
  const { t } = useI18n();
  return (
    <section>
      <h2 className="text-sm font-semibold text-slate-700">{t('dashboard.remedial_title', { semester: t(`semester.${semester}`) })}</h2>
      <p className="mb-3 text-xs text-slate-500">{t('dashboard.remedial_hint')}</p>
      {!groups.length ? <p className="card p-4 text-sm text-slate-500">{t('dashboard.remedial_empty')}</p> : (
        <ul className="card divide-y divide-slate-100">
          {groups.map((g) => (
            <li key={`${g.class_id}-${g.subject_id}`}>
              <Link to={`/classes/${g.class_id}?tab=grades&subject=${g.subject_id}&semester=${semester}`}
                className="block px-4 py-3 hover:bg-slate-50">
                <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="text-sm font-medium">{g.class_name} · {g.subject_name}</span>
                  <span className="text-xs text-slate-500">{t('grade.kktp')} {g.kktp} · {t('grade.remedial_title', { n: g.students.length })}</span>
                </span>
                <span className="mt-1.5 flex flex-wrap gap-1.5">
                  {g.students.slice(0, REMEDIAL_SHOWN).map((s) => (
                    <span key={s.id} className="rounded-md bg-red-50 px-2 py-0.5 text-xs text-red-700">
                      {s.name} · <span className="font-semibold tabular-nums">{s.final}</span>
                    </span>
                  ))}
                  {g.students.length > REMEDIAL_SHOWN && (
                    <span className="px-1 py-0.5 text-xs text-slate-500">{t('dashboard.remedial_more', { n: g.students.length - REMEDIAL_SHOWN })}</span>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default function DashboardPage({ user }) {
  const { t } = useI18n();
  const [creating, setCreating] = useState(false);
  const overview = useQuery({ queryKey: ['overview'], queryFn: () => api('/overview') });
  const classes = useQuery({ queryKey: ['classes', 'active'], queryFn: () => api('/classes').then((r) => r.classes) });

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-semibold md:text-2xl">{t('dashboard.welcome', { name: user.name })}</h1>

      <div className="grid grid-cols-3 gap-3">
        <Stat label={t('dashboard.classes')} value={overview.data?.counts.classes} />
        <Stat label={t('dashboard.students')} value={overview.data?.counts.students} />
        <Stat label={t('dashboard.courses')} value={overview.data?.counts.courses} />
      </div>

      <section>
        <h2 className="mb-3 text-sm font-semibold text-slate-700">{t('dashboard.due_title')}</h2>
        {overview.data?.due.length === 0 ? <p className="card p-4 text-sm text-slate-500">{t('dashboard.due_empty')}</p> : (
          <ul className="card divide-y divide-slate-100">
            {overview.data?.due.map((d) => (
              <li key={`${d.task_id}-${d.course_id}`}>
                <Link to={`/tasks/${d.task_id}?course=${d.course_id}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 text-sm hover:bg-slate-50">
                  <span className="min-w-0 flex-1 basis-48">
                    <span className="block truncate font-medium">{d.title}</span>
                    <span className="block text-xs text-slate-500">{d.class_name} · <DueText due={d.due_at} pending={d.pending} /></span>
                  </span>
                  <span className={`text-xs tabular-nums ${d.pending ? (d.overdue ? 'font-medium text-red-600' : 'text-slate-600') : 'text-emerald-600'}`}>
                    {d.pending ? t('dashboard.pending', { n: d.pending }) : t('task.progress', { done: d.total, total: d.total })}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {overview.data && <RemedialSection semester={overview.data.semester} groups={overview.data.remedial} />}

      <section>
        <h2 className="mb-3 text-sm font-semibold text-slate-700">{t('dashboard.your_classes')}</h2>
        {classes.data?.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 p-8 text-center">
            <p className="text-sm text-slate-500">{t('dashboard.no_classes')}</p>
            <button className="btn-primary" onClick={() => setCreating(true)}><PlusIcon /> {t('dashboard.create_first')}</button>
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {classes.data?.map((c) => <ClassCard key={c.id} cls={c} />)}
          </div>
        )}
      </section>

      {creating && <ClassFormModal onClose={() => setCreating(false)} />}
    </div>
  );
}
