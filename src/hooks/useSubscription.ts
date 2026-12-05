import { useState, useEffect, useCallback, useMemo } from 'react';
import { CloudSubscriptionMeta, OwnerGatewayConfig, ProReceipt } from '../types/sync';

const CLOUD_META_KEY = 'pustak_cloud_meta_v1';
const TRIAL_DURATION_MS = 14 * 24 * 60 * 60 * 1000;
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;
const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

export const DEFAULT_OWNER_GATEWAY: OwnerGatewayConfig = {
  merchantUpiId: '',
  merchantName: 'Pustak Hub Pro',
  razorpayMonthlyUrl: '',
  razorpayYearlyUrl: '',
  stripeUrl: '',
  lemonSqueezyUrl: '',
};

export function loadCloudMeta(): CloudSubscriptionMeta {
  try {
    const raw = localStorage.getItem(CLOUD_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CloudSubscriptionMeta>;
      return {
        cloudOptInConnected: Boolean(parsed.cloudOptInConnected),
        trialExplicitlyActivated: Boolean(parsed.trialExplicitlyActivated),
        trialStartedAt: parsed.trialStartedAt || null,
        trialExpiresAt: parsed.trialExpiresAt || null,
        localProReceipt: parsed.localProReceipt || null,
        ownerGatewayConfig: {
          ...DEFAULT_OWNER_GATEWAY,
          ...(parsed.ownerGatewayConfig || {}),
        },
      };
    }
  } catch {}
  return {
    cloudOptInConnected: false,
    trialExplicitlyActivated: false,
    trialStartedAt: null,
    trialExpiresAt: null,
    localProReceipt: null,
    ownerGatewayConfig: DEFAULT_OWNER_GATEWAY,
  };
}

export function saveCloudMeta(meta: CloudSubscriptionMeta): void {
  try {
    localStorage.setItem(CLOUD_META_KEY, JSON.stringify(meta));
    window.dispatchEvent(new CustomEvent('pustak-cloud-meta-updated'));
  } catch {}
}

function fnvChecksum4(input: string): string {
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  let out = '';
  let val = hash >>> 0;
  for (let i = 0; i < 4; i++) {
    out += alphabet[val % alphabet.length];
    val = Math.floor(val / alphabet.length) ^ ((val << 3) >>> 0);
  }
  return out;
}

export function generateLicenseKey(plan: 'monthly' | 'yearly'): string {
  const prefix = plan === 'yearly' ? 'PUSTAK-YR' : 'PUSTAK-MO';
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let body = '';
  const bytes =
    typeof crypto !== 'undefined' && crypto.getRandomValues
      ? crypto.getRandomValues(new Uint8Array(4))
      : new Uint8Array([
          Math.floor(Math.random() * 255),
          Math.floor(Math.random() * 255),
          Math.floor(Math.random() * 255),
          Math.floor(Math.random() * 255),
        ]);
  for (let i = 0; i < 4; i++) {
    body += alphabet[bytes[i] % alphabet.length];
  }
  const check = fnvChecksum4(`${prefix}-${body}`);
  return `${prefix}-${body}-${check}`;
}

export function validateLicenseKeyFormat(rawKey: string): {
  valid: boolean;
  plan?: 'monthly' | 'yearly';
  normalized?: string;
} {
  const normalized = rawKey.trim().toUpperCase();
  const match = normalized.match(/^PUSTAK-(YR|MO)-([A-Z0-9]{4})-([A-Z0-9]{4})$/);
  if (!match) return { valid: false };
  const planCode = match[1];
  const body = match[2];
  const check = match[3];
  const expected = fnvChecksum4(`PUSTAK-${planCode}-${body}`);
  if (check !== expected) {
    return { valid: false };
  }
  return {
    valid: true,
    plan: planCode === 'YR' ? 'yearly' : 'monthly',
    normalized,
  };
}

