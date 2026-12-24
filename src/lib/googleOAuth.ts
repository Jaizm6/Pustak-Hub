// Direct Google Identity Services (Web) & @capgo/capacitor-social-login (Android) OAuth helper.
// Scope is strictly limited to `drive.appdata` (plus openid/email/profile).
// Access tokens are kept IN MEMORY ONLY (never persisted to plain localStorage).

import { logger } from '../utils/logger';
import {
  createGoogleTokenManager,
  GOOGLE_RECONNECT_REQUIRED_ERROR,
  isGoogleAuth401Error,
  isTokenExpiringSoon,
  stripAccessTokenFields,
} from './googleTokenManager';

export { GOOGLE_RECONNECT_REQUIRED_ERROR, isGoogleAuth401Error, isTokenExpiringSoon };

const DEFAULT_WEB_CLIENT_ID =
  '186538000540-rc0crgf3qm9jii9h3df3q9bvj49c4e4g.apps.googleusercontent.com';
const DEFAULT_ANDROID_CLIENT_ID =
  '186538000540-hi2qjq4coduoo70g3pl2fnjriln3p4gb.apps.googleusercontent.com';

export const GOOGLE_WEB_CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || DEFAULT_WEB_CLIENT_ID;

export const GOOGLE_ANDROID_CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_ANDROID_CLIENT_ID || DEFAULT_ANDROID_CLIENT_ID;

export const GOOGLE_DRIVE_APPDATA_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const GOOGLE_OAUTH_SCOPES: readonly string[] = [
  'profile',
  'email',
  GOOGLE_DRIVE_APPDATA_SCOPE,
];

export const GOOGLE_SESSION_KEY = 'pustak_google_session_v1';
const DEFAULT_ACCESS_TOKEN_TTL_MS = 50 * 60 * 1000;

export interface GoogleUserProfileMeta {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  expiresAt: number;
  scopes: string[];
  needsReconnect?: boolean;
}

export interface GoogleUserSession extends GoogleUserProfileMeta {
  /** In-memory only. Never written to localStorage. */
  accessToken: string;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            prompt?: string;
            hint?: string;
            callback: (response: {
              access_token?: string;
              expires_in?: number;
              scope?: string;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string; hint?: string }) => void;
          };
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
    };
  }
}

let socialLoginInitialized = false;
let lastReconnectReason: string | null = null;

function dispatchSessionUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('pustak-google-session-updated'));
  }
}

function dispatchReconnectNeeded(reason: string): void {
  lastReconnectReason = reason;
  logger.warn('sync', 'GDRIVE_TOKEN_REFRESH_FAIL', 'Google sign-in needs reconnection', {
    platform: isNativeCapacitorAndroid() ? 'android' : 'web',
  });
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('pustak-google-reconnect-needed', {
        detail: { reason },
      })
    );
  }
  dispatchSessionUpdated();
}

export function isNativeCapacitorAndroid(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return Boolean(
      window.Capacitor?.isNativePlatform?.() &&
        window.Capacitor?.getPlatform?.() === 'android'
    );
  } catch {
    return false;
  }
}

export function getActiveGoogleClientId(): string {
  return isNativeCapacitorAndroid() ? GOOGLE_ANDROID_CLIENT_ID : GOOGLE_WEB_CLIENT_ID;
}

export function getCurrentOrigin(): string {
  if (typeof window === 'undefined' || !window.location?.origin) return '';
  return window.location.origin;
}

/**
 * Maps Google OAuth error codes/messages to short, plain-English guidance.
 * Never echoes raw tokens, headers, or secret values.
 */
export function mapGoogleAuthError(err: unknown): string {
  const raw =
    typeof err === 'string'
      ? err
      : err && typeof err === 'object'
        ? [
            (err as { error?: unknown }).error,
            (err as { code?: unknown }).code,
            (err as { type?: unknown }).type,
            (err as { message?: unknown }).message,
          ]
            .filter((v): v is string => typeof v === 'string')
            .join(' ')
        : '';
  const lower = raw.toLowerCase();

  if (lower.includes('invalid_client') || lower.includes('deleted_client')) {
    return 'Invalid Google OAuth client. Check your Web client ID in Google Cloud and confirm it is enabled.';
  }
  if (lower.includes('origin_mismatch') || lower.includes('redirect_uri_mismatch') || lower.includes('no registered origin')) {
    return 'This origin is not registered in Google Cloud. Add it to Authorized JavaScript origins (see Sign-in help below).';
  }
  if (lower.includes('access_denied')) {
    return 'Google blocked access. Add your Google account as a test user or publish the OAuth consent screen.';
  }
  if (
    lower.includes('popup_closed') ||
    lower.includes('popup closed') ||
    lower.includes('popup_failed_to_open') ||
    lower.includes('cancelled') ||
    lower.includes('canceled')
  ) {
    return 'Google sign-in popup was closed or blocked. Allow popups and try again.';
  }
  if (err instanceof Error && err.message.trim()) {
    // Avoid exposing bearer tokens or long payloads if ever present
    return err.message.includes('ya29.') ? 'Google sign-in failed. Please try again.' : err.message;
  }
  return 'Google sign-in failed. Open Sign-in help below to check your setup.';
}

