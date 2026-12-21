import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Copy,
  Download,
  Lightbulb,
  Play,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  APP_VERSION,
  clearDiagnosticLogs,
  DiagnosticLogEntry,
  DiagnosticsSummaryInput,
  exportDiagnosticsTextFile,
  formatDiagnosticsReport,
  getLogs,
  getSuggestedFixForCode,
  LogArea,
  logger,
  LogLevel,
  subscribeDiagnosticLogs,
} from '../utils/logger';
import { collectDiagnosticsSummary } from '../utils/diagnosticsCapture';
import {
  DiagnosticsSelfTestResult,
  runDiagnosticsSelfTest,
} from '../utils/diagnosticsHealth';
import { HealthCheckReport, runLibraryHealthCheck } from '../utils/libraryHealthCheck';
import {
  collectScrollDebugReport,
  formatScrollDebugReport,
  resetTouchPreventDefaultCounts,
  type ScrollDebugReport,
} from '../utils/scrollDebug';

interface DiagnosticsPanelProps {
  showToast: (msg: string) => void;
}

const LEVEL_OPTIONS: Array<{ value: LogLevel | 'all'; label: string }> = [
  { value: 'all', label: 'All levels' },
  { value: 'error', label: 'Error' },
  { value: 'warn', label: 'Warn' },
  { value: 'info', label: 'Info' },
  { value: 'debug', label: 'Debug' },
];

const AREA_OPTIONS: Array<{ value: LogArea | 'all'; label: string }> = [
  { value: 'all', label: 'All areas' },
  { value: 'storage', label: 'Storage' },
  { value: 'sync', label: 'Sync' },
  { value: 'migration', label: 'Migration' },
  { value: 'ui', label: 'UI' },
  { value: 'perf', label: 'Perf' },
  { value: 'network', label: 'Network' },
  { value: 'startup', label: 'Startup' },
];

function formatKbSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function levelBadgeClass(level: LogLevel): string {
  switch (level) {
    case 'error':
      return 'bg-rose-500/15 text-rose-400 border-rose-500/30';
    case 'warn':
      return 'bg-amber-500/15 text-amber-400 border-amber-500/30';
    case 'info':
      return 'bg-sky-500/15 text-sky-400 border-sky-500/30';
    default:
      return 'bg-[var(--surface2)] text-[var(--text3)] border-[var(--border)]';
  }
}

