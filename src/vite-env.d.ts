/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

export interface DesktopLocalStoreInfo {
  isElectron: boolean;
  platform?: string;
  dataDir?: string;
  storeFilePath?: string;
  exists?: boolean;
}

export interface DesktopLocalStoreLoadResult {
  ok: boolean;
  dataDir?: string;
  storeFilePath?: string;
  payload: string | null;
  error?: string;
}

export interface DesktopLocalStoreSaveResult {
  ok: boolean;
  savedAt?: string;
  dataDir?: string;
  storeFilePath?: string;
  error?: string;
}

export type DesktopUpdaterStatus =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'ready'
  | 'installing'
  | 'error';

export interface DesktopUpdaterProgress {
  percent: number;
  transferred: number;
  total: number;
  speedBytesPerSec: number;
}

export interface DesktopUpdaterState {
  status: DesktopUpdaterStatus;
  currentVersion: string;
  isPortable: boolean;
  platform: string;
  source: 'github' | 'generic';
  availableVersion: string | null;
  releaseTag: string | null;
  releaseName: string | null;
  releaseDate: string | null;
  releaseNotes: string | null;
  assetName: string | null;
  assetSize: number | null;
  checksumType: 'sha512' | 'sha256' | null;
  downloadedFilePath: string | null;
  lastBackupPath: string | null;
  progress: DesktopUpdaterProgress | null;
  lastCheckedAt: string | null;
  message: string | null;
  error: string | null;
}

export interface DesktopUpdaterConfig {
  source: 'github' | 'generic';
  githubRepo: string;
  feedUrl: string;
  autoCheckOnStart: boolean;
  silentInstall: boolean;
  hasToken: boolean;
  tokenSource: 'local' | 'env' | 'none';
  canEncryptLocalToken: boolean;
  isPortable: boolean;
  currentVersion: string;
}

export interface DesktopUpdaterSaveConfigPatch {
  source?: 'github' | 'generic';
  githubRepo?: string;
  feedUrl?: string;
  autoCheckOnStart?: boolean;
  silentInstall?: boolean;
  authToken?: string;
  clearToken?: boolean;
}

export interface DesktopUpdaterBackupItem {
  name: string;
  size: number;
  createdAt: string;
}

export interface DesktopUpdaterBridge {
  getState: () => Promise<DesktopUpdaterState>;
  getConfig: () => Promise<DesktopUpdaterConfig>;
  saveConfig: (
    patch: DesktopUpdaterSaveConfigPatch
  ) => Promise<{ ok: boolean; config?: DesktopUpdaterConfig; error?: string }>;
  check: () => Promise<DesktopUpdaterState>;
  download: () => Promise<DesktopUpdaterState>;
  installAndRestart: () => Promise<{
    ok: boolean;
    portable?: boolean;
    backupPath?: string | null;
    installerPath?: string;
    message?: string;
    error?: string;
  }>;
  listBackups: () => Promise<{
    ok: boolean;
    backupsDir: string;
    backups: DesktopUpdaterBackupItem[];
    error?: string;
  }>;
  openBackupsFolder: () => Promise<boolean>;
  onStateChange: (callback: (state: DesktopUpdaterState) => void) => () => void;
}

export interface DesktopRuntimeBridge {
  isElectron: boolean;
  platform: string;
  arch: string;
  getLocalStorageInfo?: () => Promise<DesktopLocalStoreInfo>;
  loadLocalStore?: () => Promise<DesktopLocalStoreLoadResult>;
  saveLocalStore?: (jsonString: string) => Promise<DesktopLocalStoreSaveResult>;
  saveLocalStoreSync?: (jsonString: string) => DesktopLocalStoreSaveResult;
  openLocalDataFolder?: () => Promise<boolean>;
  updater?: DesktopUpdaterBridge;
}

declare global {
  interface Window {
    desktopRuntime?: DesktopRuntimeBridge;
  }
}
