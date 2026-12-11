import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, fieldErrors } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert, Field, Modal } from './Modal.jsx';

/** Add (student = null) or edit one student in a class. */
export default function StudentFormModal({ classId, student = null, nextAbsen, onClose }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [form, setForm] = useState(() => ({
    absen_no: student?.absen_no ?? nextAbsen ?? '',
    name: student?.name ?? '',
    nis: student?.nis ?? '',
    nisn: student?.nisn ?? '',
    gender: student?.gender ?? '',
  }));

  const save = useMutation({
    mutationFn: (body) => (student
      ? api(`/classes/${classId}/students/${student.id}`, { method: 'PUT', body })
      : api(`/classes/${classId}/students`, { method: 'POST', body })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['students', classId] });
      qc.invalidateQueries({ queryKey: ['class', classId] });
      qc.invalidateQueries({ queryKey: ['classes'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      onClose();
    },
  });

  const fe = fieldErrors(save.error);
  const err = (f) => fe[f] && t(`fieldErrors.${fe[f]}`);
  const set = (f) => (e) => setForm({ ...form, [f]: e.target.value });

  return (
    <Modal title={t(student ? 'student.edit_title' : 'student.add_title')} onClose={onClose}
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button type="submit" form="student-form" className="btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </button>
      </>}>
      <form id="student-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
        {save.error && <Alert>{errorMessage(t, save.error)}</Alert>}
        <div className="grid grid-cols-[6rem_1fr] gap-3">
          <Field label={t('student.absen_long')} htmlFor="st-absen" error={err('absen_no')}>
            <input id="st-absen" className={`input ${fe.absen_no ? 'input-error' : ''}`} type="number" min="1" max="999"
              value={form.absen_no} onChange={set('absen_no')} />
          </Field>
          <Field label={t('student.name')} htmlFor="st-name" error={err('name')}>
            <input id="st-name" className={`input ${fe.name ? 'input-error' : ''}`} required maxLength={100} autoFocus
              value={form.name} onChange={set('name')} />
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={`${t('student.nis')} (${t('common.optional')})`} htmlFor="st-nis" error={err('nis')}>
            <input id="st-nis" className={`input ${fe.nis ? 'input-error' : ''}`} inputMode="numeric" maxLength={30}
              value={form.nis} onChange={set('nis')} />
          </Field>
          <Field label={`${t('student.nisn')} (${t('common.optional')})`} htmlFor="st-nisn" error={err('nisn')}>
            <input id="st-nisn" className={`input ${fe.nisn ? 'input-error' : ''}`} inputMode="numeric" maxLength={10}
              value={form.nisn} onChange={set('nisn')} />
          </Field>
        </div>
        <fieldset>
          <legend className="label">{t('student.gender_long')}</legend>
          <div className="flex gap-2">
            {['L', 'P'].map((g) => (
              <label key={g} className={`flex flex-1 cursor-pointer items-center justify-center rounded-lg border px-3 py-2 text-sm ${
                form.gender === g ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-300'}`}>
                <input type="radio" name="gender" value={g} className="sr-only" checked={form.gender === g} onChange={set('gender')} />
                {t(`gender.${g}`)}
              </label>
            ))}
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
