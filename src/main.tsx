import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

const PRELOAD_RELOAD_KEY = 'tap_hoa_preload_reloaded';
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  try {
    if (sessionStorage.getItem(PRELOAD_RELOAD_KEY) === '1') {
      return;
    }
    sessionStorage.setItem(PRELOAD_RELOAD_KEY, '1');
  } catch {
    // Proceed with reload if sessionStorage is unavailable
  }
  window.location.reload();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);

try {
  sessionStorage.removeItem(PRELOAD_RELOAD_KEY);
} catch {
  // Ignore sessionStorage errors
}
