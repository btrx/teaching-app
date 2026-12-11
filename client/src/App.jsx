import { Navigate, Route, Routes } from 'react-router-dom';
import { useMe } from './lib/auth.js';
import { useI18n } from './lib/i18n.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import DashboardPage from './pages/DashboardPage.jsx';
import ClassesPage from './pages/ClassesPage.jsx';
import ClassDetailPage from './pages/ClassDetailPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import LibraryPage from './pages/LibraryPage.jsx';
import TaskDetailPage from './pages/TaskDetailPage.jsx';
import StudentPage from './pages/StudentPage.jsx';

/** `teacher`: the page is under /guru (see main.jsx). Everything else is the student view, with its own sign-in. */
export default function App({ teacher }) {
  if (teacher) return <TeacherApp />;
  return (
    <Routes>
      <Route index element={<StudentPage />} />
      {/* Old address of the student page (printed code slips). */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function TeacherApp() {
  const { data: me, isLoading } = useMe();
  const { t } = useI18n();

  if (isLoading) {
    return <div className="grid min-h-dvh place-items-center text-sm text-slate-500">{t('common.loading')}</div>;
  }
  if (!me) return <LoginPage />;

  return (
    <Routes>
      <Route element={<Layout user={me} />}>
        <Route index element={<DashboardPage user={me} />} />
        <Route path="classes" element={<ClassesPage />} />
        <Route path="classes/:id" element={<ClassDetailPage />} />
        <Route path="materials" element={<LibraryPage key="material" kind="material" />} />
        <Route path="tasks" element={<LibraryPage key="task" kind="task" />} />
        <Route path="tasks/:id" element={<TaskDetailPage />} />
        <Route path="settings" element={<SettingsPage user={me} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
