export interface LocalStorageMetadata {
  mode: 'electron_disk' | 'windows_folder' | 'browser_local';
  isElectron: boolean;
  dataDir?: string;
  storeFilePath?: string;
  folderName?: string;
  folderSyncSupported: boolean;
  lastSavedAt?: string;
}

interface StoredMetaEnvelope {
  _localUpdatedAt?: string;
  _localRevision?: number;
}

const FOLDER_HANDLE_DB = 'quan_ly_tap_hoa_windows_storage_v1';
const FOLDER_HANDLE_STORE = 'handles';
const FOLDER_HANDLE_KEY = 'windows_backup_dir';
const SYNC_FILENAME = 'quan-ly-tap-hoa-data.json';

export function isWindowsFolderSyncSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function' &&
    typeof indexedDB !== 'undefined'
  );
}

export function extractStateTimestampMs(rawJson: string | null | undefined): number {
  if (!rawJson) return 0;
  try {
    const parsed = JSON.parse(rawJson) as StoredMetaEnvelope;
    if (typeof parsed._localUpdatedAt === 'string') {
      const t = Date.parse(parsed._localUpdatedAt);
      if (Number.isFinite(t)) return t;
    }
    if (typeof parsed._localRevision === 'number' && Number.isFinite(parsed._localRevision)) {
      return parsed._localRevision;
    }
    return 1; // Valid JSON without timestamp
  } catch {
    return 0;
  }
}

export function pickAuthoritativePayload(params: {
  browserRaw: string | null;
  diskRaw: string | null;
}): { source: 'disk' | 'browser' | 'none'; payload: string | null } {
  const { browserRaw, diskRaw } = params;
  const hasDisk = Boolean(diskRaw && diskRaw.trim());
  const hasBrowser = Boolean(browserRaw && browserRaw.trim());

  if (!hasDisk && !hasBrowser) return { source: 'none', payload: null };
  if (hasDisk && !hasBrowser) return { source: 'disk', payload: diskRaw! };
  if (!hasDisk && hasBrowser) return { source: 'browser', payload: browserRaw! };

  const diskTs = extractStateTimestampMs(diskRaw);
  const browserTs = extractStateTimestampMs(browserRaw);
  if (diskTs >= browserTs && diskTs > 0) {
    return { source: 'disk', payload: diskRaw! };
  }
  return { source: 'browser', payload: browserRaw! };
}

export function attachLocalSaveTimestamp<T extends object>(state: T, revision: number): string {
  return JSON.stringify({
    ...state,
    _localUpdatedAt: new Date().toISOString(),
    _localRevision: revision,
  });
}

function openHandleDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(FOLDER_HANDLE_DB, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(FOLDER_HANDLE_STORE)) {
        db.createObjectStore(FOLDER_HANDLE_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Không mở được IndexedDB.'));
  });
}