export const DiagnosticsPanel: React.FC<DiagnosticsPanelProps> = ({ showToast }) => {
  const [entries, setEntries] = useState<DiagnosticLogEntry[]>(() => getLogs());
  const [summary, setSummary] = useState<DiagnosticsSummaryInput | null>(null);
  const [levelFilter, setLevelFilter] = useState<LogLevel | 'all'>('all');
  const [areaFilter, setAreaFilter] = useState<LogArea | 'all'>('all');
  const [healthReport, setHealthReport] = useState<HealthCheckReport | null>(null);
  const [isRunningHealthCheck, setIsRunningHealthCheck] = useState(false);
  const [selfTestResult, setSelfTestResult] = useState<DiagnosticsSelfTestResult | null>(null);
  const [isRunningSelfTest, setIsRunningSelfTest] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [scrollReport, setScrollReport] = useState<ScrollDebugReport | null>(null);

  const refreshSummary = () => {
    void collectDiagnosticsSummary()
      .then((s) => setSummary(s))
      .catch(() => {});
  };

  useEffect(() => {
    let active = true;
    let summaryTimer: number | null = null;
    const scheduleSummaryRefresh = () => {
      if (summaryTimer !== null) return;
      summaryTimer = window.setTimeout(() => {
        summaryTimer = null;
        if (active) refreshSummary();
      }, 500);
    };

    void logger.load().then(() => {
      if (active) {
        setEntries(getLogs());
        refreshSummary();
      }
    });
    refreshSummary();

    const unsub = subscribeDiagnosticLogs(() => {
      if (!active) return;
      setEntries(getLogs());
      scheduleSummaryRefresh();
    });
    return () => {
      active = false;
      if (summaryTimer !== null) window.clearTimeout(summaryTimer);
      unsub();
    };
  }, []);

  const filteredEntries = useMemo(() => {
    return entries.filter((e) => {
      if (levelFilter !== 'all' && e.level !== levelFilter) return false;
      if (areaFilter !== 'all' && e.area !== areaFilter) return false;
      return true;
    });
  }, [entries, levelFilter, areaFilter]);

  const handleCopyReport = async () => {
    try {
      const currentSummary = summary || (await collectDiagnosticsSummary());
      const report = formatDiagnosticsReport(currentSummary, entries, healthReport?.text);
      await navigator.clipboard.writeText(report);
      showToast('Redacted diagnostics report copied to clipboard');
    } catch {
      showToast('Could not copy diagnostics report');
    }
  };

  const handleExportLogFile = async () => {
    try {
      const currentSummary = summary || (await collectDiagnosticsSummary());
      const report = formatDiagnosticsReport(currentSummary, entries, healthReport?.text);
      const dateStamp = new Date().toISOString().split('T')[0];
      exportDiagnosticsTextFile(`pustak_hub_diagnostics_${dateStamp}.txt`, report);
      showToast('Exported redacted diagnostics log (.txt)');
    } catch {
      showToast('Could not export diagnostics file');
    }
  };

  const handleClearLogs = async () => {
    setIsClearing(true);
    try {
      await clearDiagnosticLogs();
      setEntries([]);
      refreshSummary();
      showToast('Diagnostic logs cleared');
    } catch {
      showToast('Failed to clear logs');
    } finally {
      setIsClearing(false);
    }
  };

  const handleRunHealthCheck = async () => {
    setIsRunningHealthCheck(true);
    try {
      const report = await runLibraryHealthCheck();
      setHealthReport(report);
      showToast(
        report.failCount > 0
          ? `Health check: ${report.failCount} issue(s) found`
          : 'Health check completed cleanly'
      );
    } catch {
      showToast('Health check failed to complete');
    } finally {
      setIsRunningHealthCheck(false);
    }
  };

  const handleRunSelfTest = async () => {
    setIsRunningSelfTest(true);
    try {
      const res = await runDiagnosticsSelfTest();
      setSelfTestResult(res);
      showToast(
        res.failCount === 0
          ? `Self-test passed (${res.passCount}/${res.lines.length})`
          : `Self-test: ${res.passCount} PASS, ${res.failCount} FAIL`
      );
    } catch {
      showToast('Self-test could not complete');
    } finally {
      setIsRunningSelfTest(false);
    }
  };

  const persistedText =
    summary?.persisted === true
      ? 'yes'
      : summary?.persisted === false
        ? 'no'
        : 'unsupported';

  return (
    <div className="space-y-4">
      {/* Privacy note */}
      <div className="px-4 py-3 rounded-[20px] bg-emerald-500/10 border border-emerald-500/25 flex items-start gap-2.5 text-xs">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
        <p className="text-[var(--text2)] leading-relaxed">
          All logs stay strictly on this device and never leave automatically. Book titles, authors, notes, quotes, emails, tokens, keys, and URL queries are redacted.
        </p>
      </div>

      {/* Summary card */}
      <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text3)] flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-[var(--amber)]" />
            Runtime Summary
          </span>
          <span className="text-[11px] font-mono text-[var(--text3)]">v{summary?.appVersion || APP_VERSION}</span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Storage Backend</span>
            <span className="block font-bold text-xs text-[var(--text)] mt-0.5">
              {summary?.backend === 'indexeddb' ? 'IndexedDB' : 'localStorage'}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Library Size</span>
            <span className="block font-bold text-xs text-[var(--amber)] mt-0.5 tabular-nums">
              {summary ? `${formatKbSize(summary.libraryBytes)} (${summary.booksCount} books)` : '—'}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Persistent Storage</span>
            <span className="block font-bold text-xs text-[var(--text)] mt-0.5 capitalize">
              {persistedText}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Errors (Last 24h)</span>
            <span
              className={`block font-bold text-xs mt-0.5 tabular-nums ${
                (summary?.errorCount24h || 0) > 0 ? 'text-rose-400' : 'text-emerald-500'
              }`}
            >
              {summary?.errorCount24h ?? 0}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Long Tasks (&gt;50ms)</span>
            <span className="block font-bold text-xs text-[var(--text)] mt-0.5 tabular-nums">
              {summary?.longTaskCount ?? 0}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Log Buffer</span>
            <span className="block font-bold text-xs text-[var(--text)] mt-0.5 tabular-nums">
              {entries.length} / 500
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Main Chunk</span>
            <span className="block font-bold text-xs text-[var(--text)] mt-0.5 tabular-nums">
              {typeof summary?.mainChunkKb === 'number' ? `${summary.mainChunkKb.toFixed(1)} kB` : '—'}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">Startup Time</span>
            <span className="block font-bold text-xs text-[var(--text)] mt-0.5 tabular-nums">
              {typeof summary?.startupMs === 'number' ? `${Math.round(summary.startupMs)} ms` : '—'}
            </span>
          </div>
          <div className="p-2.5 rounded-2xl bg-[var(--bg)]">
            <span className="block text-[10.5px] text-[var(--text3)]">First Book Open</span>
            <span className="block font-bold text-xs text-[var(--text)] mt-0.5 tabular-nums">
              {typeof summary?.firstBookOpenMs === 'number' ? `${Math.round(summary.firstBookOpenMs)} ms` : '—'}
            </span>
          </div>
        </div>

        {/* Last sync per provider */}
        <div className="pt-2 border-t border-[var(--border)]/60 space-y-1.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--text3)]">
            Last Sync Per Provider
          </span>
          {summary && summary.lastSyncByProvider.length > 0 ? (
            <div className="space-y-1">
              {summary.lastSyncByProvider.map((p) => (
                <div
                  key={p.provider}
                  className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-xl bg-[var(--bg)]"
                >
                  <span className="font-semibold text-[var(--text)]">{p.provider}</span>
                  <span className="text-[11px] font-mono text-[var(--text3)] truncate">
                    {p.lastSyncedAt ? new Date(p.lastSyncedAt).toLocaleString() : 'never'}
                    {p.lastError ? ' · error' : ''}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text3)]">No sync providers connected yet.</p>
          )}
        </div>
      </div>

      {/* Action buttons */}
      <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 shadow-2xs">
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleCopyReport}
            className="m3-press h-9 px-3.5 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy report</span>
          </button>

          <button
            type="button"
            onClick={handleExportLogFile}
            className="m3-press h-9 px-3.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-sky-400" />
            <span>Export log file</span>
          </button>

          <button
            type="button"
            onClick={handleRunHealthCheck}
            disabled={isRunningHealthCheck}
            className="m3-press h-9 px-3.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
            <span>{isRunningHealthCheck ? 'Checking…' : 'Run health check'}</span>
          </button>

          <button
            type="button"
            onClick={handleRunSelfTest}
            disabled={isRunningSelfTest}
            className="m3-press h-9 px-3.5 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-3.5 h-3.5 text-[var(--amber)]" />
            <span>{isRunningSelfTest ? 'Testing…' : 'Run self-test'}</span>
          </button>

          <button
            type="button"
            onClick={handleClearLogs}
            disabled={isClearing || entries.length === 0}
            className="m3-press h-9 px-3.5 rounded-full bg-[var(--surface2)] hover:bg-rose-500/15 hover:text-rose-400 border border-[var(--border)] text-[var(--text2)] text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-45"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Clear log</span>
          </button>
        </div>

        {/* Self-test PASS/FAIL per line */}
        {selfTestResult && (
          <div className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--border)] space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-[var(--text)]">
              <span>Self-Test Results</span>
              <span className="font-mono text-[11px] text-[var(--text3)]">
                {selfTestResult.passCount} PASS · {selfTestResult.failCount} FAIL
              </span>
            </div>
            <div className="space-y-1.5">
              {selfTestResult.lines.map((line) => (
                <div
                  key={line.name}
                  className="flex items-center justify-between gap-2 text-xs py-1 border-b border-[var(--border)]/40 last:border-b-0"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[var(--text)]">{line.name}</span>
                    <span className="block text-[11px] text-[var(--text3)]">{line.detail}</span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shrink-0 inline-flex items-center gap-1 ${
                      line.status === 'PASS'
                        ? 'bg-emerald-500/15 text-emerald-500'
                        : 'bg-rose-500/15 text-rose-400'
                    }`}
                  >
                    {line.status === 'PASS' ? (
                      <CheckCircle2 className="w-3 h-3" />
                    ) : (
                      <XCircle className="w-3 h-3" />
                    )}
                    {line.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Health check output */}
        {healthReport && (
          <pre className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--border)] text-[11px] leading-relaxed font-mono text-[var(--text2)] whitespace-pre-wrap break-words max-h-56 overflow-y-auto select-all">
            {healthReport.text}
          </pre>
        )}
      </div>

      {/* Scroll debug (Side Panel ancestor chain + touch preventDefault counters) */}
      <div
        data-diagnostics-scroll-debug="true"
        className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 shadow-2xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text3)]">
              Scroll debug
            </h3>
            <p className="text-[11px] text-[var(--text3)]">
              Inspects the side panel and every ancestor up to body plus touch preventDefault counts.
            </p>
          </div>
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => {
                setScrollReport(collectScrollDebugReport(document));
              }}
              className="h-8 px-3 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] text-xs font-bold cursor-pointer"
            >
              Inspect Side Panel
            </button>
            <button
              type="button"
              onClick={() => {
                resetTouchPreventDefaultCounts();
                setScrollReport(collectScrollDebugReport(document));
                showToast('Reset touch preventDefault counters');
              }}
              className="h-8 px-3 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-xs font-semibold text-[var(--text)] cursor-pointer"
            >
              Reset
            </button>
            {scrollReport && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(formatScrollDebugReport(scrollReport));
                    showToast('Copied Scroll debug report');
                  } catch {
                    showToast('Could not copy report');
                  }
                }}
                className="h-8 px-2.5 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-xs font-semibold text-[var(--text2)] inline-flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                Copy
              </button>
            )}
          </div>
        </div>

        {scrollReport && (
          <pre className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--border)] text-[10.5px] leading-relaxed font-mono text-[var(--text2)] whitespace-pre-wrap break-all max-h-64 overflow-y-auto select-all">
            {formatScrollDebugReport(scrollReport)}
          </pre>
        )}
      </div>

      {/* Filterable Log List (no backdrop-filter, plain surfaces) */}
      <div className="rounded-[22px] bg-[var(--surface)] border border-[var(--border)] p-4 space-y-3 shadow-2xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text3)]">
            Event Log ({filteredEntries.length})
          </span>
          <div className="flex items-center gap-2">
            <select
              aria-label="Filter logs by level"
              value={levelFilter}
              onChange={(e) => setLevelFilter(e.target.value as LogLevel | 'all')}
              className="h-8 px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--text)] outline-none cursor-pointer"
            >
              {LEVEL_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter logs by area"
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value as LogArea | 'all')}
              className="h-8 px-2.5 rounded-xl bg-[var(--bg)] border border-[var(--border)] text-xs text-[var(--text)] outline-none cursor-pointer"
            >
              {AREA_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredEntries.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--text3)]">
            No diagnostic log entries match the current filters.
          </div>
        ) : (
          <div className="space-y-2 max-h-[380px] overflow-y-auto pr-0.5">
            {filteredEntries.map((entry) => {
              const suggestedFix =
                entry.level === 'error' || entry.level === 'warn'
                  ? getSuggestedFixForCode(entry.code)
                  : null;
              return (
                <div
                  key={entry.id}
                  className="p-3 rounded-2xl bg-[var(--bg)] border border-[var(--border)]/80 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`px-1.5 py-0.5 rounded-md border text-[10px] font-mono font-bold uppercase ${levelBadgeClass(
                          entry.level
                        )}`}
                      >
                        {entry.level}
                      </span>
                      <span className="text-[10.5px] font-mono font-semibold text-[var(--text3)] uppercase">
                        {entry.area}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-[var(--amber)] truncate">
                        {entry.code}
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono text-[var(--text3)] tabular-nums">
                      {new Date(entry.time).toLocaleString()}
                    </span>
                  </div>

                  <p className="text-xs text-[var(--text)] leading-relaxed break-words">
                    {entry.message}
                  </p>

                  {entry.details && (
                    <div className="text-[10.5px] font-mono text-[var(--text3)] break-all">
                      {Object.entries(entry.details)
                        .map(([k, v]) => `${k}=${String(v)}`)
                        .join(' · ')}
                    </div>
                  )}

                  {entry.level === 'error' && suggestedFix && (
                    <div className="mt-1 px-2.5 py-1.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-start gap-1.5 text-[11px] text-[var(--text2)]">
                      <Lightbulb className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>
                        <strong className="text-[var(--text)]">Suggested fix:</strong> {suggestedFix}
                      </span>
                    </div>
                  )}
                  {entry.level === 'warn' && suggestedFix && (
                    <div className="mt-1 px-2.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] flex items-start gap-1.5 text-[11px] text-[var(--text3)]">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                      <span>{suggestedFix}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
