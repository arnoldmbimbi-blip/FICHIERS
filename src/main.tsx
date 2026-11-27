import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';

// Register Google Maps Platform quota/auth failure handlers before React mounts
declare global {
  interface Window {
    gm_authFailure?: () => void;
  }
}

window.gm_authFailure = () => {
  window.dispatchEvent(new CustomEvent('gmp-quota-exceeded', { detail: { reason: 'auth_failure' } }));
};

const origConsoleError = console.error.bind(console);
console.error = (...args: unknown[]) => {
  origConsoleError(...args);
  const text = args
    .map((a) => (typeof a === 'string' ? a : a instanceof Error ? a.message : ''))
    .join(' ');
  if (/OverQuotaMapError|QuotaExceededError|Google Maps JavaScript API error/i.test(text)) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded', { detail: { reason: 'quota_exceeded', message: text } }));
  }
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
