import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { normalizeStudent, rowsFromSheet } from '../../../shared/student.js';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert, Modal } from './Modal.jsx';
import { DownloadIcon, UploadIcon } from './icons.jsx';

/** Reads the first sheet of an .xlsx, or a .csv (comma or semicolon), as rows of cells. */
export async function readCells(file) {
  if (/\.csv$/i.test(file.name)) {
    const { default: Papa } = await import('papaparse');
    return new Promise((resolve, reject) => {
      Papa.parse(file, { complete: (r) => resolve(r.data), error: reject });
    });
  }
  const { readSheet } = await import('read-excel-file/browser');
  return readSheet(file);
}

async function downloadTemplate() {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const bold = (value) => ({ value, fontWeight: 'bold' });
  await writeExcelFile([
    ['No. Absen', 'NIS', 'NISN', 'Nama', 'L/P'].map(bold),
    [1, '12345', '0081234567', 'Contoh Siswa', 'L'],
    [2, '12346', '0081234568', 'Contoh Siswi', 'P'],
  ]).toFile('template-siswa.xlsx');
}

/** Checks every row with the same rules as the server, plus duplicates inside the file. */
function checkRows(rows) {
  const seen = { nis: new Set(), nisn: new Set() };
  return rows.map((r) => {
    const { value, errors } = normalizeStudent(r.data);
    for (const f of ['nis', 'nisn']) {
      if (!value[f]) continue;
      if (seen[f].has(value[f])) errors.push({ field: f, code: 'duplicate_in_file' });
      else seen[f].add(value[f]);
    }
    return { ...r, value, errors };
  });
}

export default function ImportStudentsModal({ classId, onClose }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [stage, setStage] = useState('pick'); // pick | reading | preview | done
  const [fileError, setFileError] = useState(null);
  const [fileName, setFileName] = useState('');
  const [rows, setRows] = useState([]);

  const valid = rows.filter((r) => !r.errors.length);
  const invalid = rows.length - valid.length;

  const submit = useMutation({
    mutationFn: () => api(`/classes/${classId}/students/import`, {
      method: 'POST',
      body: { rows: valid.map((r) => ({ rowNumber: r.rowNumber, data: r.value })) },
    }),
    onSuccess: () => {
      setStage('done');
      qc.invalidateQueries({ queryKey: ['students', classId] });
      qc.invalidateQueries({ queryKey: ['class', classId] });
      qc.invalidateQueries({ queryKey: ['classes'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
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
      const { rows: parsed, missingName } = rowsFromSheet(await readCells(file));
      if (missingName) throw new Error('import.no_name_column');
      if (!parsed.length) throw new Error('import.empty');
      setRows(checkRows(parsed));
      setStage('preview');
    } catch (err) {
      setFileError(err.message?.startsWith('import.') ? err.message : 'import.read_error');
      setStage('pick');
    }
  }

  const describe = (errors) => errors.map((e) => `${t(`student.${e.field}`)}: ${t(`fieldErrors.${e.code}`)}`).join(' · ');
  const serverRowErrors = submit.error?.body?.rows;

  const filePicker = (
    <label className="btn-primary cursor-pointer">
      <UploadIcon /> {stage === 'pick' ? t('import.choose') : t('import.another')}
      <input type="file" className="sr-only" accept=".xlsx,.csv" onChange={onFile} />
    </label>
  );

  return (
    <Modal title={t('import.title')} onClose={onClose} wide
      footer={stage === 'preview' ? <>
        <button type="button" className="btn-secondary" onClick={onClose}>{t('common.cancel')}</button>
        <button type="button" className="btn-primary" disabled={!valid.length || submit.isPending} onClick={() => submit.mutate()}>
          {submit.isPending ? t('common.saving') : t('import.submit', { n: valid.length })}
        </button>
      </> : <button type="button" className="btn-secondary" onClick={onClose}>{t('common.close')}</button>}>
      <div className="space-y-4">
        {stage === 'pick' && <>
          <p className="text-sm text-slate-600">{t('import.intro')}</p>
          {fileError && <Alert>{t(fileError)}</Alert>}
          <div className="flex flex-wrap gap-2">
            {filePicker}
            <button type="button" className="btn-secondary" onClick={downloadTemplate}><DownloadIcon /> {t('import.template')}</button>
          </div>
        </>}

        {stage === 'reading' && <p className="text-sm text-slate-500">{t('import.reading')}</p>}

        {stage === 'preview' && <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm">
              <span className="font-medium">{fileName}</span> — {t('import.summary', { valid: valid.length, invalid })}
            </p>
            {filePicker}
          </div>
          {invalid > 0 && <Alert tone="info">{t('import.skip_note')}</Alert>}
          <p className="text-xs text-slate-500">{t('import.update_note')}</p>
          {submit.error && (
            <Alert>
              {errorMessage(t, submit.error)}
              {serverRowErrors && <ul className="mt-1 list-disc pl-5">
                {serverRowErrors.map((e, i) => <li key={i}>{t('import.row')} {e.row}: {describe([e])}</li>)}
              </ul>}
            </Alert>
          )}
          <div className="max-h-[50dvh] overflow-auto rounded-lg border border-slate-200">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-slate-50 text-left text-xs text-slate-500">
                <tr>
                  <th className="px-3 py-2">{t('import.row')}</th>
                  <th className="px-3 py-2">{t('student.absen')}</th>
                  <th className="px-3 py-2">{t('student.name')}</th>
                  <th className="px-3 py-2">{t('student.nis')}</th>
                  <th className="px-3 py-2">{t('student.nisn')}</th>
                  <th className="px-3 py-2">{t('student.gender')}</th>
                  <th className="px-3 py-2">{t('import.problem')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((r) => (
                  <tr key={r.rowNumber} className={r.errors.length ? 'bg-red-50' : ''}>
                    <td className="px-3 py-1.5 text-slate-400">{r.rowNumber}</td>
                    <td className="px-3 py-1.5">{r.value.absen_no ?? ''}</td>
                    <td className="px-3 py-1.5 font-medium">{r.value.name ?? ''}</td>
                    <td className="px-3 py-1.5">{r.value.nis ?? ''}</td>
                    <td className="px-3 py-1.5">{r.value.nisn ?? ''}</td>
                    <td className="px-3 py-1.5">{r.value.gender ? t(`gender.short.${r.value.gender}`) : ''}</td>
                    <td className="px-3 py-1.5 text-xs text-red-700">{describe(r.errors)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>}

        {stage === 'done' && submit.data && (
          <Alert tone="success">{t('import.done', { created: submit.data.created, updated: submit.data.updated })}</Alert>
        )}
      </div>
    </Modal>
  );
}
