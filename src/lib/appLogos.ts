export type AppLogoId =
  | 'orange-cream'
  | 'dark-mode'
  | 'emerald-green'
  | 'ocean-teal'
  | 'royal-blue'
  | 'ruby-crimson';

export interface AppLogoOption {
  id: AppLogoId;
  name: string;
  src: string;
  accent: string; // Synced to the "Hub" text color in "Pushtak-Hub"
  isDefault?: boolean;
}

export const DEFAULT_APP_LOGO_ID: AppLogoId = 'orange-cream';

const APP_LOGO_STORAGE_KEY = 'pustak_app_logo_v1';

export const APP_LOGO_OPTIONS: AppLogoOption[] = [
  {
    id: 'orange-cream',
    name: 'Orange Cream',
    src: '/assets/logos/pushtak-hub-orange-cream.svg?v=2',
    accent: '#f27f29',
    isDefault: true,
  },
  {
    id: 'dark-mode',
    name: 'Dark Mode',
    src: '/assets/logos/pushtak-hub-dark-mode.svg?v=2',
    accent: '#f27f29',
  },
  {
    id: 'emerald-green',
    name: 'Emerald Green',
    src: '/assets/logos/pushtak-hub-emerald-green.svg?v=2',
    accent: '#059669',
  },
  {
    id: 'ocean-teal',
    name: 'Ocean Teal',
    src: '/assets/logos/pushtak-hub-ocean-teal.svg?v=2',
    accent: '#0d9488',
  },
  {
    id: 'royal-blue',
    name: 'Royal Blue',
    src: '/assets/logos/pushtak-hub-royal-blue.svg?v=2',
    accent: '#2563eb',
  },
  {
    id: 'ruby-crimson',
    name: 'Ruby Crimson',
    src: '/assets/logos/pushtak-hub-ruby-crimson.svg?v=2',
    accent: '#e11d48',
  },
];

export function getAppLogoOption(id?: string): AppLogoOption {
  return APP_LOGO_OPTIONS.find((opt) => opt.id === id) || APP_LOGO_OPTIONS[0];
}

export function loadAppLogoId(): AppLogoId {
  try {
    const saved = localStorage.getItem(APP_LOGO_STORAGE_KEY);
    if (saved && APP_LOGO_OPTIONS.some((opt) => opt.id === saved)) {
      return saved as AppLogoId;
    }
  } catch {}
  return DEFAULT_APP_LOGO_ID;
}

export function saveAppLogoId(logoId: AppLogoId): void {
  try {
    localStorage.setItem(APP_LOGO_STORAGE_KEY, logoId);
  } catch {}
}

/**
 * Syncs browser tab favicon, apple-touch-icon, and a global CSS variable
 * (--app-logo-accent) whenever the active logo changes.
 */
export function applyAppLogoFavicon(logoId?: string): void {
  if (typeof document === 'undefined') return;
  const option = getAppLogoOption(logoId);

  document.documentElement.style.setProperty('--app-logo-accent', option.accent);

  let iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!iconLink) {
    iconLink = document.createElement('link');
    iconLink.rel = 'icon';
    document.head.appendChild(iconLink);
  }
  iconLink.type = 'image/svg+xml';
  iconLink.href = option.src;

  let appleTouchLink = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
  if (!appleTouchLink) {
    appleTouchLink = document.createElement('link');
    appleTouchLink.rel = 'apple-touch-icon';
    document.head.appendChild(appleTouchLink);
  }
  appleTouchLink.href = option.src;
}