export function sanitizeCheckoutUrl(url: string): string | null {
  const trimmed = url.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function useSubscription() {
  const [meta, setMeta] = useState<CloudSubscriptionMeta>(() => loadCloudMeta());

  useEffect(() => {
    const handleSync = () => setMeta(loadCloudMeta());
    window.addEventListener('pustak-cloud-meta-updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('pustak-cloud-meta-updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const updateMeta = useCallback(
    (updater: (prev: CloudSubscriptionMeta) => CloudSubscriptionMeta) => {
      setMeta((prev) => {
        const next = updater(prev);
        saveCloudMeta(next);
        return next;
      });
    },
    []
  );

  // Explicit opt-in only — NEVER triggers trial automatically
  const setCloudOptInConnected = useCallback(
    (connected: boolean) => {
      updateMeta((prev) => ({
        ...prev,
        cloudOptInConnected: connected,
      }));
    },
    [updateMeta]
  );

  // Explicit 14-day Free Trial activation handler (never called in auto useEffect)
  const activateTrial = useCallback(() => {
    const now = new Date();
    const expires = new Date(now.getTime() + TRIAL_DURATION_MS);
    updateMeta((prev) => {
      if (prev.trialExplicitlyActivated && prev.trialStartedAt) {
        return prev;
      }
      return {
        ...prev,
        trialExplicitlyActivated: true,
        trialStartedAt: now.toISOString(),
        trialExpiresAt: expires.toISOString(),
      };
    });
  }, [updateMeta]);

  const verifyUtrPayment = useCallback(
    (plan: 'monthly' | 'yearly', utrInput: string): { ok: boolean; error?: string; receipt?: ProReceipt } => {
      const cleanUtr = utrInput.replace(/\s+/g, '');
      if (!/^\d{12}$/.test(cleanUtr)) {
        return { ok: false, error: 'Please enter a valid 12-digit UPI UTR reference number.' };
      }
      const now = Date.now();
      const receipt: ProReceipt = {
        plan,
        method: 'upi',
        referenceId: cleanUtr,
        activatedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + (plan === 'yearly' ? YEAR_MS : MONTH_MS)).toISOString(),
      };
      updateMeta((prev) => ({ ...prev, localProReceipt: receipt }));
      return { ok: true, receipt };
    },
    [updateMeta]
  );

  const activateCardPayment = useCallback(
    (plan: 'monthly' | 'yearly', referenceId: string): { ok: boolean; error?: string; receipt?: ProReceipt } => {
      const ref = referenceId.trim();
      if (ref.length < 4) {
        return { ok: false, error: 'Enter a valid checkout session or payment reference ID.' };
      }
      const now = Date.now();
      const receipt: ProReceipt = {
        plan,
        method: 'card',
        referenceId: ref,
        activatedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + (plan === 'yearly' ? YEAR_MS : MONTH_MS)).toISOString(),
      };
      updateMeta((prev) => ({ ...prev, localProReceipt: receipt }));
      return { ok: true, receipt };
    },
    [updateMeta]
  );

  const activateLicenseKey = useCallback(
    (rawKey: string): { ok: boolean; error?: string; receipt?: ProReceipt } => {
      const check = validateLicenseKeyFormat(rawKey);
      if (!check.valid || !check.plan || !check.normalized) {
        return {
          ok: false,
          error: 'Invalid license key. Expected format: PUSTAK-YR-XXXX-XXXX or PUSTAK-MO-XXXX-XXXX.',
        };
      }
      const now = Date.now();
      const receipt: ProReceipt = {
        plan: check.plan,
        method: 'license',
        referenceId: check.normalized,
        activatedAt: new Date(now).toISOString(),
        expiresAt: new Date(now + (check.plan === 'yearly' ? YEAR_MS : MONTH_MS)).toISOString(),
      };
      updateMeta((prev) => ({ ...prev, localProReceipt: receipt }));
      return { ok: true, receipt };
    },
    [updateMeta]
  );

  const updateOwnerGatewayConfig = useCallback(
    (config: OwnerGatewayConfig) => {
      updateMeta((prev) => ({
        ...prev,
        ownerGatewayConfig: config,
      }));
    },
    [updateMeta]
  );

  const status = useMemo(() => {
    const now = Date.now();
    const receiptExpires = meta.localProReceipt ? Date.parse(meta.localProReceipt.expiresAt) : 0;
    const hasActivePro = Boolean(meta.localProReceipt && receiptExpires > now);

    const trialExpires = meta.trialExplicitlyActivated && meta.trialExpiresAt
      ? Date.parse(meta.trialExpiresAt)
      : 0;
    const hasActiveTrial = Boolean(meta.trialExplicitlyActivated && trialExpires > now);

    const tier: 'pro' | 'trial' | 'free' = hasActivePro ? 'pro' : hasActiveTrial ? 'trial' : 'free';
    const expiresMs = hasActivePro ? receiptExpires : hasActiveTrial ? trialExpires : 0;
    const daysRemaining = expiresMs > now ? Math.ceil((expiresMs - now) / (24 * 60 * 60 * 1000)) : 0;

    return {
      tier,
      isProActive: tier === 'pro' || tier === 'trial',
      daysRemaining,
      trialAlreadyUsed: meta.trialExplicitlyActivated,
      planLabel:
        tier === 'pro'
          ? meta.localProReceipt?.plan === 'yearly'
            ? 'Pro Yearly'
            : 'Pro Monthly'
          : tier === 'trial'
            ? `14-Day Trial (${daysRemaining}d left)`
            : 'Free Plan',
    };
  }, [meta]);

  return {
    meta,
    ...status,
    setCloudOptInConnected,
    activateTrial,
    verifyUtrPayment,
    activateCardPayment,
    activateLicenseKey,
    updateOwnerGatewayConfig,
    generateLicenseKey,
  };
}
