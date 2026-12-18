import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  UPDATE_CACHE_TTL_MS,
  UPDATE_MANUAL_MIN_INTERVAL_MS,
  UPDATE_NOTES_MAX_CHARS,
  VersionJsonSchema,
  dismissUpdateBuild,
  fetchSingleAppUpdate,
  formatApkSize,
  isAllowedUpdateDownloadUrl,
  isUpdateAvailable,
  loadDismissedUpdateBuild,
  sanitizePlainNotes,
  shouldRunUpdateCheck,
  type UpdateCheckSnapshot,
} from './updateChecker';

const SAMPLE_SHA = 'a'.repeat(64);
const SELF_SOURCE = {
  id: 'pustak-hub',
  name: 'Pustak Hub',
  repo: 'Jaizm6/Pustak-Hub',
  tag: 'latest-apk',
  self: true,
};
const SIBLING_SOURCE = {
  id: 'jivanlekh',
  name: 'JivanLekh',
  repo: 'Jaizm6/JivanLekh',
  tag: 'latest-apk',
  unverified: true,
};

function makeResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  const payload = typeof body === 'string' ? body : JSON.stringify(body);
  return new Response(payload, {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('updateChecker', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, String(value));
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });
  });

  describe('isUpdateAvailable', () => {
    it('returns true only when latest build is strictly higher', () => {
      expect(isUpdateAvailable(10, 11)).toBe(true);
      expect(isUpdateAvailable(10, 10)).toBe(false);
      expect(isUpdateAvailable(11, 10)).toBe(false);
      expect(isUpdateAvailable(Number.NaN, 12)).toBe(false);
      expect(isUpdateAvailable(1, Number.POSITIVE_INFINITY)).toBe(false);
    });
  });

  describe('VersionJsonSchema', () => {
    it('accepts valid metadata', () => {
      const parsed = VersionJsonSchema.parse({
        appId: 'com.pustakhub.app',
        versionName: '1.2.0',
        versionCode: 42,
        apkFile: 'pustak-hub-v1.2.0.apk',
        sha256: SAMPLE_SHA,
        builtAt: '2026-12-18T12:00:00Z',
        notes: 'Bug fixes and speed improvements',
      });
      expect(parsed.versionCode).toBe(42);
      expect(parsed.sha256).toBe(SAMPLE_SHA);
    });

    it('rejects malformed, missing, bad sha256, and oversized payloads', () => {
      expect(VersionJsonSchema.safeParse({ appId: 'x' }).success).toBe(false);
      expect(
        VersionJsonSchema.safeParse({
          appId: 'com.pustakhub.app',
          versionName: '1.2.0',
          versionCode: 0,
          apkFile: 'a.apk',
          sha256: SAMPLE_SHA,
          builtAt: '2026-12-18T12:00:00Z',
        }).success
      ).toBe(false);
      expect(
        VersionJsonSchema.safeParse({
          appId: 'com.pustakhub.app',
          versionName: '1.2.0',
          versionCode: 5,
          apkFile: 'a.apk',
          sha256: 'not-a-sha',
          builtAt: '2026-12-18T12:00:00Z',
        }).success
      ).toBe(false);
      expect(
        VersionJsonSchema.safeParse({
          appId: 'com.pustakhub.app',
          versionName: '1.2.0',
          versionCode: 5,
          apkFile: 'a.apk',
          sha256: SAMPLE_SHA,
          builtAt: '2026-12-18T12:00:00Z',
          notes: 'x'.repeat(5000),
        }).success
      ).toBe(false);
    });
  });

  describe('isAllowedUpdateDownloadUrl', () => {
    it('allows GitHub release download URLs for matching repo and githubusercontent asset hosts', () => {
      expect(
        isAllowedUpdateDownloadUrl(
          'https://github.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/pustak-hub.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(true);
      expect(
        isAllowedUpdateDownloadUrl(
          'https://objects.githubusercontent.com/github-production-release-asset/12345',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(true);
      expect(
        isAllowedUpdateDownloadUrl(
          'https://release-assets.githubusercontent.com/some/asset.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(true);
    });

    it('rejects wrong repo, lookalike hosts, http, javascript:, credentials, and non-443 ports', () => {
      expect(
        isAllowedUpdateDownloadUrl(
          'https://github.com/OtherUser/Pustak-Hub/releases/download/latest-apk/app.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(false);
      expect(
        isAllowedUpdateDownloadUrl(
          'https://github.com.evil.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/app.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(false);
      expect(
        isAllowedUpdateDownloadUrl(
          'https://evilgithub.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/app.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(false);
      expect(
        isAllowedUpdateDownloadUrl(
          'http://github.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/app.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(false);
      expect(isAllowedUpdateDownloadUrl('javascript:alert(1)', 'Jaizm6/Pustak-Hub')).toBe(false);
      expect(
        isAllowedUpdateDownloadUrl(
          'data:application/vnd.android.package-archive;base64,AAAA',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(false);
      expect(
        isAllowedUpdateDownloadUrl(
          'https://user:pass@github.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/app.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(false);
      expect(
        isAllowedUpdateDownloadUrl(
          'https://github.com:8443/Jaizm6/Pustak-Hub/releases/download/latest-apk/app.apk',
          'Jaizm6/Pustak-Hub'
        )
      ).toBe(false);
    });
  });

  describe('sanitizePlainNotes', () => {
    it('strips HTML tags and enforces max length', () => {
      expect(sanitizePlainNotes('<b>Release</b> <script>alert(1)</script> notes')).toBe(
        'Release alert(1) notes'
      );
      const long = 'a'.repeat(UPDATE_NOTES_MAX_CHARS + 120);
      const sanitized = sanitizePlainNotes(long);
      expect(sanitized.length).toBeLessThanOrEqual(UPDATE_NOTES_MAX_CHARS);
      expect(sanitized.endsWith('…')).toBe(true);
    });
  });

  describe('shouldRunUpdateCheck', () => {
    const baseTime = 1_700_000_000_000;
    const freshCache: UpdateCheckSnapshot = {
      checkedAt: baseTime - 30_000,
      lastAttemptAt: baseTime - 30_000,
      installed: { versionName: '1.2.0', versionCode: 10 },
      apps: [],
    };

    it('skips on web and offline', () => {
      expect(
        shouldRunUpdateCheck({ cache: null, now: baseTime, force: false, isNative: false, isOnline: true })
      ).toEqual({ run: false, reason: 'web_only' });
      expect(
        shouldRunUpdateCheck({ cache: null, now: baseTime, force: true, isNative: true, isOnline: false })
      ).toEqual({ run: false, reason: 'offline' });
    });

    it('enforces 6h auto cache, bypasses on force after 60s, throttles rapid manual checks', () => {
      expect(
        shouldRunUpdateCheck({
          cache: { ...freshCache, checkedAt: baseTime - (UPDATE_CACHE_TTL_MS - 1000) },
          now: baseTime,
          force: false,
          isNative: true,
          isOnline: true,
        })
      ).toEqual({ run: false, reason: 'fresh_cache' });

      expect(
        shouldRunUpdateCheck({
          cache: freshCache,
          now: baseTime,
          force: true,
          isNative: true,
          isOnline: true,
        })
      ).toEqual({ run: false, reason: 'manual_throttle' });

      expect(
        shouldRunUpdateCheck({
          cache: {
            ...freshCache,
            lastAttemptAt: baseTime - (UPDATE_MANUAL_MIN_INTERVAL_MS + 1000),
          },
          now: baseTime,
          force: true,
          isNative: true,
          isOnline: true,
        })
      ).toEqual({ run: true, reason: 'ok' });

      expect(
        shouldRunUpdateCheck({
          cache: {
            ...freshCache,
            checkedAt: baseTime - (UPDATE_CACHE_TTL_MS + 1000),
            lastAttemptAt: baseTime - (UPDATE_CACHE_TTL_MS + 1000),
          },
          now: baseTime,
          force: false,
          isNative: true,
          isOnline: true,
        })
      ).toEqual({ run: true, reason: 'ok' });
    });
  });

  describe('fetchSingleAppUpdate', () => {
    it('returns friendly not_found for unverified 404 without throwing', async () => {
      const fetchMock = vi.fn().mockResolvedValueOnce(makeResponse({ message: 'Not Found' }, 404));
      const res = await fetchSingleAppUpdate(SIBLING_SOURCE, null, fetchMock, 1000);
      expect(res.status).toBe('not_found');
      expect(res.message).toBe('No release published yet');
      expect(res.updateAvailable).toBe(false);
    });

    it('handles rate limiting (403/429) and network offline errors', async () => {
      const rateFetch = vi.fn().mockResolvedValueOnce(makeResponse({}, 429));
      const rateRes = await fetchSingleAppUpdate(SELF_SOURCE, null, rateFetch, 1000);
      expect(rateRes.status).toBe('rate_limited');

      const offlineFetch = vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch'));
      const offlineRes = await fetchSingleAppUpdate(SELF_SOURCE, null, offlineFetch, 1000);
      expect(offlineRes.status).toBe('offline');
    });

    it('handles malformed release payloads and untrusted APK hosts safely', async () => {
      const badJsonFetch = vi.fn().mockResolvedValueOnce(makeResponse('not-json', 200));
      const badRes = await fetchSingleAppUpdate(SELF_SOURCE, null, badJsonFetch, 1000);
      expect(badRes.status).toBe('malformed');

      const untrustedApkFetch = vi
        .fn()
        .mockResolvedValueOnce(
          makeResponse({
            tag_name: 'latest-apk',
            published_at: '2026-12-18T10:00:00Z',
            assets: [
              {
                name: 'version.json',
                browser_download_url:
                  'https://github.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/version.json',
              },
              {
                name: 'evil.apk',
                size: 12_000_000,
                browser_download_url: 'https://github.com.evil.com/Jaizm6/Pustak-Hub/evil.apk',
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          makeResponse({
            appId: 'com.pustakhub.app',
            versionName: '1.3.0',
            versionCode: 99,
            apkFile: 'evil.apk',
            sha256: SAMPLE_SHA,
            builtAt: '2026-12-18T10:00:00Z',
            notes: '<b>Update</b> notes',
          })
        );

      const res = await fetchSingleAppUpdate(
        SELF_SOURCE,
        { versionName: '1.2.0', versionCode: 10 },
        untrustedApkFetch,
        1000
      );
      expect(res.status).toBe('ok');
      expect(res.downloadUrl).toBeUndefined();
      expect(res.updateAvailable).toBe(false);
      expect(res.notes).toBe('Update notes');
    });

    it('detects available update for valid self release', async () => {
      const okFetch = vi
        .fn()
        .mockResolvedValueOnce(
          makeResponse({
            tag_name: 'latest-apk',
            published_at: '2026-12-18T10:00:00Z',
            assets: [
              {
                name: 'version.json',
                browser_download_url:
                  'https://github.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/version.json',
              },
              {
                name: 'pustak-hub.apk',
                size: 5 * 1024 * 1024,
                browser_download_url:
                  'https://github.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/pustak-hub.apk',
              },
            ],
          })
        )
        .mockResolvedValueOnce(
          makeResponse({
            appId: 'com.pustakhub.app',
            versionName: '1.3.0',
            versionCode: 25,
            apkFile: 'pustak-hub.apk',
            sha256: SAMPLE_SHA,
            builtAt: '2026-12-18T10:00:00Z',
            notes: 'Added update checker',
          })
        );

      const res = await fetchSingleAppUpdate(
        SELF_SOURCE,
        { versionName: '1.2.0', versionCode: 20 },
        okFetch,
        1000
      );
      expect(res.status).toBe('ok');
      expect(res.updateAvailable).toBe(true);
      expect(formatApkSize(res.apkSizeBytes)).toBe('5.0 MB');
      expect(res.sha256).toBe(SAMPLE_SHA);
    });

    it('rejects oversized version.json declared by Content-Length', async () => {
      const bigFetch = vi
        .fn()
        .mockResolvedValueOnce(
          makeResponse({
            tag_name: 'latest-apk',
            assets: [
              {
                name: 'version.json',
                browser_download_url:
                  'https://github.com/Jaizm6/Pustak-Hub/releases/download/latest-apk/version.json',
              },
            ],
          })
        )
        .mockResolvedValueOnce(makeResponse('{}', 200, { 'content-length': '999999' }));

      const res = await fetchSingleAppUpdate(SELF_SOURCE, null, bigFetch, 1000);
      expect(res.status).toBe('malformed');
    });
  });

  describe('banner dismissal persistence', () => {
    it('remembers dismissed versionCode per build', () => {
      expect(loadDismissedUpdateBuild()).toBeNull();
      dismissUpdateBuild(42);
      expect(loadDismissedUpdateBuild()).toBe(42);
      dismissUpdateBuild(43);
      expect(loadDismissedUpdateBuild()).toBe(43);
    });
  });
});