function parseAccessTokenExpiresAt(rawExpires?: string): number {
  if (rawExpires) {
    const parsed = Date.parse(rawExpires);
    if (Number.isFinite(parsed) && parsed > Date.now()) {
      return parsed;
    }
  }
  return Date.now() + DEFAULT_ACCESS_TOKEN_TTL_MS;
}

async function ensureSocialLoginInitialized(): Promise<typeof import('@capgo/capacitor-social-login').SocialLogin> {
  const { SocialLogin } = await import('@capgo/capacitor-social-login');
  if (!socialLoginInitialized) {
    await SocialLogin.initialize({
      google: {
        // Server/Web client ID is required for Android Credential Manager & AuthorizationClient
        webClientId: GOOGLE_WEB_CLIENT_ID,
        mode: 'online',
      },
    });
    socialLoginInitialized = true;
  }
  return SocialLogin;
}

async function performNativeAndroidGoogleLogin(options?: {
  silent?: boolean;
}): Promise<{
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  accessToken: string;
  expiresAt: number;
  scopes: string[];
}> {
  const SocialLogin = await ensureSocialLoginInitialized();
  const silent = Boolean(options?.silent);

  const loginResult = await SocialLogin.login({
    provider: 'google',
    options: {
      scopes: [...GOOGLE_OAUTH_SCOPES],
      // Only use options supported by @capgo/capacitor-social-login@6.0.1 Android plugin
      ...(silent
        ? ({ filterByAuthorizedAccounts: true, autoSelectEnabled: true } as Record<string, unknown>)
        : {}),
    },
  });

  if (loginResult.provider !== 'google') {
    throw new Error('Unexpected social login provider response.');
  }
  const result = loginResult.result;
  if (result.responseType !== 'online' || !result.accessToken?.token) {
    throw new Error('Google Sign-In did not return an access token for drive.appdata.');
  }

  const profile = result.profile;
  const accessToken = result.accessToken.token;
  const expiresAt = parseAccessTokenExpiresAt(result.accessToken.expires);

  return {
    uid: profile?.id || profile?.email || 'android_google_user',
    email: profile?.email || 'Google Account',
    displayName: profile?.name || profile?.givenName || profile?.email || 'Pustak Hub Reader',
    photoURL: profile?.imageUrl || null,
    accessToken,
    expiresAt,
    scopes: result.accessToken.permissions?.length
      ? result.accessToken.permissions
      : [...GOOGLE_OAUTH_SCOPES],
  };
}

async function ensureGisLoaded(timeoutMs = 8000): Promise<void> {
  if (window.google?.accounts?.oauth2) return;

  const existingScript = document.querySelector<HTMLScriptElement>(
    'script[src*="accounts.google.com/gsi/client"]'
  );
  if (!existingScript) {
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);
  }

  const start = Date.now();
  while (!window.google?.accounts?.oauth2) {
    if (Date.now() - start > timeoutMs) {
      throw new Error(
        'Google Identity Services could not load. Check your network connection and allowed origin.'
      );
    }
    await new Promise((r) => setTimeout(r, 120));
  }
}

async function requestWebGisToken(options?: {
  prompt?: 'consent' | 'select_account' | '';
  hint?: string;
  timeoutMs?: number;
}): Promise<{ accessToken: string; expiresAt: number; scopes: string[] }> {
  if (!GOOGLE_WEB_CLIENT_ID) {
    throw new Error('Missing VITE_GOOGLE_WEB_CLIENT_ID environment variable.');
  }
  await ensureGisLoaded();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services OAuth2 client unavailable.');
  }

  const scopes = ['openid', ...GOOGLE_OAUTH_SCOPES];
  const prompt = options?.prompt ?? 'select_account';
  const timeoutMs = options?.timeoutMs ?? 60_000;

  return new Promise<{ accessToken: string; expiresAt: number; scopes: string[] }>(
    (resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        reject(new Error('Google authorization timed out.'));
      }, timeoutMs);

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        fn();
      };

      const client = oauth2.initTokenClient({
        client_id: GOOGLE_WEB_CLIENT_ID,
        scope: scopes.join(' '),
        prompt,
        ...(options?.hint ? { hint: options.hint } : {}),
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            finish(() =>
              reject(
                new Error(
                  resp.error_description || resp.error || 'Google OAuth authorization was cancelled.'
                )
              )
            );
            return;
          }
          const expiresInSec = Number(resp.expires_in) || 3300;
          finish(() =>
            resolve({
              accessToken: resp.access_token!,
              expiresAt: Date.now() + Math.max(600, expiresInSec - 120) * 1000,
              scopes: resp.scope ? resp.scope.split(/\s+/).filter(Boolean) : scopes,
            })
          );
        },
        error_callback: (err) => {
          finish(() =>
            reject(new Error(err?.message || err?.type || 'Google OAuth popup closed or blocked.'))
          );
        },
      });
      client.requestAccessToken({
        prompt,
        ...(options?.hint ? { hint: options.hint } : {}),
      });
    }
  );
}

