import React, { createContext, useContext, useId } from 'react';
import {
  AppLogoId,
  AppLogoOption,
  DEFAULT_APP_LOGO_ID,
  getAppLogoOption,
} from '../lib/appLogos';

const AppLogoContext = createContext<AppLogoId>(DEFAULT_APP_LOGO_ID);

export const AppLogoProvider: React.FC<{
  logoId?: AppLogoId;
  children: React.ReactNode;
}> = ({ logoId = DEFAULT_APP_LOGO_ID, children }) => (
  <AppLogoContext.Provider value={logoId}>{children}</AppLogoContext.Provider>
);

export function useAppLogo(): AppLogoOption {
  const contextLogoId = useContext(AppLogoContext);
  return getAppLogoOption(contextLogoId);
}

const LOGO_PALETTES: Record<
  AppLogoId,
  { bgTop: string; bgBottom: string; pageTop: string; pageBottom: string }
> = {
  'orange-cream': {
    bgTop: '#FF9A3C',
    bgBottom: '#EB6C15',
    pageTop: '#FFF9F2',
    pageBottom: '#FFF3E4',
  },
  'dark-mode': {
    bgTop: '#222736',
    bgBottom: '#0E1119',
    pageTop: '#FF9A3C',
    pageBottom: '#EB6C15',
  },
  'emerald-green': {
    bgTop: '#10B981',
    bgBottom: '#047857',
    pageTop: '#F4FDF8',
    pageBottom: '#E6FAEE',
  },
  'ocean-teal': {
    bgTop: '#14B8A6',
    bgBottom: '#0F766E',
    pageTop: '#F2FDFB',
    pageBottom: '#E0FAF5',
  },
  'royal-blue': {
    bgTop: '#3B82F6',
    bgBottom: '#1D4ED8',
    pageTop: '#F5F9FF',
    pageBottom: '#E5F0FF',
  },
  'ruby-crimson': {
    bgTop: '#F43F5E',
    bgBottom: '#BE123C',
    pageTop: '#FFF5F7',
    pageBottom: '#FFE8ED',
  },
};

interface PushtakLogoProps {
  className?: string;
  variant?: 'tile' | 'mark';
  logoId?: AppLogoId;
}

export const PushtakLogo: React.FC<PushtakLogoProps> = ({
  className = 'w-8 h-8',
  variant = 'tile',
  logoId,
}) => {
  const contextLogoId = useContext(AppLogoContext);
  const option = getAppLogoOption(logoId || contextLogoId);
  const palette = LOGO_PALETTES[option.id] || LOGO_PALETTES['orange-cream'];
  const uid = useId().replace(/:/g, '');
  const bgId = `ph-bg-${uid}`;
  const pageId = `ph-pg-${uid}`;

  const svgMark = (
    <svg
      viewBox="0 0 128 128"
      fill="none"
      role="img"
      aria-label="Pustak Hub"
      className="w-full h-full block"
    >
      <defs>
        <linearGradient id={bgId} x1="64" y1="0" x2="64" y2="128" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.bgTop} />
          <stop offset="100%" stopColor={palette.bgBottom} />
        </linearGradient>
        <linearGradient id={pageId} x1="64" y1="34" x2="64" y2="93" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={palette.pageTop} />
          <stop offset="100%" stopColor={palette.pageBottom} />
        </linearGradient>
      </defs>
      <rect width="128" height="128" rx="30" fill={`url(#${bgId})`} />
      <path
        d="M19 39.5C32 33.5 48.5 34.5 60.8 43V92.5C48.5 84 32 83 19 89V39.5Z"
        fill={`url(#${pageId})`}
      />
      <path
        d="M67.2 43C79.5 34.5 96 33.5 109 39.5V89C96 83 79.5 84 67.2 92.5V43Z"
        fill={`url(#${pageId})`}
      />
    </svg>
  );

  if (variant === 'mark') {
    return (
      <span className={`${className} inline-block rounded-[24%] overflow-hidden select-none shrink-0`}>
        {svgMark}
      </span>
    );
  }

  return (
    <div
      className={`${className} rounded-[24%] overflow-hidden shadow-2xs shrink-0 flex items-center justify-center bg-transparent select-none`}
    >
      {svgMark}
    </div>
  );
};

/**
 * Custom Book-Stack "H" glyph from the updated Pushtak-Hub brand mark:
 * Left spine in active brand accent, 3 mini vertical volumes as the crossbar,
 * and right spine in foreground text tone, all with classic spine bands.
 */
const BookLetterH: React.FC<{ accent: string }> = ({ accent }) => (
  <svg
    viewBox="0 0 28 28"
    fill="none"
    aria-hidden="true"
    className="inline-block w-[0.76em] h-[0.74em] align-[-0.03em] mx-[0.015em] shrink-0 select-none"
  >
    {/* Middle crossbar: 3 wedged mini book spines */}
    <rect x="8.5" y="9.5" width="11" height="9" fill={accent} fillOpacity="0.88" />
    <line x1="8.5" y1="9.8" x2="19.5" y2="9.8" stroke="rgba(0,0,0,0.32)" strokeWidth="1" />
    <line x1="8.5" y1="18.2" x2="19.5" y2="18.2" stroke="rgba(0,0,0,0.32)" strokeWidth="1" />
    <line x1="12.3" y1="9.5" x2="12.3" y2="18.5" stroke="rgba(0,0,0,0.28)" strokeWidth="1" />
    <line x1="15.7" y1="9.5" x2="15.7" y2="18.5" stroke="rgba(0,0,0,0.28)" strokeWidth="1" />

    {/* Left vertical book spine (Accent color) */}
    <rect
      x="1.2"
      y="1"
      width="7.6"
      height="26"
      rx="2.1"
      fill={accent}
      stroke="rgba(0,0,0,0.22)"
      strokeWidth="0.9"
    />
    <line x1="1.6" y1="5.5" x2="8.4" y2="5.5" stroke="rgba(0,0,0,0.35)" strokeWidth="1.2" />
    <line x1="1.6" y1="22.5" x2="8.4" y2="22.5" stroke="rgba(0,0,0,0.35)" strokeWidth="1.2" />

    {/* Right vertical book spine (Foreground text color) */}
    <rect x="19.2" y="1" width="7.6" height="26" rx="2.1" fill="currentColor" />
    <line x1="19.6" y1="5.5" x2="26.4" y2="5.5" stroke={accent} strokeOpacity="0.55" strokeWidth="1.2" />
    <line x1="19.6" y1="22.5" x2="26.4" y2="22.5" stroke={accent} strokeOpacity="0.55" strokeWidth="1.2" />
  </svg>
);

/**
 * Reusable Pushtak-Hub brand wordmark with the custom Book-Stack "H" and
 * "ub" dynamically colored to match the active logo color code.
 */
export const PushtakBrandWordmark: React.FC<{
  className?: string;
  logoId?: AppLogoId;
}> = ({ className = '', logoId }) => {
  const activeLogo = useAppLogo();
  const resolved = logoId ? getAppLogoOption(logoId) : activeLogo;
  return (
    <span className={`inline-flex items-baseline ${className}`}>
      <span>Pustak&nbsp;</span>
      <span className="sr-only">H</span>
      <BookLetterH accent={resolved.accent} />
      <span className="transition-colors duration-200" style={{ color: resolved.accent }}>
        ub
      </span>
    </span>
  );
};
