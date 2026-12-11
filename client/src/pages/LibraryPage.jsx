import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert } from '../components/Modal.jsx';
import { PlusIcon } from '../components/icons.jsx';
import { ContentFilters } from '../components/ContentForm.jsx';
import MaterialList from '../components/MaterialList.jsx';
import MaterialFormModal from '../components/MaterialFormModal.jsx';
import TaskList from '../components/TaskList.jsx';
import TaskFormModal from '../components/TaskFormModal.jsx';

const KINDS = {
  material: { plural: 'materials', List: MaterialList, Form: MaterialFormModal },
  task: { plural: 'tasks', List: TaskList, Form: TaskFormModal },
};

/** All materials or all tasks across classes. Filters live in the URL (?subject=&class=). */
export default function LibraryPage({ kind }) {
  const { t } = useI18n();
  const { plural, List, Form } = KINDS[kind];
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);

  const subjectId = Number(params.get('subject')) || null;
  const classId = Number(params.get('class')) || null;
  const setFilters = ({ subjectId: s, classId: c }) => {
    const next = new URLSearchParams();
    if (s) next.set('subject', s);
    if (c) next.set('class', c);
    setParams(next, { replace: true });
  };

  const query = new URLSearchParams();
  if (subjectId) query.set('subject_id', subjectId);
  if (classId) query.set('class_id', classId);
  const items = useQuery({
    queryKey: [plural, { subjectId, classId }],
    queryFn: () => api(`/${plural}?${query}`).then((r) => r[plural]),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">{t(`${plural}.title`)}</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}><PlusIcon /> {t(`${plural}.new`)}</button>
      </div>
      <ContentFilters subjectId={subjectId} classId={classId} onChange={setFilters} />
      {items.error ? <Alert>{errorMessage(t, items.error)}</Alert>
        : !items.data ? <p className="text-sm text-slate-500">{t('common.loading')}</p>
        : <List {...{ [plural]: items.data }} />}
      {creating && <Form defaults={{ subject_id: subjectId }} onClose={() => setCreating(false)} />}
    </div>
  );
}