async function fetchGoogleUserProfile(accessToken: string): Promise<{
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
}> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    return {
      uid: 'google_user',
      email: 'Google Account',
      displayName: 'Pustak Hub Reader',
      photoURL: null,
    };
  }
  const info = await res.json();
  return {
    uid: info.sub || info.email || 'google_user',
    email: info.email || 'Google Account',
    displayName: info.name || info.given_name || info.email || 'Pustak Hub Reader',
    photoURL: info.picture || null,
  };
}

function readStoredProfileMeta(): GoogleUserProfileMeta | null {
  try {
    const raw = localStorage.getItem(GOOGLE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return null;

    // Immediately scrub any legacy plaintext accessToken from localStorage
    const { hadToken, ...clean } = stripAccessTokenFields(parsed);
    if (hadToken) {
      localStorage.setItem(GOOGLE_SESSION_KEY, JSON.stringify(clean));
    }

    const email = typeof clean.email === 'string' ? clean.email : '';
    if (!email) return null;

    return {
      uid: typeof clean.uid === 'string' ? clean.uid : email,
      email,
      displayName: typeof clean.displayName === 'string' ? clean.displayName : email,
      photoURL: typeof clean.photoURL === 'string' ? clean.photoURL : null,
      expiresAt: typeof clean.expiresAt === 'number' ? clean.expiresAt : 0,
      scopes: Array.isArray(clean.scopes)
        ? clean.scopes.filter((s): s is string => typeof s === 'string')
        : [...GOOGLE_OAUTH_SCOPES],
      needsReconnect: Boolean(clean.needsReconnect),
    };
  } catch {
    return null;
  }
}

function saveStoredProfileMeta(meta: GoogleUserProfileMeta | null): void {
  try {
    if (!meta) {
      localStorage.removeItem(GOOGLE_SESSION_KEY);
    } else {
      // Explicitly omit accessToken/refreshToken — profile metadata only
      const safeMeta: GoogleUserProfileMeta = {
        uid: meta.uid,
        email: meta.email,
        displayName: meta.displayName,
        photoURL: meta.photoURL,
        expiresAt: meta.expiresAt,
        scopes: meta.scopes,
        ...(meta.needsReconnect ? { needsReconnect: true } : {}),
      };
      localStorage.setItem(GOOGLE_SESSION_KEY, JSON.stringify(safeMeta));
    }
    dispatchSessionUpdated();
  } catch {}
}

async function silentRefreshGoogleToken(): Promise<{ accessToken: string; expiresAt: number }> {
  const meta = readStoredProfileMeta();
  if (!meta) {
    throw new Error('No connected Google account.');
  }

  if (isNativeCapacitorAndroid()) {
    const refreshed = await performNativeAndroidGoogleLogin({ silent: true });
    saveStoredProfileMeta({
      uid: refreshed.uid,
      email: refreshed.email,
      displayName: refreshed.displayName,
      photoURL: refreshed.photoURL,
      expiresAt: refreshed.expiresAt,
      scopes: refreshed.scopes,
      needsReconnect: false,
    });
    return { accessToken: refreshed.accessToken, expiresAt: refreshed.expiresAt };
  }

  // Web GIS silent refresh attempt (short timeout because browsers may block popups when non-interactive)
  const refreshed = await requestWebGisToken({
    prompt: '',
    hint: meta.email && meta.email !== 'Google Account' ? meta.email : undefined,
    timeoutMs: 8000,
  });
  saveStoredProfileMeta({
    ...meta,
    expiresAt: refreshed.expiresAt,
    scopes: refreshed.scopes,
    needsReconnect: false,
  });
  return { accessToken: refreshed.accessToken, expiresAt: refreshed.expiresAt };
}

export const googleTokenManager = createGoogleTokenManager({
  refresher: silentRefreshGoogleToken,
  onReconnectRequired: (reason) => {
    const meta = readStoredProfileMeta();
    if (meta) {
      saveStoredProfileMeta({ ...meta, expiresAt: 0, needsReconnect: true });
    }
    dispatchReconnectNeeded(reason);
  },
  onTokenRefreshed: () => {
    lastReconnectReason = null;
    logger.info('sync', 'GDRIVE_TOKEN_REFRESH_OK', 'Google Drive session refreshed', {
      platform: isNativeCapacitorAndroid() ? 'android' : 'web',
    });
    dispatchSessionUpdated();
  },
});

export function getGoogleNeedsReconnect(): { needed: boolean; reason: string | null } {
  const state = googleTokenManager.getState();
  const meta = readStoredProfileMeta();
  const needed = Boolean(state.needsReconnect || meta?.needsReconnect);
  return {
    needed,
    reason: needed ? lastReconnectReason || state.lastRefreshFailureReason || 'Your Google Drive session expired.' : null,
  };
}

export function loadStoredGoogleSession(): GoogleUserSession | null {
  const meta = readStoredProfileMeta();
  if (!meta) return null;
  const mem = googleTokenManager.getState();
  return {
    ...meta,
    accessToken: mem.accessToken || '',
    expiresAt: mem.expiresAt || meta.expiresAt,
    needsReconnect: Boolean(mem.needsReconnect || meta.needsReconnect),
  };
}

export function saveStoredGoogleSession(session: GoogleUserSession | null): void {
  if (!session) {
    lastReconnectReason = null;
    googleTokenManager.clear();
    saveStoredProfileMeta(null);
    return;
  }
  lastReconnectReason = null;
  if (session.accessToken) {
    googleTokenManager.setToken(session.accessToken, session.expiresAt);
  }
  saveStoredProfileMeta({
    uid: session.uid,
    email: session.email,
    displayName: session.displayName,
    photoURL: session.photoURL,
    expiresAt: session.expiresAt,
    scopes: session.scopes,
    needsReconnect: false,
  });
}

export async function getValidGoogleAccessToken(options?: { forceRefresh?: boolean }): Promise<string> {
  return googleTokenManager.getValidAccessToken(options);
}

export async function executeWithGoogleAuthRetry<T>(
  fn: (accessToken: string) => Promise<T>
): Promise<T> {
  return googleTokenManager.executeWithAuthRetry(fn);
}

export async function signInWithGoogleOAuth(options?: {
  includeDriveAppData?: boolean;
  prompt?: 'consent' | 'select_account' | '';
}): Promise<GoogleUserSession> {
  // Always keep Google Drive scope strictly limited to drive.appdata
  const requestedScopes =
    options?.includeDriveAppData === false
      ? ['profile', 'email']
      : [...GOOGLE_OAUTH_SCOPES];

  // Android Native Capacitor (@capgo/capacitor-social-login@6.0.1) path
  if (isNativeCapacitorAndroid()) {
    try {
      const nativeRes = await performNativeAndroidGoogleLogin({ silent: false });
      const session: GoogleUserSession = {
        ...nativeRes,
        scopes: nativeRes.scopes.length > 0 ? nativeRes.scopes : requestedScopes,
        needsReconnect: false,
      };
      saveStoredGoogleSession(session);
      logger.info('sync', 'GDRIVE_SIGNIN_OK', 'Google Drive connected on Android', {
        platform: 'android',
      });
      return session;
    } catch (err: unknown) {
      logger.warn('sync', 'GDRIVE_SIGNIN_FAIL', 'Android Google Sign-In failed', {
        platform: 'android',
      });
      throw new Error(mapGoogleAuthError(err));
    }
  }

  // Web Google Identity Services (GIS) OAuth2 Token Client flow
  try {
    const tokenResult = await requestWebGisToken({
      prompt: options?.prompt ?? 'select_account',
    });
    const profile = await fetchGoogleUserProfile(tokenResult.accessToken);
    const session: GoogleUserSession = {
      uid: profile.uid,
      email: profile.email,
      displayName: profile.displayName,
      photoURL: profile.photoURL,
      accessToken: tokenResult.accessToken,
      expiresAt: tokenResult.expiresAt,
      scopes: tokenResult.scopes,
      needsReconnect: false,
    };
    saveStoredGoogleSession(session);
    logger.info('sync', 'GDRIVE_SIGNIN_OK', 'Google Drive connected on web', {
      platform: 'web',
    });
    return session;
  } catch (err: unknown) {
    logger.warn('sync', 'GDRIVE_SIGNIN_FAIL', 'Web Google Sign-In failed', {
      platform: 'web',
    });
    throw new Error(mapGoogleAuthError(err));
  }
}

export async function signOutGoogleSession(): Promise<void> {
  const memToken = googleTokenManager.getState().accessToken;
  try {
    if (isNativeCapacitorAndroid()) {
      const SocialLogin = await ensureSocialLoginInitialized();
      await SocialLogin.logout({ provider: 'google' });
    } else if (memToken && window.google?.accounts?.oauth2?.revoke) {
      await new Promise<void>((resolve) => {
        window.google!.accounts!.oauth2!.revoke(memToken, () => resolve());
      });
    }
  } catch {}
  saveStoredGoogleSession(null);
}
