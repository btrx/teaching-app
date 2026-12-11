import { useState } from 'react';
import { errorMessage, fieldErrors } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert, Field, Modal } from './Modal.jsx';
import { AttachmentsEditor, attachmentsBody, attachmentsValue } from './Attachments.jsx';
import { SubjectSelect, shareOptions, useActiveClasses, useContentSave, useSubjects } from './ContentForm.jsx';

/**
 * Create (initial = null) or edit a material. `defaults` pre-selects a subject and
 * classes, e.g. when opened from a class page.
 */
export default function MaterialFormModal({ initial = null, defaults = {}, onClose }) {
  const { t } = useI18n();
  const subjects = useSubjects();
  const classes = useActiveClasses();
  const { mutation: save, uploading, isEdit } = useContentSave('material', initial);
  const [uploadErrors, setUploadErrors] = useState([]);

  const [form, setForm] = useState(() => ({
    subject_id: initial?.subject_id ?? defaults.subject_id ?? null,
    title: initial?.title ?? '',
    meeting_no: initial?.meeting_no ?? '',
    description: initial?.description ?? '',
    course_ids: initial?.courses.map((c) => c.course_id) ?? defaults.course_ids ?? [],
  }));
  const [attachments, setAttachments] = useState(() => attachmentsValue(initial));

  const subjectId = form.subject_id ?? subjects.data?.[0]?.id;
  const options = shareOptions(classes.data, subjectId, initial);
  const set = (key) => (e) => setForm({ ...form, [key]: e.target.value });
  const toggle = (id) => setForm((f) => ({
    ...f, course_ids: f.course_ids.includes(id) ? f.course_ids.filter((x) => x !== id) : [...f.course_ids, id],
  }));

  const submit = (e) => {
    e.preventDefault();
    const body = {
      subject_id: subjectId,
      title: form.title,
      meeting_no: form.meeting_no === '' ? null : Number(form.meeting_no),
      description: form.description,
      course_ids: form.course_ids.filter((id) => options.some((o) => o.course_id === id)),
      attachments: attachmentsBody(attachments),
    };
    setUploadErrors([]);
    save.mutate({ body, files: attachments.files }, {
      onSuccess: ({ item, failed }) => {
        if (!failed.length) return onClose();
        // Saved, but some files did not upload: keep the form open with just those files.
        setAttachments({ items: item.attachments, files: failed.map((f) => f.file) });
        setUploadErrors(failed.map((f) => t('attach.upload_failed', { name: f.file.name, error: errorMessage(t, f.error) })));
      },
    });
  };

  const fe = fieldErrors(save.error);
  return (
    <Modal title={t(isEdit ? 'material.edit_title' : 'material.new_title')} onClose={onClose} wide
      footer={<>
        {uploading && <span className="mr-auto self-center truncate text-xs text-slate-500">{t('attach.uploading', { name: uploading })}</span>}
        <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button type="submit" form="material-form" className="btn-primary" disabled={save.isPending}>
          {save.isPending ? t('common.saving') : t('common.save')}
        </button>
      </>}>
      <form id="material-form" className="space-y-4" onSubmit={submit}>
        {save.error && <Alert>{errorMessage(t, save.error)}</Alert>}
        {uploadErrors.map((msg) => <Alert key={msg}>{msg}</Alert>)}

        <div className="grid gap-3 sm:grid-cols-[1fr_8rem]">
          <SubjectSelect id="material-subject" value={subjectId} onChange={(v) => setForm({ ...form, subject_id: v })} />
          <Field label={t('material.meeting')} htmlFor="material-meeting">
            <input id="material-meeting" type="number" min={1} max={99} inputMode="numeric" className="input"
              value={form.meeting_no} onChange={set('meeting_no')} />
          </Field>
        </div>

        <Field label={t('material.title')} htmlFor="material-title" error={fe.title && t(`fieldErrors.${fe.title}`)}>
          <input id="material-title" className={`input ${fe.title ? 'input-error' : ''}`} required maxLength={200} autoFocus
            value={form.title} onChange={set('title')} />
        </Field>

        <Field label={`${t('material.description')} (${t('common.optional')})`} htmlFor="material-desc">
          <textarea id="material-desc" rows={4} className="input" maxLength={20000} value={form.description} onChange={set('description')} />
        </Field>

        <fieldset>
          <legend className="label">{t('share.classes')}</legend>
          {options.length === 0 ? <p className="text-sm text-slate-500">{t('share.none_for_subject')}</p> : (
            <div className="flex flex-wrap gap-2">
              {options.map((o) => (
                <label key={o.course_id} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50 has-[:checked]:border-indigo-300 has-[:checked]:bg-indigo-50">
                  <input type="checkbox" className="size-4 accent-indigo-600" checked={form.course_ids.includes(o.course_id)} onChange={() => toggle(o.course_id)} />
                  {o.class_name}
                  {o.archived && <span className="text-xs text-amber-700">({t('share.archived')})</span>}
                </label>
              ))}
            </div>
          )}
        </fieldset>

        <AttachmentsEditor value={attachments} onChange={setAttachments} />
      </form>
    </Modal>
  );
}
