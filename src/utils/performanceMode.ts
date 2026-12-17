export type PerformanceModePreference = 'auto' | 'on' | 'off';
export type EffectivePerformanceMode = 'lite' | 'normal';

export const PERFORMANCE_MODE_STORAGE_KEY = 'pustak_perf_mode_v1';

export interface DeviceHardwareHints {
  hardwareConcurrency?: number;
  deviceMemory?: number;
}

export function normalizePerformanceModePreference(
  raw: string | null | undefined
): PerformanceModePreference {
  if (raw === 'on' || raw === 'off' || raw === 'auto') {
    return raw;
  }
  return 'auto';
}

export function isLowEndDevice(hints?: DeviceHardwareHints): boolean {
  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number })
      : undefined;
  const cores =
    hints?.hardwareConcurrency !== undefined
      ? hints.hardwareConcurrency
      : nav?.hardwareConcurrency;
  const memoryGb =
    hints?.deviceMemory !== undefined ? hints.deviceMemory : nav?.deviceMemory;

  if (typeof cores === 'number' && Number.isFinite(cores) && cores > 0 && cores <= 4) {
    return true;
  }
  if (
    typeof memoryGb === 'number' &&
    Number.isFinite(memoryGb) &&
    memoryGb > 0 &&
    memoryGb <= 4
  ) {
    return true;
  }
  return false;
}

export function resolveEffectivePerformanceMode(
  pref: PerformanceModePreference,
  hardwareCheckOverride?: boolean | DeviceHardwareHints
): EffectivePerformanceMode {
  if (pref === 'on') return 'lite';
  if (pref === 'off') return 'normal';
  const lowEnd =
    typeof hardwareCheckOverride === 'boolean'
      ? hardwareCheckOverride
      : isLowEndDevice(hardwareCheckOverride);
  return lowEnd ? 'lite' : 'normal';
}

export function loadPerformanceMode(): PerformanceModePreference {
  try {
    if (typeof localStorage === 'undefined') return 'auto';
    return normalizePerformanceModePreference(
      localStorage.getItem(PERFORMANCE_MODE_STORAGE_KEY)
    );
  } catch {
    return 'auto';
  }
}

export function savePerformanceMode(pref: PerformanceModePreference): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(PERFORMANCE_MODE_STORAGE_KEY, pref);
  } catch {
    // Ignore storage restriction errors
  }
}

export function applyPerformanceModeToDom(
  pref: PerformanceModePreference = loadPerformanceMode(),
  hardwareCheckOverride?: boolean | DeviceHardwareHints
): EffectivePerformanceMode {
  const effective = resolveEffectivePerformanceMode(pref, hardwareCheckOverride);
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('data-perf', effective);
    document.documentElement.setAttribute('data-perf-pref', pref);
  }
  return effective;
}

export function getEffectivePerformanceModeFromDom(): EffectivePerformanceMode {
  if (typeof document !== 'undefined' && document.documentElement) {
    const attr = document.documentElement.getAttribute('data-perf');
    if (attr === 'lite') return 'lite';
    if (attr === 'normal') return 'normal';
  }
  return resolveEffectivePerformanceMode(loadPerformanceMode());
}
