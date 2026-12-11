import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from './lib/i18n.jsx';
import App from './App.jsx';

// The home page is for students; the teacher app lives under /guru (its links stay relative to that).
const isTeacher = /^\/guru(\/|$)/.test(window.location.pathname);
import './index.css';

// Any 401 from the API means the session ended: drop the user so the login page shows.
const onError = (err) => {
  if (err?.status === 401) queryClient.setQueryData(['me'], null);
};
const queryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } },
});

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <I18nProvider>
        <BrowserRouter basename={isTeacher ? '/guru' : undefined}>
          <App teacher={isTeacher} />
        </BrowserRouter>
      </I18nProvider>
    </QueryClientProvider>
  </StrictMode>,
);
