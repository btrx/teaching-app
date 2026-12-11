import GradeBook from '../components/GradeBook.jsx';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import ClassFormModal from '../components/ClassFormModal.jsx';
import StudentFormModal from '../components/StudentFormModal.jsx';
import ImportStudentsModal from '../components/ImportStudentsModal.jsx';
import AccessCodesModal from '../components/AccessCodesModal.jsx';
import { Alert } from '../components/Modal.jsx';
import { BackIcon, PlusIcon, UploadIcon } from '../components/icons.jsx';
import MaterialList from '../components/MaterialList.jsx';
import MaterialFormModal from '../components/MaterialFormModal.jsx';
import TaskList from '../components/TaskList.jsx';
import TaskFormModal from '../components/TaskFormModal.jsx';

const CONTENT = {
  material: { plural: 'materials', List: MaterialList, Form: MaterialFormModal },
  task: { plural: 'tasks', List: TaskList, Form: TaskFormModal },
};

/** Materials or tasks shared with this class. New ones start shared with this class. */
function ClassContent({ kind, cls }) {
  const { t } = useI18n();
  const { plural, List, Form } = CONTENT[kind];
  const [creating, setCreating] = useState(false);
  const items = useQuery({
    queryKey: [plural, { subjectId: null, classId: cls.id }],
    queryFn: () => api(`/${plural}?class_id=${cls.id}`).then((r) => r[plural]),
  });
  const defaults = { subject_id: cls.subjects[0]?.subject_id, course_ids: cls.subjects.map((s) => s.course_id) };

  return (
    <section className="space-y-3">
      <div className="flex justify-end">
        <button className="btn-primary" onClick={() => setCreating(true)}><PlusIcon /> {t(`${plural}.new`)}</button>
      </div>
      {items.error ? <Alert>{errorMessage(t, items.error)}</Alert>
        : !items.data ? <p className="text-sm text-slate-500">{t('common.loading')}</p>
        : <List {...{ [plural]: items.data }} classId={cls.id} />}
      {creating && <Form defaults={defaults} onClose={() => setCreating(false)} />}
    </section>
  );
}

