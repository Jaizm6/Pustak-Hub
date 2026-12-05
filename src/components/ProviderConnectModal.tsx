import React, { useState, useEffect } from 'react';
import { X, Link2, FolderOpen } from 'lucide-react';
import { ActiveProviderId, ProviderCredentials } from '../types/sync';
import { PROVIDER_CATALOG } from '../utils/syncProviders';
import { saveDirectoryHandle } from '../utils/syncStorage';

interface ProviderConnectModalProps {
  providerId: ActiveProviderId | null;
  initialCredentials: ProviderCredentials;
  onClose: () => void;
  onSaveConnection: (
    providerId: ActiveProviderId,
    accountLabel: string,
    credentials: ProviderCredentials
  ) => void;
  showToast: (msg: string) => void;
}

export const ProviderConnectModal: React.FC<ProviderConnectModalProps> = ({
  providerId,
  initialCredentials,
  onClose,
  onSaveConnection,
  showToast,
}) => {
  const [creds, setCreds] = useState<ProviderCredentials>(initialCredentials);
  const [testing, setTesting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCreds(initialCredentials);
    setError(null);
  }, [providerId, initialCredentials]);

  if (!providerId) return null;

  const descriptor = PROVIDER_CATALOG.find((p) => p.id === providerId);

  const handlePickLocalSyncFolder = async () => {
    const picker = (window as any).showDirectoryPicker;
    if (typeof picker === 'function') {
      try {
        const handle = await picker({ mode: 'readwrite' });
        await saveDirectoryHandle('sync_folder', handle);
        setCreds({
          ...creds,
          localFolderName: handle.name || 'Syncthing/PustakHub',
          localMode: 'fs_access',
        });
        showToast(`Selected folder "${handle.name}"`);
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    showToast('Using browser local download/backup folder mode.');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (providerId === 'dropbox') {
      if (!creds.dropboxToken?.trim()) {
        setError('Enter your Dropbox OAuth Access Token.');
        return;
      }
      onSaveConnection(providerId, creds.dropboxEmail || '/Apps/PustakHub', {
        ...creds,
        dropboxToken: creds.dropboxToken.trim(),
        dropboxFolder: creds.dropboxFolder?.trim() || '/Apps/PustakHub',
      });
      onClose();
      return;
    }

    if (providerId === 'telegram') {
      if (!creds.telegramBotToken?.trim() || !creds.telegramChatId?.trim()) {
        setError('Bot Token and Chat ID are required.');
        return;
      }
      setTesting(true);
      try {
        const res = await fetch('/api/proxy/telegram', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            botToken: creds.telegramBotToken.trim(),
            action: 'getMe',
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || data.description || 'Could not verify Telegram bot token.');
        }
        const botName = data.result?.username ? `@${data.result.username}` : `Chat ${creds.telegramChatId.trim()}`;
        onSaveConnection(providerId, `${botName} · ${creds.telegramChatId.trim()}`, {
          ...creds,
          telegramBotToken: creds.telegramBotToken.trim(),
          telegramChatId: creds.telegramChatId.trim(),
          telegramBotUsername: data.result?.username,
        });
        onClose();
      } catch (err: any) {
        setError(err?.message || 'Telegram connection test failed.');
      } finally {
        setTesting(false);
      }
      return;
    }

    if (providerId === 'webdav') {
      if (!creds.webdavUrl?.trim()) {
        setError('WebDAV / Nextcloud server URL is required.');
        return;
      }
      onSaveConnection(providerId, creds.webdavUsername || creds.webdavUrl.trim(), {
        ...creds,
        webdavUrl: creds.webdavUrl.trim(),
        webdavFolder: creds.webdavFolder?.trim() || 'PustakHub',
      });
      onClose();
      return;
    }

    if (providerId === 'local_folder') {
      onSaveConnection(
        providerId,
        creds.localFolderName?.trim() || 'Documents/PustakHub/Backups',
        {
          ...creds,
          localFolderName: creds.localFolderName?.trim() || 'Documents/PustakHub/Backups',
        }
      );
      onClose();
      return;
    }

    if (providerId === 'mega') {
      if (!creds.megaBridgeUrl?.trim()) {
        setError('MEGA WebDAV / CMD bridge URL is required.');
        return;
      }
      onSaveConnection(providerId, creds.megaEmail?.trim() || creds.megaBridgeUrl.trim(), {
        ...creds,
        megaBridgeUrl: creds.megaBridgeUrl.trim(),
      });
      onClose();
      return;
    }

    if (providerId === 's3') {
      if (!creds.s3Endpoint?.trim() || !creds.s3Bucket?.trim() || !creds.s3AccessKey?.trim() || !creds.s3SecretKey?.trim()) {
        setError('Endpoint, Bucket, Access Key, and Secret Key are required.');
        return;
      }
      onSaveConnection(providerId, `${creds.s3Bucket.trim()} (${creds.s3Region || 'us-east-1'})`, {
        ...creds,
        s3Endpoint: creds.s3Endpoint.trim(),
        s3Bucket: creds.s3Bucket.trim(),
        s3Region: creds.s3Region?.trim() || 'us-east-1',
        s3Prefix: creds.s3Prefix?.trim() || 'pustak-hub',
      });
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-[75] flex items-center justify-center p-2.5 sm:p-4 bg-black/75 backdrop-blur-sm select-none">
      <form
        onSubmit={handleSubmit}
        className="m3-animate-in bg-[var(--surface)] border border-[var(--border)] rounded-[28px] w-full max-w-md flex flex-col shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-4 py-3.5 bg-[var(--surface2)] border-b border-[var(--border)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-[var(--amber)]" />
            <div>
              <h3 className="font-bold text-sm text-[var(--text)]">
                Connect {descriptor?.name || providerId}
              </h3>
              <p className="text-[10px] text-[var(--text3)]">{descriptor?.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="m3-press p-1.5 rounded-full hover:bg-[var(--surface3)] text-[var(--text2)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          {error && (
            <div className="p-2.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-400 text-[11px]">
              {error}
            </div>
          )}

          {providerId === 'dropbox' && (
            <>
              <div>
                <label className="block text-[10px] font-semibold text-[var(--text2)] mb-1">
                  Dropbox OAuth Access Token
                </label>
                <input
                  type="password"
                  required
                  value={creds.dropboxToken || ''}
                  onChange={(e) => setCreds({ ...creds, dropboxToken: e.target.value })}
                  placeholder="sl...."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[var(--text2)] mb-1">
                  App Folder Path
                </label>
                <input
                  type="text"
                  value={creds.dropboxFolder || '/Apps/PustakHub'}
                  onChange={(e) => setCreds({ ...creds, dropboxFolder: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-mono outline-none"
                />
              </div>
            </>
          )}

          {providerId === 'telegram' && (
            <>
              <div>
                <label className="block text-[10px] font-semibold text-[var(--text2)] mb-1">
                  Telegram Bot Token (@BotFather)
                </label>
                <input
                  type="password"
                  required
                  value={creds.telegramBotToken || ''}
                  onChange={(e) => setCreds({ ...creds, telegramBotToken: e.target.value })}
                  placeholder="123456789:ABC..."
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-mono outline-none"
                />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-[var(--text2)] mb-1">
                  Target Chat / Channel ID
                </label>
                <input
                  type="text"
                  required
                  value={creds.telegramChatId || ''}
                  onChange={(e) => setCreds({ ...creds, telegramChatId: e.target.value })}
                  placeholder="-1001234567890 or user ID"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-mono outline-none"
                />
              </div>
            </>
          )}

          {providerId === 'webdav' && (
            <>
              <div>
                <label className="block text-[10px] font-semibold text-[var(--text2)] mb-1">
                  WebDAV / Nextcloud Base URL
                </label>
                <input
                  type="url"
                  required
                  value={creds.webdavUrl || ''}
                  onChange={(e) => setCreds({ ...creds, webdavUrl: e.target.value })}
                  placeholder="https://cloud.example.com/remote.php/dav/files/user"
                  className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={creds.webdavUsername || ''}
                  onChange={(e) => setCreds({ ...creds, webdavUsername: e.target.value })}
                  placeholder="Username"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
                <input
                  type="password"
                  value={creds.webdavPassword || ''}
                  onChange={(e) => setCreds({ ...creds, webdavPassword: e.target.value })}
                  placeholder="App Password"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
              </div>
              <input
                type="text"
                value={creds.webdavFolder || 'PustakHub'}
                onChange={(e) => setCreds({ ...creds, webdavFolder: e.target.value })}
                placeholder="Subfolder (PustakHub)"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
              />
            </>
          )}

          {providerId === 'local_folder' && (
            <div className="space-y-2">
              <label className="block text-[10px] font-semibold text-[var(--text2)]">
                Local / Syncthing Directory
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={creds.localFolderName || 'Documents/PustakHub/Backups'}
                  onChange={(e) => setCreds({ ...creds, localFolderName: e.target.value })}
                  className="flex-1 px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-mono outline-none"
                />
                <button
                  type="button"
                  onClick={handlePickLocalSyncFolder}
                  className="m3-press px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--amber)] font-bold flex items-center gap-1 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5" /> Pick
                </button>
              </div>
            </div>
          )}

          {providerId === 'mega' && (
            <>
              <input
                type="url"
                required
                value={creds.megaBridgeUrl || ''}
                onChange={(e) => setCreds({ ...creds, megaBridgeUrl: e.target.value })}
                placeholder="MEGA WebDAV / rclone bridge HTTPS URL"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={creds.megaEmail || ''}
                  onChange={(e) => setCreds({ ...creds, megaEmail: e.target.value })}
                  placeholder="Account Email"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
                <input
                  type="password"
                  value={creds.megaPasswordHint || ''}
                  onChange={(e) => setCreds({ ...creds, megaPasswordHint: e.target.value })}
                  placeholder="Bridge Password"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
              </div>
            </>
          )}

          {providerId === 's3' && (
            <>
              <input
                type="url"
                required
                value={creds.s3Endpoint || ''}
                onChange={(e) => setCreds({ ...creds, s3Endpoint: e.target.value })}
                placeholder="https://s3.us-east-1.amazonaws.com or R2/MinIO HTTPS URL"
                className="w-full px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={creds.s3Bucket || ''}
                  onChange={(e) => setCreds({ ...creds, s3Bucket: e.target.value })}
                  placeholder="Bucket name"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
                <input
                  type="text"
                  value={creds.s3Region || 'us-east-1'}
                  onChange={(e) => setCreds({ ...creds, s3Region: e.target.value })}
                  placeholder="Region (auto / us-east-1)"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={creds.s3AccessKey || ''}
                  onChange={(e) => setCreds({ ...creds, s3AccessKey: e.target.value })}
                  placeholder="Access Key ID"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-mono outline-none"
                />
                <input
                  type="password"
                  required
                  value={creds.s3SecretKey || ''}
                  onChange={(e) => setCreds({ ...creds, s3SecretKey: e.target.value })}
                  placeholder="Secret Access Key"
                  className="px-3 py-2 rounded-xl bg-[var(--surface2)] border border-[var(--border)] text-[var(--text)] font-mono outline-none"
                />
              </div>
            </>
          )}
        </div>

        <div className="p-3.5 bg-[var(--surface2)] border-t border-[var(--border)] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="m3-press px-4 py-2 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-[var(--text2)] font-semibold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={testing}
            className="m3-press px-5 py-2 rounded-xl bg-[var(--amber)] text-[var(--amber-contrast)] font-extrabold cursor-pointer disabled:opacity-50"
          >
            {testing ? 'Verifying...' : 'Save & Connect'}
          </button>
        </div>
      </form>
    </div>
  );
};
