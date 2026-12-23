import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ErrorBoundary } from './components/ErrorBoundary';
import {
  installGlobalDiagnosticsCapture,
  recordAppStartup,
  setActiveScreenName,
} from './utils/diagnosticsCapture';
import { logger } from './utils/logger';
import { initializeLibraryStorage } from './utils/storage';
import { loadDashboardSettings, resolveStartupTarget } from './utils/dashboardSettings';
import { formatActiveScreenName } from './utils/bottomTabNav';
import { preloadDashboardView } from './utils/preloadChunks';

const BOOT_START_MS =
  typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : 0;

installGlobalDiagnosticsCapture();
void logger.load();

// Resolve start page once at module startup so activeScreen, APP_START, and preloading agree
const initialStartupTarget = resolveStartupTarget({
  settings: loadDashboardSettings(),
  search: typeof window !== 'undefined' ? window.location.search : '',
  hash: typeof window !== 'undefined' ? window.location.hash : '',
});
const initialActiveScreen = formatActiveScreenName(
  'library',
  initialStartupTarget.initialViewMode
);
setActiveScreenName(initialActiveScreen);

// Preload Dashboard chunk immediately in parallel with IndexedDB startup when starting on Dashboard
if (initialStartupTarget.startPage === 'dashboard') {
  void preloadDashboardView();
}

function StorageBootGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void initializeLibraryStorage()
      .then((res) => {
        const elapsed =
          typeof performance !== 'undefined' && typeof performance.now === 'function'
            ? performance.now() - BOOT_START_MS
            : 0;
        recordAppStartup(elapsed, res.backend, initialActiveScreen);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setReady(true);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!ready) {
    return (
      <div className="min-h-screen w-full flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-6">
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] shadow-sm">
          <span className="w-3.5 h-3.5 rounded-full border-2 border-[var(--amber)] border-t-transparent animate-spin" />
          <span>Preparing storage…</span>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary screenName="app-root" variant="fullscreen">
    <StorageBootGate>
      <App />
    </StorageBootGate>
  </ErrorBoundary>
);