async function getSavedDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  if (!isWindowsFolderSyncSupported()) return null;
  try {
    const db = await openHandleDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(FOLDER_HANDLE_STORE, 'readonly');
      const req = tx.objectStore(FOLDER_HANDLE_STORE).get(FOLDER_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle | undefined) ?? null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

async function saveDirectoryHandle(handle: FileSystemDirectoryHandle | null): Promise<void> {
  if (!isWindowsFolderSyncSupported()) return;
  try {
    const db = await openHandleDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(FOLDER_HANDLE_STORE, 'readwrite');
      const store = tx.objectStore(FOLDER_HANDLE_STORE);
      const req = handle ? store.put(handle, FOLDER_HANDLE_KEY) : store.delete(FOLDER_HANDLE_KEY);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Ignore handle persistence errors
  }
}

export async function getInitialWindowsStorageMetadata(): Promise<LocalStorageMetadata> {
  const folderSyncSupported = isWindowsFolderSyncSupported();
  if (typeof window !== 'undefined' && window.desktopRuntime?.isElectron) {
    try {
      const info = await window.desktopRuntime.getLocalStorageInfo?.();
      return {
        mode: 'electron_disk',
        isElectron: true,
        dataDir: info?.dataDir,
        storeFilePath: info?.storeFilePath,
        folderSyncSupported: false,
      };
    } catch {
      return {
        mode: 'electron_disk',
        isElectron: true,
        folderSyncSupported: false,
      };
    }
  }

  const savedDir = await getSavedDirectoryHandle();
  if (savedDir) {
    return {
      mode: 'windows_folder',
      isElectron: false,
      folderName: savedDir.name,
      folderSyncSupported,
    };
  }

  return {
    mode: 'browser_local',
    isElectron: false,
    folderSyncSupported,
  };
}

export async function loadFromDesktopDisk(): Promise<{
  payload: string | null;
  dataDir?: string;
  storeFilePath?: string;
}> {
  if (typeof window === 'undefined' || !window.desktopRuntime?.loadLocalStore) {
    return { payload: null };
  }
  try {
    const res = await window.desktopRuntime.loadLocalStore();
    if (!res.ok) return { payload: null };
    return {
      payload: res.payload,
      dataDir: res.dataDir,
      storeFilePath: res.storeFilePath,
    };
  } catch {
    return { payload: null };
  }
}

export async function persistToLocalWindowsStorage(
  jsonPayload: string,
  opts?: { sync?: boolean }
): Promise<{
  ok: boolean;
  savedAt?: string;
  mode: LocalStorageMetadata['mode'];
  folderName?: string;
  dataDir?: string;
  storeFilePath?: string;
}> {
  // 1. Electron Windows Desktop App -> write atomically directly to customer's Windows drive
  if (typeof window !== 'undefined') {
    if (opts?.sync && window.desktopRuntime?.saveLocalStoreSync) {
      try {
        const res = window.desktopRuntime.saveLocalStoreSync(jsonPayload);
        if (res.ok) {
          return {
            ok: true,
            savedAt: res.savedAt ?? new Date().toISOString(),
            mode: 'electron_disk',
            dataDir: res.dataDir,
            storeFilePath: res.storeFilePath,
          };
        }
      } catch {
        // Fall through to async path
      }
    }
    if (window.desktopRuntime?.saveLocalStore) {
      try {
        const res = await window.desktopRuntime.saveLocalStore(jsonPayload);
        if (res.ok) {
          return {
            ok: true,
            savedAt: res.savedAt ?? new Date().toISOString(),
            mode: 'electron_disk',
            dataDir: res.dataDir,
            storeFilePath: res.storeFilePath,
          };
        }
      } catch {
        // Fall through cleanly
      }
    }
  }

  // 2. Chrome/Edge Windows Browser -> sync straight to linked Windows folder if granted
  const dirHandle = await getSavedDirectoryHandle();
  if (dirHandle) {
    try {
      const writablePermission = await (
        dirHandle as unknown as {
          queryPermission?: (desc: { mode: 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
        }
      ).queryPermission?.({ mode: 'readwrite' });

      if (writablePermission === 'granted') {
        const fileHandle = await dirHandle.getFileHandle(SYNC_FILENAME, { create: true });
        const writable = await fileHandle.createWritable();
        await writable.write(jsonPayload);
        await writable.close();
        return {
          ok: true,
          savedAt: new Date().toISOString(),
          mode: 'windows_folder',
          folderName: dirHandle.name,
        };
      }
    } catch {
      // Permission expired or folder moved — browser localStorage still intact
    }
  }

  return {
    ok: true,
    savedAt: new Date().toISOString(),
    mode: 'browser_local',
  };
}

export async function linkAndSyncWindowsFolder(currentJsonPayload: string): Promise<{
  ok: boolean;
  folderName?: string;
  importedPayload?: string | null;
  message: string;
}> {
  if (!isWindowsFolderSyncSupported()) {
    return {
      ok: false,
      message:
        'Trình duyệt này không hỗ trợ ghi thẳng ra thư mục Windows. Hãy dùng Google Chrome / Microsoft Edge hoặc bản cài Windows (.exe).',
    };
  }

  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: { mode?: 'readwrite' }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    const dirHandle = await picker({ mode: 'readwrite' });
    await saveDirectoryHandle(dirHandle);

    // Check if an existing backup file exists in the chosen folder
    let importedPayload: string | null = null;
    try {
      const existingFileHandle = await dirHandle.getFileHandle(SYNC_FILENAME);
      const existingFile = await existingFileHandle.getFile();
      const text = await existingFile.text();
      if (text && text.trim()) {
        importedPayload = text;
      }
    } catch {
      // File doesn't exist yet in folder — will create below
    }

    const fileHandle = await dirHandle.getFileHandle(SYNC_FILENAME, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(currentJsonPayload);
    await writable.close();

    return {
      ok: true,
      folderName: dirHandle.name,
      importedPayload,
      message: `Đã kết nối thư mục "${dirHandle.name}" trên máy Windows. Mọi giao dịch sẽ được lưu đồng thời tại chỗ trên máy bạn.`,
    };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, message: '' };
    }
    return {
      ok: false,
      message:
        err instanceof Error
          ? `Không thể kết nối thư mục Windows: ${err.message}`
          : 'Không thể kết nối thư mục Windows.',
    };
  }
}

export async function unlinkWindowsSyncFolder(): Promise<void> {
  await saveDirectoryHandle(null);
}

export async function openElectronLocalDataFolder(): Promise<boolean> {
  if (typeof window === 'undefined' || !window.desktopRuntime?.openLocalDataFolder) {
    return false;
  }
  return window.desktopRuntime.openLocalDataFolder();
}
