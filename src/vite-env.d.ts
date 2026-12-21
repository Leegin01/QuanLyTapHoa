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

export interface DesktopRuntimeBridge {
  isElectron: boolean;
  platform: string;
  arch: string;
  getLocalStorageInfo?: () => Promise<DesktopLocalStoreInfo>;
  loadLocalStore?: () => Promise<DesktopLocalStoreLoadResult>;
  saveLocalStore?: (jsonString: string) => Promise<DesktopLocalStoreSaveResult>;
  saveLocalStoreSync?: (jsonString: string) => DesktopLocalStoreSaveResult;
  openLocalDataFolder?: () => Promise<boolean>;
}

declare global {
  interface Window {
    desktopRuntime?: DesktopRuntimeBridge;
  }
}
