import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { initializeLibraryStorage } from './utils/storage';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Unexpected rendering error',
    };
  }

  componentDidCatch(error: Error) {
    console.error('Pushtak-Hub runtime error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-6">
          <div className="max-w-sm w-full rounded-[24px] bg-[var(--surface)] border border-[var(--border)] p-6 text-center space-y-4 shadow-lg">
            <h1 className="font-serif-title text-lg font-bold text-[var(--text)]">
              Something went wrong
            </h1>
            <p className="text-xs text-[var(--text3)] leading-relaxed break-words">
              {this.state.message}
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer"
              >
                Reload App
              </button>
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="px-4 py-2 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
              >
                Try Again
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function StorageBootGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    void initializeLibraryStorage()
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
  <AppErrorBoundary>
    <StorageBootGate>
      <App />
    </StorageBootGate>
  </AppErrorBoundary>
);
