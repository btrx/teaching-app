import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, errorMessage } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { Alert, Field } from '../components/Modal.jsx';
import { GlobeIcon } from '../components/icons.jsx';

export default function LoginPage() {
  const { t, lang, setLang } = useI18n();
  const qc = useQueryClient();
  const [form, setForm] = useState({ username: '', password: '' });

  const login = useMutation({
    mutationFn: (body) => api('/auth/login', { method: 'POST', body }),
    onSuccess: ({ user }) => qc.setQueryData(['me'], user),
  });

  return (
    <div className="grid min-h-dvh place-items-center bg-gradient-to-b from-indigo-50 to-slate-50 px-4">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <img src="/favicon.svg" alt="" className="mx-auto mb-3 size-12" />
          <h1 className="text-2xl font-semibold tracking-tight">Kelasku</h1>
          <p className="mt-1 text-sm text-slate-500">{t('app.tagline')}</p>
        </div>
        <form className="card space-y-4 p-6" onSubmit={(e) => { e.preventDefault(); login.mutate(form); }}>
          <h2 className="text-lg font-semibold">{t('login.title')}</h2>
          {login.error && <Alert>{errorMessage(t, login.error)}</Alert>}
          <Field label={t('login.username')} htmlFor="username">
            <input id="username" className="input" autoComplete="username" required autoFocus
              value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </Field>
          <Field label={t('login.password')} htmlFor="password">
            <input id="password" type="password" className="input" autoComplete="current-password" required
              value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          <button type="submit" className="btn-primary w-full" disabled={login.isPending}>
            {login.isPending ? t('common.loading') : t('login.submit')}
          </button>
        </form>
        <a href="/" className="mt-4 block text-center text-sm text-indigo-600 hover:underline">{t('portal.student_link')}</a>
        <button className="btn-ghost mx-auto mt-2 flex text-xs" onClick={() => setLang(lang === 'id' ? 'en' : 'id')}>
          <GlobeIcon className="size-4" /> {t('nav.switch_lang')}
        </button>
      </div>
    </div>
  );
}
