import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatScore, semesterOf } from '../lib/format.js';
import { Alert } from './Modal.jsx';
import { DownloadIcon, UploadIcon } from './icons.jsx';
import ImportGradesModal from './ImportGradesModal.jsx';
import { classStats } from '../../../shared/stats.js';

/** Rekap nilai for one class: per subject and semester, with remedial list and Excel export. */
export default function GradeBook({ cls }) {
  const { t } = useI18n();
  // ?subject=&semester= open a given grade book (links from the dashboard remedial list).
  const [params] = useSearchParams();
  const [subjectId, setSubjectId] = useState(() => {
    const wanted = Number(params.get('subject'));
    return cls.subjects.some((s) => s.subject_id === wanted) ? wanted : cls.subjects[0]?.subject_id ?? null;
  });
  const [semester, setSemester] = useState(() => (['ganjil', 'genap'].includes(params.get('semester')) ? params.get('semester') : semesterOf()));
  const [exporting, setExporting] = useState(false);
  const [importing, setImporting] = useState(false);

  const book = useQuery({
    queryKey: ['gradebook', cls.id, subjectId, semester],
    enabled: !!subjectId,
    queryFn: () => api(`/grades/book?class_id=${cls.id}&subject_id=${subjectId}&semester=${semester}`),
  });

  if (!subjectId) return <p className="card p-8 text-center text-sm text-slate-500">{t('grade.no_subject')}</p>;

  const data = book.data;
  const stats = data ? classStats(data) : null;
  const usedCategories = data ? data.categories.filter((c) => data.tasks.some((tk) => tk.category_id === c.id)) : [];
  const chip = (active) => `rounded-full border px-3 py-1 text-sm ${active
    ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`;

  const doExport = async () => {
    setExporting(true);
    try { await exportExcel(data, usedCategories, t); } finally { setExporting(false); }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {cls.subjects.length > 1 && cls.subjects.map((s) => (
          <button key={s.subject_id} type="button" className={chip(subjectId === s.subject_id)} aria-pressed={subjectId === s.subject_id}
            onClick={() => setSubjectId(s.subject_id)}>{s.name}</button>
        ))}
        <div className="flex overflow-hidden rounded-lg border border-slate-300" role="group" aria-label={t('grade.semester')}>
          {['ganjil', 'genap'].map((sem) => (
            <button key={sem} type="button" aria-pressed={semester === sem} onClick={() => setSemester(sem)}
              className={`px-3 py-1.5 text-sm ${semester === sem ? 'bg-indigo-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
              {t(`semester.${sem}`)}
            </button>
          ))}
        </div>
        <button type="button" className="btn-secondary ml-auto" disabled={!data?.tasks.length || !data?.students.length}
          onClick={() => setImporting(true)}>
          <UploadIcon /> {t('grade_import.button')}
        </button>
        <button type="button" className="btn-secondary" disabled={!data?.tasks.length || exporting} onClick={doExport}>
          <DownloadIcon /> {t('grade.export')}
        </button>
      </div>

      {data && (
        <p className="text-xs text-slate-500">
          {data.kktp != null ? `${t('grade.kktp')} ${data.kktp}` : t('grade.kktp_none')}
          {' · '}{data.categories.map((c) => `${c.name} ${c.weight}%`).join(' · ')}
          {' · '}<Link to="/settings" className="text-indigo-600 hover:underline">{t('grade.settings_link')}</Link>
          <br />{t('grade.rule')}
        </p>
      )}

      {book.error ? <Alert>{errorMessage(t, book.error)}</Alert>
        : !data ? <p className="text-sm text-slate-500">{t('common.loading')}</p>
        : !data.tasks.length ? (
          <p className="card p-8 text-center text-sm text-slate-500">{t('grade.no_tasks', { subject: data.course.subject_name })}</p>
        ) : (
          <>
            <ClassStats data={data} stats={stats} />
            <GradeTable data={data} categories={usedCategories} stats={stats} />
            <GradeCards data={data} categories={usedCategories} />
            {data.kktp != null && <RemedialList data={data} />}
          </>
        )}
      {importing && data && <ImportGradesModal data={data} onClose={() => setImporting(false)} />}
    </section>
  );
}

function Score({ cell, kktp }) {
  const { t, lang } = useI18n();
  if (cell.effective == null) return <span className="text-slate-300" title={t('grade.not_graded')}>–</span>;
  const below = kktp != null && cell.effective < kktp;
  const original = cell.score ?? (cell.status === 'missing' ? 0 : null);
  const fromRemedial = cell.remedial_score != null && cell.effective !== original;
  return (
    <span className={below ? 'font-medium text-red-600' : ''}
      title={fromRemedial ? `${formatScore(original ?? 0, lang)} → ${t('grade.remedial_used')} ${formatScore(cell.remedial_score, lang)}` : undefined}>
      {formatScore(cell.effective, lang)}
      {fromRemedial && <sup className="ml-0.5 text-[10px] font-semibold text-amber-600">R</sup>}
    </span>
  );
}

function Final({ student, lang, large = false }) {
  if (student.final == null) return <span className="text-slate-300">–</span>;
  const tone = student.passed === false ? 'bg-red-50 text-red-700' : student.passed ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700';
  return <span className={`inline-block rounded-md px-2 py-0.5 font-semibold tabular-nums ${tone} ${large ? 'text-lg' : 'text-sm'}`}>{formatScore(student.final, lang)}</span>;
}

function StatTile({ label, value, sub }) {
  return (
    <div className="card p-3">
      <p className="text-xs font-medium text-slate-500">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">{value ?? '–'}</p>
      {sub && <p className="text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

/** Headline numbers plus the spread of final grades (one series, so one hue and direct count labels). */
function ClassStats({ data, stats }) {
  const { t, lang } = useI18n();
  const max = Math.max(1, ...stats.bands.map((b) => b.count));
  const { submitted, late, missing } = stats.status_counts;
  return (
    <div className="grid gap-3 lg:grid-cols-[1fr_20rem]">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-2 xl:grid-cols-4">
        <StatTile label={t('stats.class_average')} value={stats.average == null ? null : formatScore(stats.average, lang)}
          sub={data.kktp != null ? `${t('grade.kktp')} ${data.kktp}` : null} />
        <StatTile label={t('grade.passed')} value={stats.pass_rate == null ? null : `${stats.pass_rate}%`}
          sub={stats.passed == null ? t('grade.kktp_none') : t('stats.of_graded', { n: stats.passed, total: stats.graded })} />
        <StatTile label={t('stats.on_time')} value={stats.on_time_rate == null ? null : `${stats.on_time_rate}%`}
          sub={t('stats.status_line', { submitted, late, missing })} />
        <StatTile label={t('stats.graded')} value={`${stats.graded}/${stats.total}`} sub={t('stats.graded_hint')} />
      </div>

      <figure className="card p-3">
        <figcaption className="mb-2 text-xs font-medium text-slate-500">{t('stats.spread')}</figcaption>
        <ul className="space-y-1.5">
          {stats.bands.map((b) => (
            <li key={b.key} className="grid grid-cols-[3.5rem_1fr_1.5rem] items-center gap-2 text-xs"
              title={t('stats.band_tooltip', { n: b.count, range: bandLabel(b) })}>
              <span className="text-right tabular-nums text-slate-500">{bandLabel(b)}</span>
              <span className="h-3 rounded-r bg-slate-100">
                {b.count > 0 && <span className="block h-full rounded-r bg-indigo-500" style={{ width: `${(b.count / max) * 100}%` }} />}
              </span>
              <span className="tabular-nums text-slate-700">{b.count}</span>
            </li>
          ))}
        </ul>
      </figure>
    </div>
  );
}

const bandLabel = (b) => (b.min === 0 ? '< 60' : `${b.min}–${Math.floor(b.max)}`);

/** Laptop: one row per student, tasks grouped by category, then category averages and the final grade. */
function GradeTable({ data, categories, stats }) {
  const { t, lang } = useI18n();
  const groups = categories.map((c) => ({ ...c, tasks: data.tasks.filter((tk) => tk.category_id === c.id) }));
  const th = 'border-b border-slate-200 px-2 py-1.5 font-medium';
  return (
    <div className="card hidden overflow-x-auto md:block">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-500">
          <tr>
            <th rowSpan={2} className={`${th} sticky left-0 z-10 w-10 bg-slate-50 text-right`}>{t('student.absen')}</th>
            <th rowSpan={2} className={`${th} sticky left-10 z-10 min-w-44 bg-slate-50 text-left`}>{t('student.name')}</th>
            {groups.map((g) => (
              <th key={g.id} colSpan={g.tasks.length} className={`${th} border-l text-center`}>{g.name} ({g.weight}%)</th>
            ))}
            <th colSpan={groups.length} className={`${th} border-l text-center`}>{t('grade.averages')}</th>
            <th rowSpan={2} className={`${th} border-l text-center`}>{t('grade.final')}</th>
          </tr>
          <tr>
            {groups.flatMap((g) => g.tasks.map((tk, i) => (
              <th key={tk.id} className={`${th} max-w-28 text-center font-normal ${i === 0 ? 'border-l' : ''}`}>
                <Link to={`/tasks/${tk.id}?course=${data.course.course_id}`} title={tk.title}
                  className="block truncate text-indigo-700 hover:underline">{tk.title}</Link>
              </th>
            )))}
            {groups.map((g, i) => <th key={g.id} className={`${th} text-center font-normal ${i === 0 ? 'border-l' : ''}`}>{g.name}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {data.students.map((s) => (
            <tr key={s.id} className="hover:bg-slate-50">
              <td className="sticky left-0 bg-white px-2 py-1.5 text-right tabular-nums text-slate-400">{s.absen_no ?? ''}</td>
              <td className="sticky left-10 max-w-56 truncate bg-white px-2 py-1.5 font-medium">{s.name}</td>
              {groups.flatMap((g) => g.tasks.map((tk, i) => (
                <td key={tk.id} className={`px-2 py-1.5 text-center tabular-nums ${i === 0 ? 'border-l border-slate-100' : ''}`}>
                  <Score cell={s.cells[tk.id]} kktp={data.kktp} />
                </td>
              )))}
              {groups.map((g, i) => (
                <td key={g.id} className={`px-2 py-1.5 text-center tabular-nums text-slate-600 ${i === 0 ? 'border-l border-slate-100' : ''}`}>
                  {s.averages[g.id] == null ? <span className="text-slate-300">–</span> : formatScore(s.averages[g.id], lang)}
                </td>
              ))}
              <td className="border-l border-slate-100 px-2 py-1.5 text-center"><Final student={s} lang={lang} /></td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-slate-200 bg-slate-50 text-xs text-slate-600">
          <tr>
            <td className="sticky left-0 bg-slate-50" />
            <td className="sticky left-10 bg-slate-50 px-2 py-1.5 font-medium">{t('stats.class_average')}</td>
            {groups.flatMap((g) => g.tasks.map((tk, i) => (
              <td key={tk.id} className={`px-2 py-1.5 text-center tabular-nums ${i === 0 ? 'border-l border-slate-200' : ''}`}>
                {stats.task_averages[tk.id] == null ? '–' : formatScore(stats.task_averages[tk.id], lang)}
              </td>
            )))}
            <td colSpan={groups.length} className='border-l border-slate-200' />
            <td className="border-l border-slate-200 px-2 py-1.5 text-center font-semibold tabular-nums">
              {stats.average == null ? '–' : formatScore(stats.average, lang)}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Phone: one card per student; tap to see every task score. */
function GradeCards({ data, categories }) {
  const { t, lang } = useI18n();
  return (
    <ul className="space-y-2 md:hidden">
      {data.students.map((s) => (
        <li key={s.id} className="card">
          <details>
            <summary className="flex cursor-pointer list-none items-center gap-3 p-3">
              <span className="w-6 text-right text-sm tabular-nums text-slate-400">{s.absen_no ?? ''}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{s.name}</span>
                <span className="block truncate text-xs text-slate-500">
                  {categories.map((c) => `${c.name} ${s.averages[c.id] == null ? '–' : formatScore(s.averages[c.id], lang)}`).join(' · ')}
                </span>
              </span>
              <Final student={s} lang={lang} large />
            </summary>
            <ul className="divide-y divide-slate-100 border-t border-slate-100 px-3 text-sm">
              {data.tasks.map((tk) => (
                <li key={tk.id} className="flex items-center justify-between gap-3 py-2">
                  <Link to={`/tasks/${tk.id}?course=${data.course.course_id}`} className="min-w-0 truncate text-indigo-700">{tk.title}</Link>
                  <span className="shrink-0 tabular-nums"><Score cell={s.cells[tk.id]} kktp={data.kktp} /></span>
                </li>
              ))}
              {s.final == null && <li className="py-2 text-xs text-slate-400">{t('grade.not_graded')}</li>}
            </ul>
          </details>
        </li>
      ))}
    </ul>
  );
}

/** Students with a score below the KKTP, lowest final grade first, with links to those tasks. */
function RemedialList({ data }) {
  const { t, lang } = useI18n();
  const title = new Map(data.tasks.map((tk) => [tk.id, tk.title]));
  const list = data.students.filter((s) => s.below_kktp.length)
    .sort((a, b) => (a.final ?? 101) - (b.final ?? 101));
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold text-slate-700">{t('grade.remedial_title', { n: list.length })}</h3>
      {!list.length ? <p className="card p-4 text-sm text-slate-500">{t('grade.remedial_empty')}</p> : (
        <ul className="card divide-y divide-slate-100">
          {list.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5">
              <span className="min-w-36 flex-1 text-sm font-medium">{s.name}</span>
              <span className="flex flex-wrap gap-1">
                {s.below_kktp.map((id) => (
                  <Link key={id} to={`/tasks/${id}?course=${data.course.course_id}`}
                    className="rounded-md bg-red-50 px-2 py-0.5 text-xs text-red-700 hover:bg-red-100">
                    {title.get(id)} · {formatScore(s.cells[id].effective, lang)}
                  </Link>
                ))}
              </span>
              <Final student={s} lang={lang} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Excel file for the report card: one row per student, task scores, category averages, final grade. */
async function exportExcel(data, categories, t) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const { course, kktp, semester } = data;
  const bold = (value) => ({ value, fontWeight: 'bold' });
  const header = [
    t('student.absen'), t('student.nis'), t('student.name'),
    ...data.tasks.map((tk) => tk.title),
    ...categories.map((c) => `${t('grade.average', { name: c.name })} (${c.weight}%)`),
    t('grade.final'),
    ...(kktp != null ? [t('grade.status')] : []),
  ].map(bold);
  const rows = data.students.map((s) => [
    s.absen_no, s.nis, s.name,
    ...data.tasks.map((tk) => s.cells[tk.id].effective),
    ...categories.map((c) => s.averages[c.id]),
    s.final,
    ...(kktp != null ? [s.passed == null ? null : t(s.passed ? 'grade.passed' : 'grade.not_passed')] : []),
  ]);
  const semesterLabel = `${t('grade.semester')} ${t(`semester.${semester}`)} ${course.academic_year}`;
  const name = `${t('grade.export_title')} ${course.class_name} ${course.subject_name} ${semesterLabel}`.replace(/[\\/:*?"<>|()]/g, '-');
  await writeExcelFile([
    [bold(`${t('grade.export_title')} — ${course.subject_name}`)],
    [`${course.class_name} · ${semesterLabel} · ${kktp != null ? `${t('grade.kktp')} ${kktp}` : t('grade.kktp_none')}`],
    [],
    header,
    ...rows,
  ], {
    columns: [{ width: 5 }, { width: 10 }, { width: 32 }, ...data.tasks.map(() => ({ width: 12 })),
      ...categories.map(() => ({ width: 14 })), { width: 11 }, { width: 13 }],
  }).toFile(`${name}.xlsx`);
}