export default function ClassDetailPage() {
  const { t } = useI18n();
  const id = Number(useParams().id);
  const navigate = useNavigate();
  const qc = useQueryClient();

  const cls = useQuery({ queryKey: ['class', id], queryFn: () => api(`/classes/${id}`).then((r) => r.class) });
  const students = useQuery({ queryKey: ['students', id], queryFn: () => api(`/classes/${id}/students`).then((r) => r.students) });

  const [editing, setEditing] = useState(false);
  const [studentForm, setStudentForm] = useState(null); // null | { student }
  const [importing, setImporting] = useState(false);
  const [codesOpen, setCodesOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [params, setParams] = useSearchParams();
  const tab = ['materials', 'tasks', 'grades'].includes(params.get('tab')) ? params.get('tab') : 'students';

  const refreshLists = () => {
    qc.invalidateQueries({ queryKey: ['classes'] });
    qc.invalidateQueries({ queryKey: ['overview'] });
  };

  const archive = useMutation({
    mutationFn: (archived) => api(`/classes/${id}/archive`, { method: 'PATCH', body: { archived } }),
    onSuccess: ({ class: c }) => { qc.setQueryData(['class', id], c); refreshLists(); },
  });
  const remove = useMutation({
    mutationFn: () => api(`/classes/${id}`, { method: 'DELETE' }),
    onSuccess: () => { refreshLists(); navigate('/classes'); },
  });
  const removeStudent = useMutation({
    mutationFn: (studentId) => api(`/classes/${id}/students/${studentId}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['students', id] });
      qc.invalidateQueries({ queryKey: ['class', id] });
      refreshLists();
    },
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = students.data ?? [];
    if (!q) return list;
    return list.filter((s) => [s.name, s.nis, s.nisn].some((v) => v?.toLowerCase().includes(q)));
  }, [students.data, search]);

  if (cls.error) return <Alert>{errorMessage(t, cls.error)}</Alert>;
  if (!cls.data) return <p className="text-sm text-slate-500">{t('common.loading')}</p>;
  const c = cls.data;

  const list = students.data ?? [];
  const counts = { l: list.filter((s) => s.gender === 'L').length, p: list.filter((s) => s.gender === 'P').length };
  const nextAbsen = list.reduce((m, s) => Math.max(m, s.absen_no ?? 0), 0) + 1;
  const actionError = archive.error || remove.error || removeStudent.error;
  const gender = (g) => (g ? t(`gender.short.${g}`) : t('gender.none'));

  return (
    <div className="space-y-6">
      <Link to="/classes" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <BackIcon className="size-4" /> {t('classes.title')}
      </Link>

      {/* Class header */}
      <div className="card p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold md:text-2xl">{c.name}</h1>
              {c.archived && <span className="rounded-md bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">{t('class.archived_badge')}</span>}
            </div>
            <p className="text-sm text-slate-500">{t('class.grade')} {c.grade_level} · {t('class.year')} {c.academic_year}</p>
            <div className="mt-2 flex flex-wrap gap-1">
              {c.subjects.length ? c.subjects.map((s) => <span key={s.subject_id} className="chip">{s.name}</span>)
                : <span className="text-xs text-slate-400">{t('classes.no_subject')}</span>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-secondary" onClick={() => setEditing(true)}>{t('common.edit')}</button>
            <button className="btn-secondary" disabled={archive.isPending}
              onClick={() => (c.archived || confirm(t('class.archive_confirm', { name: c.name }))) && archive.mutate(!c.archived)}>
              {t(c.archived ? 'class.unarchive' : 'class.archive')}
            </button>
            <button className="btn-danger" disabled={c.student_count > 0 || remove.isPending}
              title={c.student_count > 0 ? t('class.delete_hint') : undefined}
              onClick={() => confirm(t('class.delete_confirm', { name: c.name })) && remove.mutate()}>
              {t('common.delete')}
            </button>
          </div>
        </div>
      </div>

      {actionError && <Alert>{errorMessage(t, actionError)}</Alert>}

      {/* Tabs */}
      <div className="flex gap-1 border-b border-slate-200" role="tablist">
        {['students', 'materials', 'tasks', 'grades'].map((key) => (
          <button key={key} role="tab" aria-selected={tab === key}
            onClick={() => setParams(key === 'students' ? {} : { tab: key }, { replace: true })}
            className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${tab === key
              ? 'border-indigo-600 text-indigo-700' : 'border-transparent text-slate-500 hover:text-slate-800'}`}>
            {t(`class.tab.${key}`)}
          </button>
        ))}
      </div>

      {tab === 'materials' && <ClassContent kind="material" cls={c} />}
      {tab === 'tasks' && <ClassContent kind="task" cls={c} />}
      {tab === 'grades' && <GradeBook cls={c} />}

      {/* Students */}
      {tab === 'students' && <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{t('students.title')}</h2>
            <p className="text-xs text-slate-500">{t('students.summary', { total: list.length, ...counts })}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {list.length > 0 && <button className="btn-secondary" onClick={() => setCodesOpen(true)}>{t('access.button')}</button>}
            <button className="btn-secondary" onClick={() => setImporting(true)}><UploadIcon /> {t('students.import')}</button>
            <button className="btn-primary" onClick={() => setStudentForm({ student: null })}><PlusIcon /> {t('students.add')}</button>
          </div>
        </div>

        {list.length > 0 && (
          <input type="search" className="input max-w-sm" placeholder={t('students.search_placeholder')}
            aria-label={t('common.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
        )}

        {students.isLoading ? <p className="text-sm text-slate-500">{t('common.loading')}</p>
          : list.length === 0 ? <p className="card p-8 text-center text-sm text-slate-500">{t('students.empty')}</p>
          : filtered.length === 0 ? <p className="text-sm text-slate-500">{t('students.no_match')}</p>
          : <>
            {/* Table: tablet / laptop */}
            <div className="card hidden overflow-hidden md:block">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="w-14 px-4 py-2.5">{t('student.absen')}</th>
                    <th className="px-4 py-2.5">{t('student.name')}</th>
                    <th className="px-4 py-2.5">{t('student.nis')}</th>
                    <th className="px-4 py-2.5">{t('student.nisn')}</th>
                    <th className="w-14 px-4 py-2.5">{t('student.gender')}</th>
                    <th className="px-4 py-2.5 text-right">{t('common.actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="px-4 py-2 tabular-nums text-slate-500">{s.absen_no ?? ''}</td>
                      <td className="px-4 py-2 font-medium">{s.name}</td>
                      <td className="px-4 py-2 tabular-nums">{s.nis ?? ''}</td>
                      <td className="px-4 py-2 tabular-nums">{s.nisn ?? ''}</td>
                      <td className="px-4 py-2">{gender(s.gender)}</td>
                      <td className="px-4 py-2 text-right whitespace-nowrap">
                        <button className="btn-ghost px-2 py-1" onClick={() => setStudentForm({ student: s })}>{t('common.edit')}</button>
                        <button className="btn-ghost px-2 py-1 text-red-600"
                          onClick={() => confirm(t('students.remove_confirm', { name: s.name })) && removeStudent.mutate(s.id)}>
                          {t('common.remove')}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cards: phone */}
            <ul className="space-y-2 md:hidden">
              {filtered.map((s) => (
                <li key={s.id} className="card flex items-center gap-3 p-3">
                  <span className="w-7 text-center text-sm tabular-nums text-slate-400">{s.absen_no ?? ''}</span>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setStudentForm({ student: s })}>
                    <p className="truncate font-medium">{s.name}</p>
                    <p className="text-xs text-slate-500">
                      {[s.nis && `NIS ${s.nis}`, s.nisn && `NISN ${s.nisn}`, s.gender && gender(s.gender)].filter(Boolean).join(' · ')}
                    </p>
                  </button>
                  <button className="btn-ghost px-2 py-1 text-xs text-red-600"
                    onClick={() => confirm(t('students.remove_confirm', { name: s.name })) && removeStudent.mutate(s.id)}>
                    {t('common.remove')}
                  </button>
                </li>
              ))}
            </ul>
          </>}
      </section>}

      {editing && <ClassFormModal initial={c} onClose={() => setEditing(false)} />}
      {studentForm && <StudentFormModal classId={id} student={studentForm.student} nextAbsen={nextAbsen}
        onClose={() => setStudentForm(null)} />}
      {importing && <ImportStudentsModal classId={id} onClose={() => setImporting(false)} />}
      {codesOpen && <AccessCodesModal cls={c} students={list} onClose={() => setCodesOpen(false)} />}
    </div>
  );
}
