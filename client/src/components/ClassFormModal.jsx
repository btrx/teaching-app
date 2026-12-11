import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage, fieldErrors } from '../lib/api.js';
import { currentAcademicYear } from '../lib/auth.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert, Field, Modal } from './Modal.jsx';

const GRADES = ['X', 'XI', 'XII'];

/** Create (initial = null) or edit a class. */
export default function ClassFormModal({ initial = null, onClose, onSaved }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const subjects = useQuery({
    queryKey: ['subjects'],
    queryFn: () => api('/overview/subjects').then((r) => r.subjects),
    staleTime: Infinity,
  });

  const [form, setForm] = useState(() => ({
    name: initial?.name ?? '',
    grade_level: initial?.grade_level ?? 'X',
    academic_year: initial?.academic_year ?? currentAcademicYear(),
    subject_ids: initial?.subjects.map((s) => s.subject_id) ?? [],
  }));

  const save = useMutation({
    mutationFn: (body) => (initial
      ? api(`/classes/${initial.id}`, { method: 'PUT', body })
      : api('/classes', { method: 'POST', body })),
    onSuccess: ({ class: cls }) => {
      qc.setQueryData(['class', cls.id], cls);
      qc.invalidateQueries({ queryKey: ['classes'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      onSaved?.(cls);
      onClose();
    },
  });

  // Typing "XI PPLG 1" picks grade XI automatically.
  const setName = (name) => {
    const m = /^(XII|XI|X)\b/i.exec(name.trim());
    setForm((f) => ({ ...f, name, grade_level: m ? m[1].toUpperCase() : f.grade_level }));
  };
  const toggleSubject = (id) => setForm((f) => ({
    ...f, subject_ids: f.subject_ids.includes(id) ? f.subject_ids.filter((x) => x !== id) : [...f.subject_ids, id],
  }));

  const fe = fieldErrors(save.error);
  const isDuplicate = save.error?.body?.error === 'duplicate';
  const removedSubject = initial?.subjects.some((s) => !form.subject_ids.includes(s.subject_id));

  return (
    <Modal title={t(initial ? 'class.edit_title' : 'class.new_title')} onClose={onClose}
      footer={<>
        <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button type="submit" form="class-form" className="btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </button>
      </>}>
      <form id="class-form" className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(form); }}>
        {save.error && <Alert>{isDuplicate ? t('class.duplicate') : errorMessage(t, save.error)}</Alert>}

        <Field label={t('class.name')} htmlFor="class-name" error={fe.name && t(`fieldErrors.${fe.name === 'duplicate' ? 'invalid' : fe.name}`)}>
          <input id="class-name" className={`input ${fe.name ? 'input-error' : ''}`} value={form.name} required maxLength={50}
            placeholder={t('class.name_placeholder')} autoFocus onChange={(e) => setName(e.target.value)} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t('class.grade')} htmlFor="class-grade">
            <select id="class-grade" className="input" value={form.grade_level}
              onChange={(e) => setForm({ ...form, grade_level: e.target.value })}>
              {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </Field>
          <Field label={t('class.year')} htmlFor="class-year" hint={t('class.year_hint')}
            error={fe.academic_year && t('class.year_hint')}>
            <input id="class-year" className={`input ${fe.academic_year ? 'input-error' : ''}`} value={form.academic_year}
              required pattern="\d{4}/\d{4}" inputMode="numeric"
              onChange={(e) => setForm({ ...form, academic_year: e.target.value })} />
          </Field>
        </div>

        <fieldset>
          <legend className="label">{t('class.subjects')}</legend>
          <div className="space-y-2">
            {subjects.data?.map((s) => (
              <label key={s.id} className="flex cursor-pointer items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 text-sm hover:bg-slate-50">
                <input type="checkbox" className="size-4 accent-indigo-600"
                  checked={form.subject_ids.includes(s.id)} onChange={() => toggleSubject(s.id)} />
                <span>{s.name} <span className="text-slate-400">({s.code})</span></span>
              </label>
            ))}
          </div>
          {removedSubject && <p className="mt-2 text-xs text-amber-700">{t('class.subject_remove_note')}</p>}
        </fieldset>
      </form>
    </Modal>
  );
}
