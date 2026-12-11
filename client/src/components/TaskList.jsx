import { Link } from 'react-router-dom';
import { useI18n } from '../lib/i18n.jsx';
import { formatDue, isOverdue } from '../lib/format.js';

/** How many students have a status recorded, as a bar. */
export function Progress({ done, total }) {
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
      <div className={`h-full rounded-full ${pct === 100 ? 'bg-emerald-500' : 'bg-indigo-500'}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export function DueText({ due, pending }) {
  const { t, lang } = useI18n();
  if (!due) return <span className="text-slate-400">{t('task.no_due')}</span>;
  const late = isOverdue(due);
  return (
    <span className={late && pending > 0 ? 'font-medium text-red-600' : 'text-slate-600'}>
      {formatDue(due, lang)}{late && pending > 0 ? ` · ${t('task.overdue')}` : ''}
    </span>
  );
}

/** Task cards with one row per class. Inside a class page only that class's row is shown. */
export default function TaskList({ tasks, classId = null }) {
  const { t } = useI18n();
  if (!tasks.length) return <p className="card p-8 text-center text-sm text-slate-500">{t('tasks.empty')}</p>;

  return (
    <ul className="space-y-3">
      {tasks.map((task) => {
        const courses = classId ? task.courses.filter((c) => c.class_id === classId) : task.courses;
        return (
          <li key={task.id} className="card overflow-hidden">
            <Link to={`/tasks/${task.id}`} className="block px-4 pt-4 pb-3 hover:bg-slate-50">
              <h3 className="font-semibold">{task.title}</h3>
              <p className="text-xs text-slate-500">
                {[task.subject_name, task.category_name, t(`task.kind.${task.kind}`), t(`semester.${task.semester}`),
                  task.meeting_no != null && t('material.meeting_short', { n: task.meeting_no })]
                  .filter(Boolean).join(' · ')}
              </p>
            </Link>
            {courses.length === 0 ? <p className="px-4 pb-4 text-xs text-slate-400">{t('task.not_shared')}</p> : (
              <ul className="divide-y divide-slate-100 border-t border-slate-100">
                {courses.map((c) => (
                  <li key={c.course_id}>
                    <Link to={`/tasks/${task.id}?course=${c.course_id}`}
                      className="grid grid-cols-[minmax(5rem,auto)_1fr] items-center gap-x-4 gap-y-1 px-4 py-2.5 text-sm hover:bg-slate-50 sm:grid-cols-[8rem_1fr_10rem]">
                      <span className="font-medium">{c.class_name}</span>
                      <span className="text-xs"><DueText due={c.due_at} pending={c.pending} /></span>
                      <span className="col-span-2 flex items-center gap-2 sm:col-span-1">
                        <Progress done={c.total - c.pending} total={c.total} />
                        <span className="shrink-0 text-xs tabular-nums text-slate-500">
                          {t('task.progress', { done: c.total - c.pending, total: c.total })}
                        </span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </li>
        );
      })}
    </ul>
  );
}
