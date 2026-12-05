import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';
import {
  GoogleUserSession,
  loadStoredGoogleSession,
  signInWithGoogleOAuth,
  signOutGoogleSession,
} from '../lib/googleOAuth';

interface AuthContextType {
  user: GoogleUserSession | null;
  loading: boolean;
  loginWithGoogle: () => Promise<GoogleUserSession>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  loginWithGoogle: async () => {
    throw new Error('AuthProvider not mounted');
  },
  logout: async () => {},
});

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<GoogleUserSession | null>(() => loadStoredGoogleSession());
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const syncSession = () => {
      setUser(loadStoredGoogleSession());
    };
    window.addEventListener('pustak-google-session-updated', syncSession);
    window.addEventListener('storage', syncSession);
    return () => {
      window.removeEventListener('pustak-google-session-updated', syncSession);
      window.removeEventListener('storage', syncSession);
    };
  }, []);

  const loginWithGoogle = useCallback(async () => {
    setLoading(true);
    try {
      const session = await signInWithGoogleOAuth({
        includeDriveAppData: true,
        prompt: 'select_account',
      });
      setUser(session);
      return session;
    } catch (err) {
      console.error('Google OAuth Sign-In Error:', err);
      throw err;
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    setLoading(true);
    try {
      await signOutGoogleSession();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        loginWithGoogle,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => useContext(AuthContext);
