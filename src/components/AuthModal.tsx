import React, { useState } from 'react';
import { ArrowLeft, X, LogOut, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { updateProviderStatus } from '../utils/syncStorage';
import { PushtakLogo, PushtakBrandWordmark } from './PushtakLogo';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  showToast: (msg: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ isOpen, onClose, showToast }) => {
  const { user, loading, loginWithGoogle, logout } = useAuth();
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const handleGoogleSignIn = async () => {
    try {
      setError(null);
      const session = await loginWithGoogle();
      updateProviderStatus('gdrive', (prev) => ({
        ...prev,
        connected: true,
        accountLabel: session.email,
        lastError: null,
        credentials: {
          ...prev.credentials,
          gdriveEmail: session.email,
          gdriveName: session.displayName,
          gdriveAccessToken: session.accessToken,
          gdriveExpiresAt: session.expiresAt,
        },
      }));
      showToast(`Signed in as ${session.email} ✓`);
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Google sign in failed');
    }
  };

  const handleSignOut = async () => {
    try {
      await logout();
      updateProviderStatus('gdrive', (prev) => ({
        ...prev,
        connected: false,
        lastError: null,
        credentials: {},
      }));
      showToast('Signed out of Google Account.');
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Sign out failed');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 bg-black/75 backdrop-blur-sm select-none">
      <div className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[32px] w-full max-w-sm p-5 shadow-2xl flex flex-col space-y-4 font-sans text-xs">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onClose}
              aria-label="Go back"
              title="Back"
              className="m3-press w-9 h-9 rounded-full bg-[var(--surface2)] hover:bg-[var(--surface3)] text-[var(--amber)] flex items-center justify-center cursor-pointer shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 stroke-[2.25]" />
            </button>
            <PushtakLogo variant="tile" className="w-8 h-8 shrink-0" />
            <div className="min-w-0">
              <h3 className="font-bold text-sm text-[var(--text)] truncate">
                {user ? (
                  'Google Profile'
                ) : (
                  <span>
                    Sign In to <PushtakBrandWordmark />
                  </span>
                )}
              </h3>
              <p className="text-[10px] text-[var(--text3)] truncate">
                {user ? 'Direct Google OAuth · AppData Sync Ready' : 'Connect Google Drive App Data sync'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="m3-press p-1.5 rounded-full hover:bg-[var(--surface3)] text-[var(--text2)] hover:text-[var(--text)] cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {user ? (
          /* Logged In Profile Card */
          <div className="space-y-4 py-2">
            <div className="p-3 bg-[var(--surface2)] border border-[var(--border)] rounded-2xl flex items-center gap-3">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt="Avatar"
                  className="w-10 h-10 rounded-full border border-[var(--amber)]"
                />
              ) : (
                <div className="w-10 h-10 rounded-full bg-[var(--amber)] text-[var(--amber-contrast)] font-bold text-sm flex items-center justify-center">
                  {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="font-bold text-xs text-[var(--text)] truncate">
                  {user.displayName || 'Pushtak-Hub Reader'}
                </div>
                <div className="text-[10px] text-[var(--text2)] truncate">{user.email}</div>
                <div className="mt-1 flex items-center gap-1 text-[9px] text-emerald-400 font-medium">
                  <CheckCircle2 className="w-3 h-3" /> Direct Google OAuth Connected
                </div>
              </div>
            </div>

            <button
              onClick={handleSignOut}
              disabled={loading}
              className="w-full py-2.5 bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-400 font-bold rounded-xl flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-50"
            >
              <LogOut className="w-4 h-4" />
              <span>{loading ? 'Signing Out...' : 'Sign Out'}</span>
            </button>
          </div>
        ) : (
          /* Sign In View */
          <div className="space-y-3">
            {error && (
              <div className="p-2.5 bg-red-500/10 border border-red-500/30 text-red-400 rounded-xl text-[10px]">
                {error}
              </div>
            )}

            <button
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="m3-press w-full py-2.5 px-4 bg-[var(--surface2)] hover:bg-[var(--surface3)] border border-[var(--border)] text-[var(--text)] font-semibold rounded-full flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z"
                />
              </svg>
              <span>{loading ? 'Connecting Google...' : 'Continue with Google'}</span>
            </button>

            <div className="p-2.5 rounded-2xl bg-[var(--surface2)]/70 border border-[var(--border)] flex items-start gap-2 text-[10px] text-[var(--text3)] leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-[var(--amber)] shrink-0 mt-0.5" />
              <span>
                Uses isolated <code className="text-[var(--text2)]">drive.appdata</code> scope so
                your encrypted <code className="text-[var(--text2)]">pushtakhub-sync.enc</code>{' '}
                state stays hidden in your private Drive App Data folder.
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
