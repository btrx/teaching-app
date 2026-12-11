import { useRef, useState } from 'react';
import { api, upload } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { formatSize, safeHref } from '../lib/format.js';
import { CloseIcon, FileIcon, LinkIcon, PlusIcon } from './icons.jsx';

const hostOf = (url) => {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; }
};
let nextKey = 0;
const newKey = () => `new-${Date.now()}-${nextKey++}`;

/** Links and files as clickable chips. Files open (PDF/images) or download. `fileBase` is where files are served from. */
export function AttachmentList({ items, fileBase = '/api/attachments' }) {
  if (!items?.length) return null;
  return (
    <ul className="flex flex-wrap gap-2">
      {items.map((a) => {
        const href = a.kind === 'file' ? `${fileBase}/${a.id}/file` : safeHref(a.url);
        const Icon = a.kind === 'file' ? FileIcon : LinkIcon;
        return (
          <li key={a.id} className="max-w-full">
            <a href={href} target="_blank" rel="noopener noreferrer"
              className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs text-slate-700 hover:border-indigo-300 hover:bg-indigo-50">
              <Icon className="size-4 shrink-0 text-slate-400" />
              <span className="truncate">{a.label || hostOf(a.url)}</span>
              {a.kind === 'file' && <span className="shrink-0 text-slate-400">{formatSize(a.size)}</span>}
            </a>
          </li>
        );
      })}
    </ul>
  );
}

/** Starting value for the editor from a saved material/task. */
export const attachmentsValue = (item) => ({ items: item?.attachments ?? [], files: [] });

/** What the server expects: kept attachments by id, new links in full. */
export const attachmentsBody = (value) =>
  value.items.map((a) => (a.id ? { id: a.id } : { kind: 'link', label: a.label, url: a.url }));

/**
 * Saves a material or task, then uploads new files one by one. Returns the saved
 * item and any files that failed, so the form can stay open and retry them.
 */
export async function saveWithFiles({ kind, id, body, files, onProgress }) {
  const base = `/${kind}s`;
  const res = id ? await api(`${base}/${id}`, { method: 'PUT', body }) : await api(base, { method: 'POST', body });
  let item = res[kind];
  const failed = [];
  for (const file of files) {
    onProgress?.(file.name);
    try {
      await upload(`/attachments?owner=${kind}&id=${item.id}`, file);
    } catch (error) {
      failed.push({ file, error });
    }
  }
  onProgress?.(null);
  if (files.length) item = (await api(`${base}/${item.id}`))[kind];
  return { item, failed };
}

export function AttachmentsEditor({ value, onChange }) {
  const { t } = useI18n();
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [error, setError] = useState(null);
  const fileInput = useRef(null);

  const addLink = () => {
    const u = url.trim();
    if (!/^https?:\/\/\S+$/i.test(u)) return setError(t('attach.invalid_url'));
    onChange({ ...value, items: [...value.items, { key: newKey(), kind: 'link', url: u, label: label.trim() || null }] });
    setUrl('');
    setLabel('');
    setError(null);
  };
  const removeItem = (a) => onChange({ ...value, items: value.items.filter((x) => x !== a) });
  const removeFile = (f) => onChange({ ...value, files: value.files.filter((x) => x !== f) });
  const addFiles = (list) => onChange({ ...value, files: [...value.files, ...list] });

  return (
    <fieldset className="space-y-3">
      <legend className="label">{t('attach.title')} <span className="font-normal text-slate-400">({t('common.optional')})</span></legend>

      {(value.items.length > 0 || value.files.length > 0) && (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {value.items.map((a) => (
            <li key={a.id ?? a.key} className="flex items-center gap-2 px-3 py-2 text-sm">
              {a.kind === 'file' ? <FileIcon className="size-4 shrink-0 text-slate-400" /> : <LinkIcon className="size-4 shrink-0 text-slate-400" />}
              <span className="min-w-0 flex-1 truncate">
                {a.label || hostOf(a.url)}
                {a.kind === 'link' && a.label && <span className="ml-1 text-xs text-slate-400">{hostOf(a.url)}</span>}
                {a.kind === 'file' && <span className="ml-1 text-xs text-slate-400">{formatSize(a.size)}</span>}
              </span>
              <button type="button" className="btn-ghost -mr-1 px-1.5 py-1" aria-label={t('common.delete')} onClick={() => removeItem(a)}>
                <CloseIcon className="size-4" />
              </button>
            </li>
          ))}
          {value.files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center gap-2 px-3 py-2 text-sm">
              <FileIcon className="size-4 shrink-0 text-indigo-400" />
              <span className="min-w-0 flex-1 truncate">
                {f.name} <span className="text-xs text-slate-400">{formatSize(f.size)}</span>
                <span className="chip ml-1">{t('attach.new')}</span>
              </span>
              <button type="button" className="btn-ghost -mr-1 px-1.5 py-1" aria-label={t('common.delete')} onClick={() => removeFile(f)}>
                <CloseIcon className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="grid gap-2 sm:grid-cols-[1fr_12rem_auto]">
        <input type="url" className={`input ${error ? 'input-error' : ''}`} placeholder="https://github.com/…" aria-label={t('attach.url')}
          value={url} onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} />
        <input className="input" placeholder={t('attach.label')} aria-label={t('attach.label')} value={label} maxLength={200}
          onChange={(e) => setLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} />
        <button type="button" className="btn-secondary" onClick={addLink} disabled={!url.trim()}><PlusIcon className="size-4" /> {t('attach.add_link')}</button>
      </div>
      {error && <p className="text-xs text-red-600">{error}</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-secondary" onClick={() => fileInput.current?.click()}>
          <FileIcon className="size-4" /> {t('attach.add_file')}
        </button>
        <span className="text-xs text-slate-500">{t('attach.hint')}</span>
        <input ref={fileInput} type="file" multiple className="sr-only" tabIndex={-1}
          onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }} />
      </div>
    </fieldset>
  );
}
