import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { readGradeSheet } from '../../../shared/gradeImport.js';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatScore } from '../lib/format.js';
import { readCells } from './ImportStudentsModal.jsx';
import { Alert, Modal } from './Modal.jsx';
import { DownloadIcon, UploadIcon } from './icons.jsx';

/**
 * Upload scores for one grade book (class + subject + semester) from .xlsx or .csv.
 * One row per student (matched by NIS, NISN or name), one column per task (matched by title).
 * Empty cells keep the saved score; only changed scores are sent.
 */
export default function ImportGradesModal({ data, onClose }) {
  const { t, lang } = useI18n();
  const qc = useQueryClient();
  const [stage, setStage] = useState('pick'); // pick | reading | preview | done
  const [fileError, setFileError] = useState(null);
  const [fileName, setFileName] = useState('');
  const [sheet, setSheet] = useState(null);

  const saved = new Map(data.students.map((s) => [s.id, s.cells]));
  const current = (student, taskId) => saved.get(student.id)?.[taskId]?.score ?? null;
  const rows = sheet?.rows ?? [];
  const valid = rows.filter((r) => !r.errors.length);
  const changes = valid.flatMap((r) => Object.entries(r.scores)
    .filter(([taskId, score]) => current(r.student, Number(taskId)) !== score)
    .map(([taskId, score]) => ({ task_id: Number(taskId), student_id: r.student.id, score })));

  const submit = useMutation({
    mutationFn: () => api('/grades/import', {
      method: 'POST',
      body: { class_id: data.course.class_id, subject_id: data.course.subject_id, scores: changes },
    }),
    onSuccess: () => {
      setStage('done');
      qc.invalidateQueries({ queryKey: ['gradebook'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
      qc.invalidateQueries({ queryKey: ['task'] });
    },
  });

  async function onFile(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFileName(file.name);
    setFileError(null);
    submit.reset();
    setStage('reading');
    try {
      const result = readGradeSheet(await readCells(file), { students: data.students, tasks: data.tasks });
      if (result.error) throw new Error(result.error);
      if (!result.rows.length) throw new Error('import.empty');
      setSheet(result);
      setStage('preview');
    } catch (err) {
      setFileError(/^(import|grade_import)\./.test(err.message ?? '') ? err.message : 'import.read_error');
      setStage('pick');
    }
  }

  const title = new Map(data.tasks.map((tk) => [tk.id, tk.title]));
  const describe = (errors) => errors.map((e) => t(`grade_import.err.${e.code}`, {
    task: title.get(e.task_id) ?? '', value: e.value ?? '', row: e.row ?? '',
  })).join(' · ');

  const filePicker = (
    <label className="btn-primary cursor-pointer">
      <UploadIcon /> {stage === 'pick' ? t('import.choose') : t('import.another')}
      <input type="file" className="sr-only" accept=".xlsx,.csv" onChange={onFile} />
    </label>
  );

  return (
    <Modal title={t('grade_import.title')} onClose={onClose} wide
      footer={stage === 'preview' ? <>
        <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button type="button" className="btn-primary" disabled={!changes.length || submit.isPending} onClick={() => submit.mutate()}>
          {submit.isPending ? t('common.saving') : t('grade_import.submit', { n: changes.length })}
        </button>
      </> : <button type="button" className="btn-secondary" onClick={onClose}>{t('common.close')}</button>}>
      <div className="space-y-4">
        {stage === 'pick' && <>
          <p className="text-sm text-slate-600">
            {t('grade_import.intro', { subject: data.course.subject_name, semester: t(`semester.${data.semester}`) })}
          </p>
          {fileError && <Alert>{t(fileError)}</Alert>}
          <div className="flex flex-wrap gap-2">
            {filePicker}
            <button type="button" className="btn-secondary" onClick={() => downloadTemplate(data, t)}>
              <DownloadIcon /> {t('grade_import.template')}
            </button>
          </div>
        </>}

        {stage === 'reading' && <p className="text-sm text-slate-500">{t('import.reading')}</p>}

        {stage === 'preview' && sheet && <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium">{fileName}</span> — {t('grade_import.summary', {
                changes: changes.length, students: valid.length, invalid: rows.length - valid.length,
              })}
            </p>
            {filePicker}
          </div>
          {rows.length > valid.length && <Alert tone="info">{t('grade_import.skip_note')}</Alert>}
          <p className="text-xs text-slate-500">
            {t('grade_import.columns', { list: sheet.tasks.map((tk) => tk.title).join(', ') })}
            {sheet.ignored.length > 0 && <><br />{t('grade_import.ignored', { list: sheet.ignored.join(', ') })}</>}
            <br />{t('grade_import.empty_note')}
          </p>
          {submit.error && <Alert>{errorMessage(t, submit.error)}</Alert>}
          <div className="max-h-[50dvh] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t('import.row')}</th>
                  <th className="px-3 py-2">{t('student.name')}</th>
                  {sheet.tasks.map((tk) => <th key={tk.id} className="max-w-28 truncate px-3 py-2 text-center" title={tk.title}>{tk.title}</th>)}
                  <th className="px-3 py-2">{t('import.problem')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.rowNumber} className={r.errors.length ? 'bg-red-50' : ''}>
                    <td className="px-3 py-1.5 text-slate-400">{r.rowNumber}</td>
                    <td className="px-3 py-1.5 font-medium">{r.name}</td>
                    {sheet.tasks.map((tk) => {
                      const score = r.scores[tk.id];
                      const old = r.student ? current(r.student, tk.id) : null;
                      const changed = score !== undefined && score !== old;
                      return (
                        <td key={tk.id} className={`px-3 py-1.5 text-center tabular-nums ${changed && !r.errors.length ? 'bg-amber-50 font-medium' : 'text-slate-500'}`}
                          title={changed && old != null ? `${formatScore(old, lang)} → ${formatScore(score, lang)}` : undefined}>
                          {score === undefined ? <span className="text-slate-300">–</span> : formatScore(score, lang)}
                        </td>
                      );
                    })}
                    <td className="px-3 py-1.5 text-xs text-red-700">{describe(r.errors)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">{t('grade_import.legend')}</p>
        </>}

        {stage === 'done' && submit.data && (
          <Alert tone="success">{t('grade_import.done', { n: submit.data.saved })}</Alert>
        )}
      </div>
    </Modal>
  );
}

/** An Excel file with this grade book's students and tasks, filled with the scores saved so far. */
async function downloadTemplate(data, t) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const bold = (value) => ({ value, fontWeight: 'bold' });
  const { course, semester } = data;
  const sheet = [
    ['No. Absen', 'NIS', 'NISN', 'Nama', ...data.tasks.map((tk) => tk.title)].map(bold),
    ...data.students.map((s) => [
      s.absen_no, s.nis, s.nisn, s.name,
      ...data.tasks.map((tk) => s.cells[tk.id]?.score ?? null),
    ]),
  ];
  const name = `${t('grade_import.file_name')} ${course.class_name} ${course.subject_name} ${t(`semester.${semester}`)}`
    .replace(/[\\/:*?"<>|()]/g, '-');
  await writeExcelFile(sheet, {
    columns: [{ width: 6 }, { width: 10 }, { width: 12 }, { width: 32 }, ...data.tasks.map(() => ({ width: 14 }))],
  }).toFile(`${name}.xlsx`);
}
