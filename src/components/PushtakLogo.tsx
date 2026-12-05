import React, { createContext, useContext } from 'react';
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

  if (variant === 'mark') {
    return (
      <img
        src={option.src}
        alt="Pushtak-Hub"
        className={`${className} rounded-[24%] object-cover select-none`}
        draggable={false}
      />
    );
  }

  return (
    <div
      className={`${className} rounded-[26%] overflow-hidden shadow-xs shrink-0 flex items-center justify-center bg-transparent select-none`}
    >
      <img
        src={option.src}
        alt="Pushtak-Hub"
        className="w-full h-full object-cover"
        draggable={false}
      />
    </div>
  );
};

/**
 * Reusable Pushtak-Hub brand wordmark where "Pushtak-" always includes the hyphen
 * and "Hub" dynamically adopts the active logo's accent color.
 */
export const PushtakBrandWordmark: React.FC<{
  className?: string;
  logoId?: AppLogoId;
}> = ({ className = '', logoId }) => {
  const activeLogo = useAppLogo();
  const resolved = logoId ? getAppLogoOption(logoId) : activeLogo;
  return (
    <span className={className}>
      Pushtak-
      <span className="transition-colors duration-200" style={{ color: resolved.accent }}>
        Hub
      </span>
    </span>
  );
};
