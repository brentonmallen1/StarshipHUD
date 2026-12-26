import React from 'react';
import ReactDOM from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { isApiError } from './services/api';
import { livePoll } from './hooks/useLiveUpdates';
import { ToastProvider } from './contexts/ToastContext';
import { ThemeProvider } from './contexts/ThemeContext';
import { MutationErrorToasts } from './components/MutationErrorToasts';
import { ToastContainer } from './components/ui/Toast';
import './styles/fonts.css';
import './styles/index.css';
import './styles/themes.css';

const queryClient = new QueryClient({
  defaultOptions: {
    // The server is often on the same machine or network, so the browser's idea
    // of "offline" must not pause requests: a failure has to show, and a button
    // pressed while offline must not fire by itself minutes later
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      staleTime: 3000,
      refetchInterval: livePoll(3000),
      refetchOnWindowFocus: false,
      // A 404 won't fix itself; don't make the user wait through retries
      retry: (failureCount, err) => !isApiError(err, 404) && failureCount < 3,
    },
  },
});

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <ToastProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
          <MutationErrorToasts />
          <ToastContainer />
        </ToastProvider>
      </ThemeProvider>
    </QueryClientProvider>
  </React.StrictMode>
);
