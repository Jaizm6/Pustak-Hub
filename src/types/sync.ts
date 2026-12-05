import { Book, ReadingGoal, Shelf, ThemeMode, VocabWord } from './book';

export type SyncProviderId =
  | 'gdrive'
  | 'dropbox'
  | 'telegram'
  | 'webdav'
  | 'local_folder'
  | 'mega'
  | 's3'
  | 'none';

export type ActiveProviderId = Exclude<SyncProviderId, 'none'>;

export type SyncIntervalMinutes = 1 | 2 | 5 | 15 | 30 | 60;
export type BackupSchedule = '6h' | '12h' | '24h' | '48h' | '7d' | 'manual';
export type NetworkRule = 'any' | 'wifi';

export interface SyncRules {
  activeProvider: SyncProviderId;
  autoSyncOnEdit: boolean;
  checkIntervalMinutes: SyncIntervalMinutes;
  network: NetworkRule;
  syncPassphrase?: string;
}

export interface BackupSnapshotRecord {
  id: string;
  filename: string;
  provider: ActiveProviderId;
  createdAt: string;
  sizeBytes: number;
  encrypted: boolean;
  hash: string;
  remoteFileId?: string;
  data?: string; // JSON string for local/offline restore when applicable
}

export interface BackupRules {
  destinations: ActiveProviderId[];
  schedule: BackupSchedule;
  dailyTime: string; // HH:mm
  localFolderPath: string;
  onlyIfChanged: boolean;
  encryptWithPassword: boolean;
  encryptionPassword?: string;
  network: NetworkRule;
  onlyWhileCharging: boolean;
  lastBackupHash?: string;
  lastBackupAt?: string;
  nextScheduledBackupAt?: number | null;
}

export interface ProviderCredentials {
  // Google Drive (isolated secondary Firebase Auth)
  gdriveEmail?: string;
  gdriveName?: string;
  gdriveAccessToken?: string;
  gdriveExpiresAt?: number;
  gdriveSyncFileId?: string;

  // Dropbox
  dropboxToken?: string;
  dropboxEmail?: string;
  dropboxFolder?: string;

  // Telegram Bot API
  telegramBotToken?: string;
  telegramChatId?: string;
  telegramLastSyncFileId?: string;
  telegramBotUsername?: string;

  // WebDAV / Nextcloud
  webdavUrl?: string;
  webdavUsername?: string;
  webdavPassword?: string;
  webdavFolder?: string;

  // Local / Syncthing folder
  localFolderName?: string;
  localMode?: 'fs_access' | 'download_fallback';

  // MEGA
  megaEmail?: string;
  megaBridgeUrl?: string;
  megaPasswordHint?: string;

  // S3 / MinIO
  s3Endpoint?: string;
  s3Region?: string;
  s3Bucket?: string;
  s3AccessKey?: string;
  s3SecretKey?: string;
  s3Prefix?: string;
}

export interface ProviderStatus {
  connected: boolean;
  accountLabel?: string;
  lastSyncedAt?: string;
  lastBackupAt?: string;
  lastError?: string | null;
  credentials: ProviderCredentials;
}

export type ProviderStatusMap = Record<ActiveProviderId, ProviderStatus>;

export interface SyncConflictRecord {
  id: string;
  bookId: string;
  title: string;
  detectedAt: string;
  copyBookId: string;
}

export interface PustakSyncPayload {
  version: 1;
  updatedAt: string;
  deviceId: string;
  books: Book[];
  shelves: Shelf[];
  vocabWords: VocabWord[];
  readingGoal: ReadingGoal;
  theme?: ThemeMode;
  appLogoId?: string;
  conflicts?: SyncConflictRecord[];
}

export interface ProReceipt {
  plan: 'monthly' | 'yearly';
  method: 'upi' | 'card' | 'license';
  referenceId: string;
  activatedAt: string;
  expiresAt: string;
}

export interface OwnerGatewayConfig {
  merchantUpiId: string;
  merchantName: string;
  razorpayMonthlyUrl: string;
  razorpayYearlyUrl: string;
  stripeUrl: string;
  lemonSqueezyUrl: string;
}

export interface CloudSubscriptionMeta {
  cloudOptInConnected: boolean;
  trialExplicitlyActivated: boolean;
  trialStartedAt: string | null;
  trialExpiresAt: string | null;
  localProReceipt: ProReceipt | null;
  ownerGatewayConfig: OwnerGatewayConfig;
}

export interface SyncStatusBannerState {
  status: 'idle' | 'syncing' | 'synced' | 'backing_up' | 'error';
  lastSyncedAt?: string;
  lastMessage?: string;
}
