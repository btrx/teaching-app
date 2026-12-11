import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert, Modal } from './Modal.jsx';
import { DownloadIcon } from './icons.jsx';

/** "K7MP4QXT" → "K7MP-4QXT" */
export const formatCode = (code) => (code ? `${code.slice(0, 4)}-${code.slice(4)}` : '');

const portalUrl = () => `${window.location.origin}/`;
const isLocalOnly = () => ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);

const escapeHtml = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Opens a printable page of cut-out slips, one per student with a code. */
function printSlips(t, cls, students) {
  const url = portalUrl();
  const slips = students.filter((s) => s.access_code).map((s) => `
    <div class="slip">
      <div class="meta">${escapeHtml(cls.name)}${s.absen_no != null ? ` · No. ${s.absen_no}` : ''}</div>
      <div class="name">${escapeHtml(s.name)}</div>
      <div class="code">${formatCode(s.access_code)}</div>
      <div class="hint">${escapeHtml(t('access.slip_open', { url }))}<br>${escapeHtml(t('access.slip_secret'))}</div>
    </div>`).join('');
  const win = window.open('', '_blank');
  if (!win) return;
  win.document.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(`${t('access.title')} ${cls.name}`)}</title>
    <style>
      body { font-family: system-ui, sans-serif; margin: 12mm; color: #0f172a; }
      .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0; }
      .slip { border: 1px dashed #94a3b8; padding: 10px 12px; break-inside: avoid; }
      .meta { font-size: 11px; color: #64748b; }
      .name { font-size: 14px; font-weight: 600; margin-top: 2px; }
      .code { font: 700 22px ui-monospace, monospace; letter-spacing: 2px; margin: 6px 0; }
      .hint { font-size: 10px; color: #475569; }
    </style></head><body><div class="grid">${slips}</div>
    <script>window.onload = () => window.print();</script></body></html>`);
  win.document.close();
}

async function exportCodes(t, cls, students) {
  const { default: writeExcelFile } = await import('write-excel-file/browser');
  const bold = (value) => ({ value, fontWeight: 'bold' });
  const name = `${t('access.title')} ${cls.name}`.replace(/[\\/:*?"<>|()]/g, '-');
  await writeExcelFile([
    [bold(`${t('access.title')} — ${cls.name}`)],
    [t('access.slip_open', { url: portalUrl() })],
    [],
    [t('student.absen'), t('student.name'), t('access.code')].map(bold),
    ...students.map((s) => [s.absen_no, s.name, formatCode(s.access_code)]),
  ], { columns: [{ width: 8 }, { width: 36 }, { width: 14 }] }).toFile(`${name}.xlsx`);
}

export default function AccessCodesModal({ cls, students, onClose }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [copied, setCopied] = useState(false);
  const base = `/classes/${cls.id}/students`;
  const refresh = () => qc.invalidateQueries({ queryKey: ['students', cls.id] });

  const generate = useMutation({
    mutationFn: (regenerate) => api(`${base}/access-codes`, { method: 'POST', body: { regenerate } }),
    onSuccess: refresh,
  });
  const renew = useMutation({ mutationFn: (id) => api(`${base}/${id}/access-code`, { method: 'POST' }), onSuccess: refresh });
  const revoke = useMutation({ mutationFn: (id) => api(`${base}/${id}/access-code`, { method: 'DELETE' }), onSuccess: refresh });
  const busy = generate.isPending || renew.isPending || revoke.isPending;
  const error = generate.error || renew.error || revoke.error;

  const missing = students.filter((s) => !s.access_code).length;
  const withCode = students.length - missing;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(portalUrl());
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* clipboard blocked: the address is visible to copy by hand */ }
  };

  return (
    <Modal title={`${t('access.title')} · ${cls.name}`} onClose={onClose} wide
      footer={<>
        <button className="btn-secondary" disabled={!withCode} onClick={() => exportCodes(t, cls, students)}>
          <DownloadIcon /> {t('access.export')}
        </button>
        <button className="btn-secondary" disabled={!withCode} onClick={() => printSlips(t, cls, students)}>{t('access.print')}</button>
        <button className="btn-primary" onClick={onClose}>{t('common.close')}</button>
      </>}>
      <div className="space-y-4">
        <p className="text-sm text-slate-600">{t('access.intro')}</p>

        <div>
          <p className="label">{t('access.portal_link')}</p>
          <div className="flex gap-2">
            <input className="input font-mono text-sm" readOnly value={portalUrl()} onFocus={(e) => e.target.select()} />
            <button className="btn-secondary shrink-0" onClick={copy}>{copied ? t('access.copied') : t('access.copy')}</button>
          </div>
          {isLocalOnly() && <p className="mt-1 text-xs text-amber-700">{t('access.local_warning')}</p>}
        </div>

        {error && <Alert>{errorMessage(t, error)}</Alert>}

        <div className="flex flex-wrap items-center gap-2">
          {missing > 0
            ? <button className="btn-primary" disabled={busy} onClick={() => generate.mutate(false)}>
                {t('access.generate_missing', { n: missing })}
              </button>
            : <p className="text-sm text-emerald-700">{t('access.all_have')}</p>}
          {withCode > 0 && (
            <button className="btn-ghost text-sm text-slate-600" disabled={busy}
              onClick={() => confirm(t('access.regenerate_all_confirm')) && generate.mutate(true)}>
              {t('access.regenerate_all')}
            </button>
          )}
        </div>

        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {students.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
              <span className="w-6 text-right text-sm tabular-nums text-slate-400">{s.absen_no ?? ''}</span>
              <span className="min-w-0 flex-1 truncate text-sm font-medium">{s.name}</span>
              {s.access_code
                ? <code className="rounded bg-slate-100 px-2 py-0.5 font-mono text-sm tracking-wider">{formatCode(s.access_code)}</code>
                : <span className="text-xs text-slate-400">{t('access.none')}</span>}
              <span className="flex gap-1">
                <button className="btn-ghost px-2 py-1 text-xs" disabled={busy}
                  onClick={() => (!s.access_code || confirm(t('access.renew_confirm', { name: s.name }))) && renew.mutate(s.id)}>
                  {t('access.renew')}
                </button>
                {s.access_code && (
                  <button className="btn-ghost px-2 py-1 text-xs text-red-600" disabled={busy}
                    onClick={() => confirm(t('access.revoke_confirm', { name: s.name })) && revoke.mutate(s.id)}>
                    {t('access.revoke')}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </Modal>
  );
}
