import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert } from './Modal.jsx';
import { AttachmentList } from './Attachments.jsx';
import MaterialFormModal from './MaterialFormModal.jsx';

/** Material cards. Inside a class page (classId set) the class chips are left out. */
export default function MaterialList({ materials, classId = null }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [editing, setEditing] = useState(null);

  const remove = useMutation({
    mutationFn: (id) => api(`/materials/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['materials'] }),
  });

  if (!materials.length) return <p className="card p-8 text-center text-sm text-slate-500">{t('materials.empty')}</p>;

  return (
    <>
      {remove.error && <Alert>{errorMessage(t, remove.error)}</Alert>}
      <ul className="space-y-3">
        {materials.map((m) => (
          <li key={m.id} className="card p-4">
            <div className="flex items-start gap-3">
              {m.meeting_no != null && (
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-indigo-50 text-sm font-semibold text-indigo-700">
                  {t('material.meeting_short', { n: m.meeting_no })}
                </span>
              )}
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold">{m.title}</h3>
                <p className="text-xs text-slate-500">{m.subject_name}</p>
              </div>
              <div className="flex shrink-0">
                <button className="btn-ghost px-2 py-1 text-sm" onClick={() => setEditing(m)}>{t('common.edit')}</button>
                <button className="btn-ghost px-2 py-1 text-sm text-red-600" disabled={remove.isPending}
                  onClick={() => confirm(t('materials.delete_confirm', { title: m.title })) && remove.mutate(m.id)}>
                  {t('common.delete')}
                </button>
              </div>
            </div>
            {m.description && <p className="mt-2 text-sm whitespace-pre-line text-slate-700">{m.description}</p>}
            {m.attachments.length > 0 && <div className="mt-3"><AttachmentList items={m.attachments} /></div>}
            {!classId && (
              <div className="mt-3 flex flex-wrap gap-1">
                {m.courses.length ? m.courses.map((c) => <span key={c.course_id} className="chip">{c.class_name}</span>)
                  : <span className="text-xs text-slate-400">{t('task.not_shared')}</span>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {editing && <MaterialFormModal initial={editing} onClose={() => setEditing(null)} />}
    </>
  );
}
