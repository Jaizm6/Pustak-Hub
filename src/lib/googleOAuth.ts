// Direct Google Identity Services (Web) & Capacitor GoogleAuth (Android) OAuth helper
// Zero Firebase dependencies — connects directly to user-owned Google Cloud OAuth clients.

const DEFAULT_WEB_CLIENT_ID =
  '186538000540-rc0crgf3qm9jii9h3df3q9bvj49c4e4g.apps.googleusercontent.com';
const DEFAULT_ANDROID_CLIENT_ID =
  '186538000540-hi2qjq4coduoo70g3pl2fnjriln3p4gb.apps.googleusercontent.com';

export const GOOGLE_WEB_CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_WEB_CLIENT_ID || DEFAULT_WEB_CLIENT_ID;

export const GOOGLE_ANDROID_CLIENT_ID: string =
  import.meta.env.VITE_GOOGLE_ANDROID_CLIENT_ID || DEFAULT_ANDROID_CLIENT_ID;

export const GOOGLE_SESSION_KEY = 'pustak_google_session_v1';

export interface GoogleUserSession {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string | null;
  accessToken: string;
  expiresAt: number;
  scopes: string[];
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
            callback: (response: {
              access_token?: string;
              expires_in?: number;
              scope?: string;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type?: string; message?: string }) => void;
          }) => {
            requestAccessToken: (overrideConfig?: { prompt?: string }) => void;
          };
          revoke: (token: string, done?: () => void) => void;
        };
      };
    };
    Capacitor?: {
      isNativePlatform?: () => boolean;
      getPlatform?: () => string;
      Plugins?: {
        GoogleAuth?: {
          initialize?: (options?: Record<string, unknown>) => Promise<void>;
          signIn: () => Promise<{
            id?: string;
            email?: string;
            name?: string;
            givenName?: string;
            familyName?: string;
            imageUrl?: string;
            authentication?: {
              accessToken?: string;
              idToken?: string;
            };
          }>;
          signOut: () => Promise<void>;
          refresh?: () => Promise<{ accessToken?: string }>;
        };
      };
    };
  }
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

export function loadStoredGoogleSession(): GoogleUserSession | null {
  try {
    const raw = localStorage.getItem(GOOGLE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GoogleUserSession;
    if (!parsed?.email || !parsed?.accessToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveStoredGoogleSession(session: GoogleUserSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(GOOGLE_SESSION_KEY);
    } else {
      localStorage.setItem(GOOGLE_SESSION_KEY, JSON.stringify(session));
    }
    window.dispatchEvent(new CustomEvent('pustak-google-session-updated'));
  } catch {}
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
      displayName: 'Pushtak-Hub Reader',
      photoURL: null,
    };
  }
  const info = await res.json();
  return {
    uid: info.sub || info.email || 'google_user',
    email: info.email || 'Google Account',
    displayName: info.name || info.given_name || info.email || 'Pushtak-Hub Reader',
    photoURL: info.picture || null,
  };
}

export async function signInWithGoogleOAuth(options?: {
  includeDriveAppData?: boolean;
  includeDriveFile?: boolean;
  prompt?: 'consent' | 'select_account' | '';
}): Promise<GoogleUserSession> {
  const scopes = ['openid', 'email', 'profile'];
  if (options?.includeDriveAppData !== false) {
    scopes.push('https://www.googleapis.com/auth/drive.appdata');
  }
  if (options?.includeDriveFile) {
    scopes.push('https://www.googleapis.com/auth/drive.file');
  }

  // Android Native Capacitor GoogleAuth path
  const nativeGoogleAuth = window.Capacitor?.Plugins?.GoogleAuth;
  if (isNativeCapacitorAndroid() && nativeGoogleAuth) {
    try {
      if (typeof nativeGoogleAuth.initialize === 'function') {
        await nativeGoogleAuth.initialize({
          clientId: GOOGLE_WEB_CLIENT_ID,
          androidClientId: GOOGLE_ANDROID_CLIENT_ID,
          scopes,
          grantOfflineAccess: true,
        });
      }
      const res = await nativeGoogleAuth.signIn();
      const accessToken = res.authentication?.accessToken;
      if (!accessToken) {
        throw new Error('Capacitor Google Auth did not return an access token.');
      }
      const session: GoogleUserSession = {
        uid: res.id || res.email || 'android_google_user',
        email: res.email || 'Google Account',
        displayName: res.name || res.givenName || res.email || 'Pushtak-Hub Reader',
        photoURL: res.imageUrl || null,
        accessToken,
        expiresAt: Date.now() + 50 * 60 * 1000,
        scopes,
      };
      saveStoredGoogleSession(session);
      return session;
    } catch (err: any) {
      throw new Error(err?.message || 'Android Google Sign-In failed.');
    }
  }

  // Web Google Identity Services (GIS) OAuth2 Token Client flow
  const clientId = GOOGLE_WEB_CLIENT_ID;
  if (!clientId) {
    throw new Error('Missing VITE_GOOGLE_WEB_CLIENT_ID environment variable.');
  }

  await ensureGisLoaded();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) {
    throw new Error('Google Identity Services OAuth2 client unavailable.');
  }

  const tokenResult = await new Promise<{ accessToken: string; expiresIn: number; scope: string }>(
    (resolve, reject) => {
      const client = oauth2.initTokenClient({
        client_id: clientId,
        scope: scopes.join(' '),
        prompt: options?.prompt ?? 'select_account',
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                resp.error_description || resp.error || 'Google OAuth authorization was cancelled.'
              )
            );
            return;
          }
          resolve({
            accessToken: resp.access_token,
            expiresIn: Number(resp.expires_in) || 3300,
            scope: resp.scope || scopes.join(' '),
          });
        },
        error_callback: (err) => {
          reject(new Error(err?.message || err?.type || 'Google OAuth popup closed or blocked.'));
        },
      });
      client.requestAccessToken({ prompt: options?.prompt ?? 'select_account' });
    }
  );

  const profile = await fetchGoogleUserProfile(tokenResult.accessToken);
  const session: GoogleUserSession = {
    uid: profile.uid,
    email: profile.email,
    displayName: profile.displayName,
    photoURL: profile.photoURL,
    accessToken: tokenResult.accessToken,
    expiresAt: Date.now() + Math.max(600, tokenResult.expiresIn - 120) * 1000,
    scopes: tokenResult.scope.split(/\s+/).filter(Boolean),
  };
  saveStoredGoogleSession(session);
  return session;
}

export async function signOutGoogleSession(): Promise<void> {
  const existing = loadStoredGoogleSession();
  try {
    const nativeGoogleAuth = window.Capacitor?.Plugins?.GoogleAuth;
    if (isNativeCapacitorAndroid() && nativeGoogleAuth) {
      await nativeGoogleAuth.signOut();
    } else if (existing?.accessToken && window.google?.accounts?.oauth2?.revoke) {
      await new Promise<void>((resolve) => {
        window.google!.accounts!.oauth2!.revoke(existing.accessToken, () => resolve());
      });
    }
  } catch {}
  saveStoredGoogleSession(null);
}
