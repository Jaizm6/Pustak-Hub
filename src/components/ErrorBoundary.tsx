import React from 'react';
import { collectDiagnosticsSummary, getActiveScreenName } from '../utils/diagnosticsCapture';
import {
  formatDiagnosticsReport,
  getLogs,
  logger,
  redactDiagnosticString,
} from '../utils/logger';
import {
  getLatestSafetySnapshot,
  restoreFromLatestSafetySnapshot,
  type SafetySnapshotSummary,
} from '../utils/storage';

export interface ErrorBoundaryProps {
  children: React.ReactNode;
  screenName: string;
  variant?: 'fullscreen' | 'panel';
  onClose?: () => void;
  onRestoredSnapshot?: () => void;
}

const MAX_RAPID_RETRIES = 2;
const RAPID_RETRY_WINDOW_MS = 5000;

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  copied: boolean;
  confirmingRestore: boolean;
  isRestoring: boolean;
  restoreError: string | null;
  snapshotInfo: SafetySnapshotSummary | null;
  retryKey: number;
  rapidRetryCount: number;
  lastRetryAt: number;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      message: '',
      copied: false,
      confirmingRestore: false,
      isRestoring: false,
      restoreError: null,
      snapshotInfo: null,
      retryKey: 0,
      rapidRetryCount: 0,
      lastRetryAt: 0,
    };
  }

  static getDerivedStateFromError(error: Error): Partial<ErrorBoundaryState> {
    return {
      hasError: true,
      message: redactDiagnosticString(error?.message || 'Unexpected rendering error', 180),
      copied: false,
      confirmingRestore: false,
      restoreError: null,
    };
  }

  componentDidCatch(error: Error): void {
    const activeScreen = this.props.screenName || getActiveScreenName();
    logger.error('ui', 'UI_RENDER_CRASH', error?.message || 'Render error', {
      activeScreen,
    });
    void getLatestSafetySnapshot()
      .then((snap) => {
        if (snap && this.state.hasError) {
          this.setState({ snapshotInfo: snap });
        }
      })
      .catch(() => {});
  }

  private handleTryAgain = () => {
    const now = Date.now();
    const isRapid = this.state.lastRetryAt > 0 && now - this.state.lastRetryAt < RAPID_RETRY_WINDOW_MS;
    const nextRapidCount = isRapid ? this.state.rapidRetryCount + 1 : 1;
    if (nextRapidCount > MAX_RAPID_RETRIES) return;
    this.setState((prev) => ({
      hasError: false,
      message: '',
      copied: false,
      confirmingRestore: false,
      restoreError: null,
      retryKey: prev.retryKey + 1,
      rapidRetryCount: nextRapidCount,
      lastRetryAt: now,
    }));
  };

  private handleReload = () => {
    window.location.reload();
  };

  private handleCopyReport = async () => {
    try {
      const summary = await collectDiagnosticsSummary();
      const text = formatDiagnosticsReport(summary, getLogs());
      await navigator.clipboard.writeText(text);
      this.setState({ copied: true });
    } catch {
      this.setState({ copied: false });
    }
  };

  private handleOpenRestoreConfirm = async () => {
    this.setState({ restoreError: null, confirmingRestore: true });
    try {
      const snap = await getLatestSafetySnapshot();
      this.setState({ snapshotInfo: snap });
    } catch {}
  };

  private handleConfirmRestore = async () => {
    this.setState({ isRestoring: true, restoreError: null });
    try {
      await restoreFromLatestSafetySnapshot();
      this.props.onRestoredSnapshot?.();
      window.location.reload();
    } catch (err) {
      this.setState({
        isRestoring: false,
        restoreError: redactDiagnosticString(
          err instanceof Error ? err.message : 'Restore failed',
          140
        ),
      });
    }
  };

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
    }

    const canRetry =
      this.state.rapidRetryCount < MAX_RAPID_RETRIES ||
      Date.now() - this.state.lastRetryAt >= RAPID_RETRY_WINDOW_MS;

    const isFullscreen = this.props.variant !== 'panel';
    const wrapperClass = isFullscreen
      ? 'fixed inset-0 z-[120] flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-5'
      : 'w-full min-h-[260px] flex items-center justify-center bg-[var(--bg)] text-[var(--text)] p-5';

    return (
      <div role="alert" className={wrapperClass}>
        <div className="max-w-md w-full rounded-[24px] bg-[var(--surface)] border border-[var(--border)] p-6 space-y-4 shadow-lg">
          <div className="space-y-1.5 text-center">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-400">
              Screen Recovery · {this.props.screenName}
            </p>
            <h2 className="font-serif-title text-lg font-bold text-[var(--text)]">
              Something went wrong
            </h2>
            <p className="text-xs text-[var(--text3)] leading-relaxed break-words">
              {this.state.message || 'An unexpected error interrupted this screen.'}
            </p>
            {!canRetry && (
              <p className="text-[11px] text-amber-400 pt-1">
                Repeated crashes detected — please use Reload or Restore snapshot instead.
              </p>
            )}
          </div>

          {this.state.restoreError && (
            <p className="text-xs text-rose-400 bg-rose-500/10 border border-rose-500/25 rounded-xl px-3 py-2 text-center">
              {this.state.restoreError}
            </p>
          )}

          {this.state.confirmingRestore ? (
            <div className="p-3.5 rounded-2xl bg-[var(--surface2)] border border-[var(--border)] space-y-2.5 text-left">
              <p className="text-xs text-[var(--text)] leading-relaxed">
                {this.state.snapshotInfo
                  ? `Restore latest safety snapshot from ${new Date(this.state.snapshotInfo.savedAt).toLocaleString()} (${this.state.snapshotInfo.booksCount} books)? A backup of current state is saved first.`
                  : 'No local safety snapshot was found yet.'}
              </p>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!this.state.snapshotInfo || this.state.isRestoring}
                  onClick={this.handleConfirmRestore}
                  className="flex-1 h-9 px-3 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer disabled:opacity-45"
                >
                  {this.state.isRestoring ? 'Restoring…' : 'Confirm Restore'}
                </button>
                <button
                  type="button"
                  disabled={this.state.isRestoring}
                  onClick={() => this.setState({ confirmingRestore: false })}
                  className="h-9 px-3.5 rounded-full bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {canRetry && (
                <button
                  type="button"
                  onClick={this.handleTryAgain}
                  className="px-4 py-2 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer"
                >
                  Try again
                </button>
              )}
              <button
                type="button"
                onClick={this.handleReload}
                className={`px-4 py-2 rounded-full text-xs cursor-pointer ${
                  canRetry
                    ? 'bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-semibold'
                    : 'bg-[var(--amber)] text-[var(--amber-contrast)] font-bold'
                }`}
              >
                Reload
              </button>
              <button
                type="button"
                onClick={this.handleCopyReport}
                className="px-4 py-2 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold cursor-pointer"
              >
                {this.state.copied ? 'Report Copied' : 'Copy report'}
              </button>
              <button
                type="button"
                onClick={this.handleOpenRestoreConfirm}
                className="px-4 py-2 rounded-full bg-[var(--surface2)] border border-[var(--border)] text-[var(--text2)] text-xs font-semibold cursor-pointer"
              >
                Restore snapshot
              </button>
              {this.props.onClose && (
                <button
                  type="button"
                  onClick={() => {
                    this.setState((prev) => ({ hasError: false, message: '', retryKey: prev.retryKey + 1 }));
                    this.props.onClose?.();
                  }}
                  className="px-3.5 py-2 rounded-full text-xs font-semibold text-[var(--text3)] hover:text-[var(--text)] cursor-pointer"
                >
                  Close
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }
}
