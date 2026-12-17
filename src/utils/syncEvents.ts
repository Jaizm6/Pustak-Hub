import type { ActiveProviderId } from '../types/sync';

export function triggerUnifiedSyncNow(providerOverride?: ActiveProviderId, manual = false): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('pustak-trigger-sync', {
      detail: { providerOverride, manual },
    })
  );
}

export function triggerUnifiedBackupNow(providerOverride?: ActiveProviderId, manual = false): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('pustak-trigger-backup', {
      detail: { providerOverride, manual },
    })
  );
}
