import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../lib/api.js';
import { useI18n } from '../lib/i18n.jsx';
import { BookIcon, ClassIcon, GlobeIcon, HomeIcon, LogoutIcon, SettingsIcon, TaskIcon } from './icons.jsx';

function Brand() {
  return (
    <div className="flex items-center gap-2">
      <img src="/favicon.svg" alt="" className="size-7" />
      <span className="text-lg font-semibold tracking-tight">Kelasku</span>
    </div>
  );
}

export default function Layout({ user }) {
  const { t, lang, setLang } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();

  const toggleLang = () => setLang(lang === 'id' ? 'en' : 'id');
  const logout = async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => {});
    qc.clear();
    qc.setQueryData(['me'], null);
    navigate('/');
  };

  const nav = [
    { to: '/', label: t('nav.dashboard'), Icon: HomeIcon, end: true },
    { to: '/classes', label: t('nav.classes'), Icon: ClassIcon },
    { to: '/materials', label: t('nav.materials'), Icon: BookIcon },
    { to: '/tasks', label: t('nav.tasks'), Icon: TaskIcon },
    { to: '/settings', label: t('nav.settings'), Icon: SettingsIcon },
  ];

  return (
    <div className="min-h-dvh">
      {/* Sidebar: laptop / tablet */}
      <aside className="fixed inset-y-0 left-0 hidden w-60 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="px-5 py-5"><Brand /></div>
        <nav className="flex-1 space-y-1 px-3">
          {nav.map(({ to, label, Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => `flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium ${
                isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100'}`}>
              <Icon /> {label}
            </NavLink>
          ))}
        </nav>
        <div className="space-y-1 border-t border-slate-200 p-3">
          <p className="truncate px-3 pb-1 text-xs text-slate-500">{user.name} · {user.username}</p>
          <button className="btn-ghost w-full justify-start" onClick={toggleLang}><GlobeIcon /> {t('nav.switch_lang')}</button>
          <button className="btn-ghost w-full justify-start" onClick={logout}><LogoutIcon /> {t('nav.logout')}</button>
        </div>
      </aside>

      {/* Top bar: phone */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 bg-white/90 px-4 py-2.5 backdrop-blur md:hidden">
        <Brand />
        <div className="flex items-center">
          <button className="btn-ghost px-2 text-xs" onClick={toggleLang} aria-label={t('nav.switch_lang')}>
            <GlobeIcon className="size-4" /> {lang === 'id' ? 'EN' : 'ID'}
          </button>
          <button className="btn-ghost px-2" onClick={logout} aria-label={t('nav.logout')}><LogoutIcon /></button>
        </div>
      </header>

      <div className="md:pl-60">
        <main className="mx-auto max-w-6xl px-4 pt-5 pb-24 md:px-8 md:pt-8 md:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Bottom navigation: phone */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {nav.map(({ to, label, Icon, end }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => `flex flex-col items-center gap-0.5 py-2 text-xs font-medium ${
              isActive ? 'text-indigo-600' : 'text-slate-500'}`}>
            <Icon /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
