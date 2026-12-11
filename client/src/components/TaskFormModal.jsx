import { useState } from 'react';
import { errorMessage, fieldErrors } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { dueToInput, parseDue, semesterOf } from '../lib/format.js';
import { Alert, Field, Modal } from './Modal.jsx';
import { AttachmentsEditor, attachmentsBody, attachmentsValue } from './Attachments.jsx';
import { SubjectSelect, shareOptions, useActiveClasses, useContentSave, useSubjects } from './ContentForm.jsx';

/**
 * Create (initial = null) or edit a task. Each ticked class has its own due date;
 * ticking another class copies the last due date entered, so "same date for all" is one step.
 */
export default function TaskFormModal({ initial = null, defaults = {}, onClose, onSaved }) {
  const { t } = useI18n();
  const subjects = useSubjects();
  const classes = useActiveClasses();
  const { mutation: save, uploading, isEdit } = useContentSave('task', initial);
  const [uploadErrors, setUploadErrors] = useState([]);

  const [form, setForm] = useState(() => ({
    subject_id: initial?.subject_id ?? defaults.subject_id ?? null,
    title: initial?.title ?? '',
    kind: initial?.kind ?? 'individual',
    meeting_no: initial?.meeting_no ?? '',
    instructions: initial?.instructions ?? '',
  }));
  // course_id → due date as <input type="datetime-local"> value ('' = no due date)
  const [due, setDue] = useState(() => (initial
    ? Object.fromEntries(initial.courses.map((c) => [c.course_id, dueToInput(c.due_at)]))
    : Object.fromEntries((defaults.course_ids ?? []).map((id) => [id, '']))));
  const [lastDue, setLastDue] = useState('');
  const [attachments, setAttachments] = useState(() => attachmentsValue(initial));
  const [categoryId, setCategoryId] = useState(initial?.category_id ?? null);
  // The semester follows the first due date entered, until it is picked by hand.
  const [semester, setSemester] = useState(initial?.semester ?? semesterOf());
  const [semesterPicked, setSemesterPicked] = useState(!!initial);

  const subjectId = form.subject_id ?? subjects.data?.[0]?.id;
  const categories = subjects.data?.find((s) => s.id === subjectId)?.categories ?? [];
  const category = categories.some((c) => c.id === categoryId) ? categoryId : categories[0]?.id;
  const options = shareOptions(classes.data, subjectId, initial);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });

  const toggle = (id) => setDue((d) => {
    const next = { ...d };
    if (id in next) delete next[id];
    else next[id] = lastDue;
    return next;
  });
  const setDueFor = (id, value) => {
    setDue((d) => ({ ...d, [id]: value }));
    if (value) setLastDue(value);
    const date = parseDue(value);
    if (date && !semesterPicked) setSemester(semesterOf(date));
  };

  const submit = (e) => {
    e.preventDefault();
    const courses = options.filter((o) => o.course_id in due).map((o) => ({ course_id: o.course_id, due_at: due[o.course_id] || null }));

    // Removing a class (or changing the subject) deletes its records: ask first if any were recorded.
    const dropped = (initial?.courses ?? [])
      .filter((c) => !courses.some((x) => x.course_id === c.course_id) && c.total - c.pending > 0);
    if (dropped.length && !confirm(t('task.remove_class_confirm', { names: dropped.map((c) => c.class_name).join(', ') }))) return;

    const body = {
      subject_id: subjectId,
      title: form.title,
      kind: form.kind,
      meeting_no: form.meeting_no === '' ? null : Number(form.meeting_no),
      instructions: form.instructions,
      courses,
      attachments: attachmentsBody(attachments),
      category_id: category ?? null,
      semester,
    };
    setUploadErrors([]);
    save.mutate({ body, files: attachments.files }, {
      onSuccess: ({ item, failed }) => {
        if (!failed.length) {
          onSaved?.(item);
          return onClose();
        }
        setAttachments({ items: item.attachments, files: failed.map((f) => f.file) });
        setUploadErrors(failed.map((f) => t('attach.upload_failed', { name: f.file.name, error: errorMessage(t, f.error) })));
      },
    });
  };

  const fe = fieldErrors(save.error);
  return (
    <Modal title={t(isEdit ? 'task.edit_title' : 'task.new_title')} onClose={onClose} wide
      footer={<>
        {uploading && <span className="mr-auto self-center truncate text-xs text-slate-500">{t('attach.uploading', { name: uploading })}</span>}
        <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button type="submit" form="task-form" className="btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </button>
      </>}>
      <form id="task-form" className="space-y-4" onSubmit={submit}>
        {save.error && <Alert>{errorMessage(t, save.error)}</Alert>}
        {uploadErrors.map((msg) => <Alert key={msg}>{msg}</Alert>)}

        <div className="grid gap-3 sm:grid-cols-[1fr_10rem_8rem]">
          <SubjectSelect id="task-subject" value={subjectId} onChange={(v) => setForm({ ...form, subject_id: v })} />
          <Field label={t('task.kind')} htmlFor="task-kind">
            <select id="task-kind" className="input" value={form.kind} onChange={set('kind')}>
              <option value="individual">{t('task.kind.individual')}</option>
              <option value="group">{t('task.kind.group')}</option>
            </select>
          </Field>
          <Field label={t('material.meeting')} htmlFor="task-meeting">
            <input id="task-meeting" type="number" min={1} max={99} inputMode="numeric" className="input"
              value={form.meeting_no} onChange={set('meeting_no')} />
          </Field>
        </div>

        <Field label={t('task.title')} htmlFor="task-title" error={fe.title && t(`fieldErrors.${fe.title}`)}>
          <input id="task-title" className={`input ${fe.title ? 'input-error' : ''}`} required maxLength={200} autoFocus
            value={form.title} onChange={set('title')} />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t('grade.category')} htmlFor="task-category">
            <select id="task-category" className="input" value={category ?? ''} onChange={(e) => setCategoryId(Number(e.target.value))}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.weight}%)</option>)}
            </select>
          </Field>
          <Field label={t('grade.semester')} htmlFor="task-semester">
            <select id="task-semester" className="input" value={semester}
              onChange={(e) => { setSemester(e.target.value); setSemesterPicked(true); }}>
              <option value="ganjil">{t('semester.ganjil')}</option>
              <option value="genap">{t('semester.genap')}</option>
            </select>
          </Field>
        </div>

        <Field label={`${t('task.instructions')} (${t('common.optional')})`} htmlFor="task-instructions">
          <textarea id="task-instructions" rows={4} className="input" maxLength={20000} value={form.instructions} onChange={set('instructions')} />
        </Field>

        <fieldset>
          <legend className="label">{t('share.classes')}</legend>
          {options.length === 0 ? <p className="text-sm text-slate-500">{t('share.none_for_subject')}</p> : (
            <>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                {options.map((o) => {
                  const on = o.course_id in due;
                  return (
                    <li key={o.course_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                      <label className="flex min-w-36 flex-1 cursor-pointer items-center gap-2 text-sm">
                        <input type="checkbox" className="size-4 accent-indigo-600" checked={on} onChange={() => toggle(o.course_id)} />
                        <span className="font-medium">{o.class_name}</span>
                        {o.archived && <span className="text-xs text-amber-700">({t('share.archived')})</span>}
                      </label>
                      {on && (
                        <input type="datetime-local" className="input w-auto py-1.5" aria-label={`${t('task.due')} ${o.class_name}`}
                          value={due[o.course_id]} onChange={(e) => setDueFor(o.course_id, e.target.value)} />
                      )}
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1 text-xs text-slate-500">{t('task.due_hint')}</p>
            </>
          )}
        </fieldset>

        <AttachmentsEditor value={attachments} onChange={setAttachments} />
      </form>
    </Modal>
  );
}
