/**
 * In-memory Google OAuth access-token manager.
 *
 * Security design:
 * - Access tokens live strictly in memory (never written to plain localStorage).
 * - Automatically refreshes before expiry (default 5-minute safety buffer).
 * - Retries a Google Drive API call once on HTTP 401 after refreshing.
 * - Deduplicates concurrent refresh attempts (single-flight).
 * - Never swallows refresh failures: marks `needsReconnect` and notifies listeners
 *   so the UI shows an explicit "Reconnect Google" prompt.
 */

export const DEFAULT_TOKEN_EXPIRY_BUFFER_MS = 5 * 60 * 1000;
export const GOOGLE_RECONNECT_REQUIRED_ERROR = 'GOOGLE_RECONNECT_REQUIRED';

export interface InMemoryTokenState {
  accessToken: string | null;
  expiresAt: number;
  needsReconnect: boolean;
  lastRefreshFailureReason: string | null;
}

export interface RefreshTokenOutcome {
  accessToken: string;
  expiresAt: number;
}

export interface GoogleTokenManagerOptions {
  bufferMs?: number;
  now?: () => number;
  refresher: () => Promise<RefreshTokenOutcome>;
  onReconnectRequired?: (reason: string) => void;
  onTokenRefreshed?: (token: RefreshTokenOutcome) => void;
}

export function isTokenExpiringSoon(
  expiresAt: number,
  nowMs: number = Date.now(),
  bufferMs: number = DEFAULT_TOKEN_EXPIRY_BUFFER_MS
): boolean {
  if (!Number.isFinite(expiresAt) || expiresAt <= 0) return true;
  return nowMs + Math.max(0, bufferMs) >= expiresAt;
}

export function isGoogleAuth401Error(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const maybe = err as { status?: unknown; statusCode?: unknown; message?: unknown };
  if (maybe.status === 401 || maybe.statusCode === 401) return true;
  const msg = typeof maybe.message === 'string' ? maybe.message : '';
  return /\b401\b|unauthorized|session expired|invalid credentials/i.test(msg);
}

/**
 * Strips access tokens from any persisted JSON object so legacy tokens stored
 * in localStorage are never kept or re-saved.
 */
export function stripAccessTokenFields<T extends Record<string, unknown>>(obj: T): Omit<T, 'accessToken' | 'gdriveAccessToken' | 'refreshToken'> & { hadToken: boolean } {
  const clone: Record<string, unknown> = { ...obj };
  let hadToken = false;
  for (const key of ['accessToken', 'gdriveAccessToken', 'refreshToken']) {
    if (key in clone && clone[key] !== undefined && clone[key] !== null && clone[key] !== '') {
      hadToken = true;
    }
    delete clone[key];
  }
  return {
    ...(clone as Omit<T, 'accessToken' | 'gdriveAccessToken' | 'refreshToken'>),
    hadToken,
  };
}

export interface GoogleTokenManager {
  getState(): InMemoryTokenState;
  setToken(token: string, expiresAt: number): void;
  clear(): void;
  markReconnectRequired(reason: string): void;
  getValidAccessToken(options?: { forceRefresh?: boolean }): Promise<string>;
  executeWithAuthRetry<T>(fn: (accessToken: string) => Promise<T>): Promise<T>;
}

export function createGoogleTokenManager(options: GoogleTokenManagerOptions): GoogleTokenManager {
  const bufferMs = options.bufferMs ?? DEFAULT_TOKEN_EXPIRY_BUFFER_MS;
  const now = options.now ?? (() => Date.now());

  let state: InMemoryTokenState = {
    accessToken: null,
    expiresAt: 0,
    needsReconnect: false,
    lastRefreshFailureReason: null,
  };
  let inflightRefresh: Promise<string> | null = null;

  const markReconnectRequired = (reason: string) => {
    const safeReason = (reason || 'Google session expired').slice(0, 160);
    state = {
      accessToken: null,
      expiresAt: 0,
      needsReconnect: true,
      lastRefreshFailureReason: safeReason,
    };
    options.onReconnectRequired?.(safeReason);
  };

  const refreshSingleFlight = async (): Promise<string> => {
    if (inflightRefresh) return inflightRefresh;

    inflightRefresh = (async () => {
      try {
        const refreshed = await options.refresher();
        if (!refreshed?.accessToken || !Number.isFinite(refreshed.expiresAt)) {
          throw new Error('Refresh returned no valid access token.');
        }
        state = {
          accessToken: refreshed.accessToken,
          expiresAt: refreshed.expiresAt,
          needsReconnect: false,
          lastRefreshFailureReason: null,
        };
        options.onTokenRefreshed?.(refreshed);
        return refreshed.accessToken;
      } catch (err) {
        const reason =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to refresh Google sign-in silently.';
        markReconnectRequired(reason);
        const wrapped = new Error(GOOGLE_RECONNECT_REQUIRED_ERROR);
        (wrapped as Error & { cause?: unknown }).cause = err;
        throw wrapped;
      } finally {
        inflightRefresh = null;
      }
    })();

    return inflightRefresh;
  };

  const getValidAccessToken = async (opts?: { forceRefresh?: boolean }): Promise<string> => {
    const force = Boolean(opts?.forceRefresh);
    if (
      !force &&
      state.accessToken &&
      !state.needsReconnect &&
      !isTokenExpiringSoon(state.expiresAt, now(), bufferMs)
    ) {
      return state.accessToken;
    }
    return refreshSingleFlight();
  };

  const executeWithAuthRetry = async <T>(fn: (accessToken: string) => Promise<T>): Promise<T> => {
    const token = await getValidAccessToken();
    try {
      return await fn(token);
    } catch (err) {
      if (!isGoogleAuth401Error(err)) {
        throw err;
      }
      // Refresh once and retry the original operation with the new access token
      const refreshedToken = await getValidAccessToken({ forceRefresh: true });
      try {
        return await fn(refreshedToken);
      } catch (retryErr) {
        if (isGoogleAuth401Error(retryErr)) {
          markReconnectRequired('Google Drive rejected the refreshed token (HTTP 401).');
          throw new Error(GOOGLE_RECONNECT_REQUIRED_ERROR);
        }
        throw retryErr;
      }
    }
  };

  return {
    getState: () => ({ ...state }),
    setToken: (token: string, expiresAt: number) => {
      state = {
        accessToken: token || null,
        expiresAt: Number.isFinite(expiresAt) ? expiresAt : 0,
        needsReconnect: false,
        lastRefreshFailureReason: null,
      };
    },
    clear: () => {
      inflightRefresh = null;
      state = {
        accessToken: null,
        expiresAt: 0,
        needsReconnect: false,
        lastRefreshFailureReason: null,
      };
    },
    markReconnectRequired,
    getValidAccessToken,
    executeWithAuthRetry,
  };
}
