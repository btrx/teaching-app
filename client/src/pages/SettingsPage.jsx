import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert, Field } from '../components/Modal.jsx';
import { useSubjects } from '../components/ContentForm.jsx';

/** KKTP and weighted grade categories for one subject. */
function GradingForm({ subject }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [kktp, setKktp] = useState(subject.kktp ?? '');
  const [cats, setCats] = useState(() => subject.categories.map((c) => ({ ...c, key: c.id })));
  const save = useMutation({
    mutationFn: (body) => api(`/grades/subjects/${subject.id}`, { method: 'PUT', body }),
    onSuccess: ({ subject: saved }) => {
      setCats(saved.categories.map((c) => ({ ...c, key: c.id })));
      qc.invalidateQueries({ queryKey: ['subjects'] });
      qc.invalidateQueries({ queryKey: ['gradebook'] });
      qc.invalidateQueries({ queryKey: ['tasks'] });
      qc.invalidateQueries({ queryKey: ['overview'] });
    },
  });
  const setCat = (key, field, value) => { save.reset(); setCats((list) => list.map((c) => (c.key === key ? { ...c, [field]: value } : c))); };
  const total = cats.reduce((sum, c) => sum + (Number(c.weight) || 0), 0);

  const submit = (e) => {
    e.preventDefault();
    save.mutate({
      kktp: kktp === '' ? null : Number(kktp),
      categories: cats.map((c) => ({ ...(c.id ? { id: c.id } : {}), name: c.name, weight: Number(c.weight) || 0 })),
    });
  };

  return (
    <form className="space-y-3 rounded-lg border border-slate-200 p-4" onSubmit={submit}>
      <h3 className="text-sm font-semibold">{subject.name}</h3>
      {save.error && <Alert>{errorMessage(t, save.error)}</Alert>}
      {save.isSuccess && <Alert tone="success">{t('settings.saved')}</Alert>}
      <Field label={t('grade.kktp')} htmlFor={`kktp-${subject.id}`} hint={t('settings.kktp_hint')}>
        <input id={`kktp-${subject.id}`} type="number" min={0} max={100} inputMode="numeric" className="input w-28"
          value={kktp} onChange={(e) => { save.reset(); setKktp(e.target.value); }} />
      </Field>
      <div>
        <div className="mb-1 grid grid-cols-[1fr_6rem_2rem] gap-2 text-xs font-medium text-slate-500">
          <span>{t('settings.category_name')}</span><span>{t('settings.weight')}</span><span />
        </div>
        <ul className="space-y-2">
          {cats.map((c) => (
            <li key={c.key} className="grid grid-cols-[1fr_6rem_2rem] items-center gap-2">
              <input className="input" required maxLength={40} aria-label={t('settings.category_name')}
                value={c.name} onChange={(e) => setCat(c.key, 'name', e.target.value)} />
              <input type="number" min={0} max={100} required inputMode="numeric" className="input" aria-label={t('settings.weight')}
                value={c.weight} onChange={(e) => setCat(c.key, 'weight', e.target.value)} />
              <button type="button" className="btn-ghost px-2 text-slate-400 hover:text-red-600" disabled={cats.length === 1}
                aria-label={`${t('common.delete')} ${c.name}`}
                onClick={() => { save.reset(); setCats((list) => list.filter((x) => x.key !== c.key)); }}>×</button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex items-center justify-between text-xs">
          <button type="button" className="text-indigo-600 hover:underline" disabled={cats.length >= 10}
            onClick={() => setCats((list) => [...list, { key: `new-${Date.now()}`, name: '', weight: 0 }])}>
            + {t('settings.add_category')}
          </button>
          <span className={total === 100 ? 'text-slate-500' : 'text-amber-700'}>{t('settings.total_weight', { n: total })}</span>
        </div>
      </div>
      <button type="submit" className="btn-primary" disabled={save.isPending}>
        {save.isPending ? t('common.saving') : t('common.save')}
      </button>
    </form>
  );
}

export default function SettingsPage({ user }) {
  const { t, lang, setLang } = useI18n();
  const [pw, setPw] = useState({ current: '', next: '' });
  const subjects = useSubjects();

  const changePassword = useMutation({
    mutationFn: (body) => api('/auth/password', { method: 'POST', body }),
    onSuccess: () => setPw({ current: '', next: '' }),
  });

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-xl font-semibold md:text-2xl">{t('settings.title')}</h1>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">{t('settings.language')}</h2>
        <div className="flex gap-2">
          {[['id', 'Bahasa Indonesia'], ['en', 'English']].map(([code, label]) => (
            <button key={code} onClick={() => setLang(code)} aria-pressed={lang === code}
              className={`btn flex-1 border ${lang === code ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-300 bg-white'}`}>
              {label}
            </button>
          ))}
        </div>
      </section>

      <section className="card space-y-4 p-5">
        <div>
          <h2 className="font-semibold">{t('settings.grading')}</h2>
          <p className="text-sm text-slate-500">{t('settings.grading_intro')}</p>
        </div>
        {(subjects.data ?? []).map((s) => <GradingForm key={s.id} subject={s} />)}
      </section>

      <section className="card space-y-1 p-5">
        <h2 className="font-semibold">{t('settings.account')}</h2>
        <p className="text-sm text-slate-600">{user.name} · <span className="text-slate-500">{user.username}</span></p>
      </section>

      <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); changePassword.mutate(pw); }}>
        <h2 className="font-semibold">{t('settings.change_password')}</h2>
        {changePassword.error && <Alert>{errorMessage(t, changePassword.error)}</Alert>}
        {changePassword.isSuccess && <Alert tone="success">{t('settings.password_changed')}</Alert>}
        <Field label={t('settings.current_password')} htmlFor="pw-current">
          <input id="pw-current" type="password" className="input" autoComplete="current-password" required
            value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
        </Field>
        <Field label={t('settings.new_password')} htmlFor="pw-next" hint={t('settings.new_password_hint')}>
          <input id="pw-next" type="password" className="input" autoComplete="new-password" required minLength={8}
            value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
        </Field>
        <button type="submit" className="btn-primary" disabled={changePassword.isPending}>
          {changePassword.isPending ? t('common.saving') : t('common.save')}
        </button>
      </form>
    </div>
  );
}
