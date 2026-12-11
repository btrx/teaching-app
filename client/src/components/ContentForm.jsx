// Pieces shared by the material and task forms.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { saveWithFiles } from './Attachments.jsx';

export function useSubjects() {
  return useQuery({ queryKey: ['subjects'], queryFn: () => api('/overview/subjects').then((r) => r.subjects), staleTime: Infinity });
}

export function useActiveClasses() {
  return useQuery({ queryKey: ['classes', 'active'], queryFn: () => api('/classes').then((r) => r.classes) });
}

/**
 * Classes an item of this subject can be shared with: active classes that have
 * the subject, plus (archived) classes the saved item already has.
 */
export function shareOptions(classes, subjectId, initial) {
  const options = (classes ?? []).flatMap((c) => c.subjects
    .filter((s) => s.subject_id === subjectId)
    .map((s) => ({ course_id: s.course_id, class_name: c.name, archived: false })));
  if (initial?.subject_id === subjectId) {
    for (const c of initial.courses) {
      if (!options.some((o) => o.course_id === c.course_id)) options.push({ course_id: c.course_id, class_name: c.class_name, archived: c.archived });
    }
  }
  return options;
}

export function SubjectSelect({ id, value, onChange }) {
  const { t } = useI18n();
  const subjects = useSubjects();
  return (
    <div>
      <label htmlFor={id} className="label">{t('subject.label')}</label>
      <select id={id} className="input" value={value ?? ''} onChange={(e) => onChange(Number(e.target.value))}>
        {subjects.data?.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
    </div>
  );
}

/** Subject chips and a class picker for the Materials and Tasks pages. */
export function ContentFilters({ subjectId, classId, onChange }) {
  const { t } = useI18n();
  const subjects = useSubjects();
  const classes = useActiveClasses();
  const chip = (active) => `rounded-full border px-3 py-1 text-sm ${active
    ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" className={chip(!subjectId)} aria-pressed={!subjectId} onClick={() => onChange({ subjectId: null, classId })}>
        {t('common.all')}
      </button>
      {subjects.data?.map((s) => (
        <button key={s.id} type="button" className={chip(subjectId === s.id)} aria-pressed={subjectId === s.id}
          onClick={() => onChange({ subjectId: s.id, classId })}>
          {s.name}
        </button>
      ))}
      <select className="input w-auto py-1.5 sm:ml-auto" aria-label={t('classes.title')} value={classId ?? ''}
        onChange={(e) => onChange({ subjectId, classId: e.target.value ? Number(e.target.value) : null })}>
        <option value="">{t('filter.all_classes')}</option>
        {classes.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>
    </div>
  );
}

/**
 * Save flow for a material/task form. After the first save the item's id is kept,
 * so retrying failed uploads updates it instead of creating a second copy.
 */
export function useContentSave(kind, initial) {
  const qc = useQueryClient();
  const [savedId, setSavedId] = useState(initial?.id ?? null);
  const [uploading, setUploading] = useState(null);
  const mutation = useMutation({
    mutationFn: ({ body, files }) => saveWithFiles({ kind, id: savedId, body, files, onProgress: setUploading }),
    onSuccess: ({ item }) => {
      setSavedId(item.id);
      qc.setQueryData([kind, item.id], item);
      qc.invalidateQueries({ queryKey: [`${kind}s`] });
      qc.invalidateQueries({ queryKey: ['overview'] });
    },
  });
  return { mutation, uploading, isEdit: savedId != null };
}
