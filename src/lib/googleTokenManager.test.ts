import { describe, expect, it, vi } from 'vitest';
import {
  createGoogleTokenManager,
  GOOGLE_RECONNECT_REQUIRED_ERROR,
  isGoogleAuth401Error,
  isTokenExpiringSoon,
  stripAccessTokenFields,
} from './googleTokenManager';

describe('googleTokenManager', () => {
  it('treats missing, zero, or soon-expiring tokens as expiring soon', () => {
    const now = 1_000_000;
    expect(isTokenExpiringSoon(0, now)).toBe(true);
    expect(isTokenExpiringSoon(NaN, now)).toBe(true);
    expect(isTokenExpiringSoon(now + 4 * 60_000, now, 5 * 60_000)).toBe(true);
    expect(isTokenExpiringSoon(now + 5 * 60_000, now, 5 * 60_000)).toBe(true);
    expect(isTokenExpiringSoon(now + 5 * 60_000 + 1, now, 5 * 60_000)).toBe(false);
  });

  it('refreshes automatically before expiry and deduplicates concurrent refreshes', async () => {
    let now = 1_000_000;
    const refresher = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 15));
      return { accessToken: 'fresh-token-1', expiresAt: now + 60 * 60_000 };
    });
    const onTokenRefreshed = vi.fn();

    const mgr = createGoogleTokenManager({
      now: () => now,
      refresher,
      onTokenRefreshed,
    });
    mgr.setToken('old-token', now + 2 * 60_000); // within 5-min buffer

    const [t1, t2, t3] = await Promise.all([
      mgr.getValidAccessToken(),
      mgr.getValidAccessToken(),
      mgr.getValidAccessToken(),
    ]);
    expect(t1).toBe('fresh-token-1');
    expect(t2).toBe('fresh-token-1');
    expect(t3).toBe('fresh-token-1');
    expect(refresher).toHaveBeenCalledTimes(1);
    expect(onTokenRefreshed).toHaveBeenCalledTimes(1);

    // Subsequent call before buffer threshold reuses in-memory token
    now += 10 * 60_000;
    const reused = await mgr.getValidAccessToken();
    expect(reused).toBe('fresh-token-1');
    expect(refresher).toHaveBeenCalledTimes(1);
  });

  it('retries once on HTTP 401 after forcing a refresh', async () => {
    const now = 1_000_000;
    const refresher = vi.fn(async () => ({
      accessToken: 'refreshed-after-401',
      expiresAt: now + 60 * 60_000,
    }));
    const onReconnectRequired = vi.fn();

    const mgr = createGoogleTokenManager({
      now: () => now,
      refresher,
      onReconnectRequired,
    });
    mgr.setToken('stale-token', now + 30 * 60_000);

    const apiCall = vi.fn(async (token: string) => {
      if (token === 'stale-token') {
        const err = new Error('Unauthorized') as Error & { status: number };
        err.status = 401;
        throw err;
      }
      return { ok: true, usedToken: token };
    });

    const result = await mgr.executeWithAuthRetry(apiCall);
    expect(result).toEqual({ ok: true, usedToken: 'refreshed-after-401' });
    expect(refresher).toHaveBeenCalledTimes(1);
    expect(apiCall).toHaveBeenCalledTimes(2);
    expect(onReconnectRequired).not.toHaveBeenCalled();
  });

  it('marks needsReconnect and notifies listener when refresh fails', async () => {
    const onReconnectRequired = vi.fn();
    const mgr = createGoogleTokenManager({
      refresher: async () => {
        throw new Error('User interaction required');
      },
      onReconnectRequired,
    });

    await expect(mgr.getValidAccessToken()).rejects.toThrow(GOOGLE_RECONNECT_REQUIRED_ERROR);
    expect(mgr.getState().needsReconnect).toBe(true);
    expect(mgr.getState().accessToken).toBeNull();
    expect(onReconnectRequired).toHaveBeenCalledTimes(1);
    expect(onReconnectRequired).toHaveBeenCalledWith('User interaction required');
  });

  it('marks needsReconnect when the retried request after refresh still returns 401', async () => {
    const now = 1_000_000;
    const onReconnectRequired = vi.fn();
    const mgr = createGoogleTokenManager({
      now: () => now,
      refresher: async () => ({
        accessToken: 'still-bad-token',
        expiresAt: now + 60 * 60_000,
      }),
      onReconnectRequired,
    });
    mgr.setToken('expired-token', now + 30 * 60_000);

    const apiCall = vi.fn(async () => {
      const err = new Error('Google Drive error (401)') as Error & { status: number };
      err.status = 401;
      throw err;
    });

    await expect(mgr.executeWithAuthRetry(apiCall)).rejects.toThrow(GOOGLE_RECONNECT_REQUIRED_ERROR);
    expect(apiCall).toHaveBeenCalledTimes(2);
    expect(mgr.getState().needsReconnect).toBe(true);
    expect(onReconnectRequired).toHaveBeenCalledTimes(1);
  });

  it('does not refresh or trigger reconnect for non-401 errors', async () => {
    const now = 1_000_000;
    const refresher = vi.fn(async () => ({
      accessToken: 'unused',
      expiresAt: now + 60 * 60_000,
    }));
    const onReconnectRequired = vi.fn();
    const mgr = createGoogleTokenManager({ now: () => now, refresher, onReconnectRequired });
    mgr.setToken('valid-token', now + 30 * 60_000);

    expect(isGoogleAuth401Error({ status: 404, message: 'Not Found' })).toBe(false);
    expect(isGoogleAuth401Error({ status: 401, message: 'Unauthorized' })).toBe(true);

    await expect(
      mgr.executeWithAuthRetry(async () => {
        const err = new Error('Network error') as Error & { status: number };
        err.status = 500;
        throw err;
      })
    ).rejects.toThrow('Network error');

    expect(refresher).not.toHaveBeenCalled();
    expect(onReconnectRequired).not.toHaveBeenCalled();
  });

  it('strips legacy access/refresh tokens from persisted objects', () => {
    const cleaned = stripAccessTokenFields({
      uid: 'u1',
      email: 'reader@example.com',
      accessToken: 'ya29.secret-token',
      gdriveAccessToken: 'ya29.legacy-secret',
      refreshToken: '1//secret-refresh',
    });
    expect(cleaned.hadToken).toBe(true);
    expect('accessToken' in cleaned).toBe(false);
    expect('gdriveAccessToken' in cleaned).toBe(false);
    expect('refreshToken' in cleaned).toBe(false);
    expect(cleaned.email).toBe('reader@example.com');
  });
});
