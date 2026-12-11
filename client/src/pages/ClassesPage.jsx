import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import ClassCard from '../components/ClassCard.jsx';
import ClassFormModal from '../components/ClassFormModal.jsx';
import { Alert } from '../components/Modal.jsx';
import { PlusIcon } from '../components/icons.jsx';

export default function ClassesPage() {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [tab, setTab] = useState('active');
  const [creating, setCreating] = useState(false);
  const classes = useQuery({
    queryKey: ['classes', tab],
    queryFn: () => api(tab === 'archived' ? '/classes?archived=1' : '/classes').then((r) => r.classes),
  });

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-xl font-semibold md:text-2xl">{t('classes.title')}</h1>
        <button className="btn-primary" onClick={() => setCreating(true)}><PlusIcon /> {t('classes.new')}</button>
      </div>

      <div className="inline-flex rounded-lg bg-slate-200/70 p-1 text-sm" role="tablist">
        {['active', 'archived'].map((k) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
            className={`rounded-md px-3 py-1.5 font-medium ${tab === k ? 'bg-white shadow-xs' : 'text-slate-600'}`}>
            {t(`classes.${k}`)}
          </button>
        ))}
      </div>

      {classes.error && <Alert>{errorMessage(t, classes.error)}</Alert>}
      {classes.isLoading && <p className="text-sm text-slate-500">{t('common.loading')}</p>}
      {classes.data?.length === 0 && (
        <p className="card p-8 text-center text-sm text-slate-500">
          {t(tab === 'active' ? 'classes.empty' : 'classes.empty_archived')}
        </p>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {classes.data?.map((c) => <ClassCard key={c.id} cls={c} />)}
      </div>

      {creating && <ClassFormModal onClose={() => setCreating(false)} onSaved={(cls) => navigate(`/classes/${cls.id}`)} />}
    </div>
  );
}
