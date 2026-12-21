const { app, BrowserWindow, dialog, ipcMain, safeStorage, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createDesktopUpdater } = require('./updater.cjs');

let mainWindow = null;
let serverHandle = null;
let serverOrigin = '';
let desktopUpdater = null;

const singleInstanceLock = app.requestSingleInstanceLock();
if (!singleInstanceLock) {
  app.quit();
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function getLocalStorePaths() {
  const baseDir = path.join(app.getPath('userData'), 'QuanLyTapHoa-Data');
  fs.mkdirSync(baseDir, { recursive: true });
  return {
    dataDir: baseDir,
    storeFilePath: path.join(baseDir, 'store-data.json'),
    backupFilePath: path.join(baseDir, 'store-data.backup.json'),
  };
}

function saveLocalStoreToDisk(jsonString) {
  if (typeof jsonString !== 'string' || !jsonString.trim()) {
    return { ok: false, error: 'Dữ liệu lưu trống hoặc không hợp lệ.' };
  }
  if (Buffer.byteLength(jsonString, 'utf8') > 50 * 1024 * 1024) {
    return { ok: false, error: 'Dung lượng dữ liệu vượt quá giới hạn 50MB.' };
  }
  try {
    JSON.parse(jsonString);
  } catch {
    return { ok: false, error: 'Chuỗi JSON dữ liệu không hợp lệ.' };
  }

  const paths = getLocalStorePaths();
  const tmpPath = `${paths.storeFilePath}.tmp`;
  try {
    if (fs.existsSync(paths.storeFilePath)) {
      fs.copyFileSync(paths.storeFilePath, paths.backupFilePath);
    }
    fs.writeFileSync(tmpPath, jsonString, 'utf8');
    fs.renameSync(tmpPath, paths.storeFilePath);
    return {
      ok: true,
      savedAt: new Date().toISOString(),
      dataDir: paths.dataDir,
      storeFilePath: paths.storeFilePath,
    };
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {
      // ignore cleanup error
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Không ghi được tệp dữ liệu trên Windows.',
    };
  }
}

function registerLocalStoreIpc() {
  ipcMain.handle('local-store:info', () => {
    const paths = getLocalStorePaths();
    return {
      isElectron: true,
      platform: process.platform,
      dataDir: paths.dataDir,
      storeFilePath: paths.storeFilePath,
      exists: fs.existsSync(paths.storeFilePath),
    };
  });

  ipcMain.handle('local-store:load', () => {
    const paths = getLocalStorePaths();
    try {
      if (fs.existsSync(paths.storeFilePath)) {
        const raw = fs.readFileSync(paths.storeFilePath, 'utf8');
        if (raw && raw.trim()) {
          return {
            ok: true,
            dataDir: paths.dataDir,
            storeFilePath: paths.storeFilePath,
            payload: raw,
          };
        }
      }
      if (fs.existsSync(paths.backupFilePath)) {
        const backupRaw = fs.readFileSync(paths.backupFilePath, 'utf8');
        if (backupRaw && backupRaw.trim()) {
          return {
            ok: true,
            dataDir: paths.dataDir,
            storeFilePath: paths.storeFilePath,
            payload: backupRaw,
          };
        }
      }
      return {
        ok: true,
        dataDir: paths.dataDir,
        storeFilePath: paths.storeFilePath,
        payload: null,
      };
    } catch (err) {
      return {
        ok: false,
        dataDir: paths.dataDir,
        storeFilePath: paths.storeFilePath,
        payload: null,
        error: err instanceof Error ? err.message : 'Không đọc được tệp dữ liệu trên Windows.',
      };
    }
  });

  ipcMain.handle('local-store:save', (_event, jsonString) => {
    return saveLocalStoreToDisk(jsonString);
  });

  ipcMain.on('local-store:save-sync', (event, jsonString) => {
    event.returnValue = saveLocalStoreToDisk(jsonString);
  });

  ipcMain.handle('local-store:open-folder', async () => {
    const paths = getLocalStorePaths();
    const result = await shell.openPath(paths.dataDir);
    return !result;
  });
}

async function bootEmbeddedServer() {
  const rootDir = app.getAppPath();
  const distDir = path.join(rootDir, 'dist');
  const serverEntry = path.join(rootDir, 'dist-electron', 'server.mjs');

  process.env.NODE_ENV = 'production';
  process.env.ELECTRON_APP = '1';
  process.env.EMBEDDED_SERVER = '1';
  process.env.APP_ROOT_DIR = rootDir;
  process.env.APP_DIST_DIR = distDir;
  process.env.APP_DATA_DIR = app.getPath('userData');

  const mod = await import(pathToFileURL(serverEntry).href);
  if (typeof mod.startServer !== 'function') {
    throw new Error('Không tìm thấy startServer trong gói ứng dụng.');
  }

  const started = await mod.startServer({
    port: 3000,
    host: '127.0.0.1',
    staticDir: distDir,
    allowPortFallback: true,
  });

  serverHandle = started.server;
  serverOrigin = `http://${started.host}:${started.port}`;
  return serverOrigin;
}

function configureCounterHardwarePermissions() {
  const defaultSession = session.defaultSession;
  if (!defaultSession) return;

  defaultSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) => {
    if (!serverOrigin || !requestingOrigin.startsWith(serverOrigin)) {
      return false;
    }
    return ['media', 'usb', 'serial', 'hid'].includes(permission);
  });

  defaultSession.setDevicePermissionHandler((details) => {
    if (!serverOrigin || !details.origin?.startsWith(serverOrigin)) {
      return false;
    }
    return ['usb', 'serial', 'hid'].includes(details.deviceType);
  });
}

function createWindow(appUrl) {
  const icoPath = path.join(app.getAppPath(), 'build', 'icon.ico');
  const pngPath = path.join(app.getAppPath(), 'build', 'icon.png');
  const iconPath = fs.existsSync(icoPath)
    ? icoPath
    : fs.existsSync(pngPath)
      ? pngPath
      : undefined;
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'Quản Lý Tạp Hoá',
    icon: iconPath,
    autoHideMenuBar: true,
    backgroundColor: '#f8fafc',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const parsed = new URL(url);
      if (parsed.protocol === 'https:') {
        void shell.openExternal(parsed.toString());
      }
    } catch {
      // ignore invalid URLs
    }
    return { action: 'deny' };
  });

  void mainWindow.loadURL(appUrl);

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function closeEmbeddedServer() {
  if (serverHandle && typeof serverHandle.close === 'function') {
    try {
      serverHandle.close();
    } catch {
      // ignore close errors
    }
    serverHandle = null;
  }
}

app.whenReady().then(async () => {
  try {
    registerLocalStoreIpc();
    desktopUpdater = createDesktopUpdater({
      app,
      shell,
      safeStorage,
      getMainWindow: () => mainWindow,
      getLocalStorePaths,
    });
    desktopUpdater.registerIpc(ipcMain);
    const appUrl = await bootEmbeddedServer();
    configureCounterHardwarePermissions();
    createWindow(appUrl);
    desktopUpdater.scheduleAutoChecks();
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox('Không thể khởi động Quản Lý Tạp Hoá', msg);
    app.quit();
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0 && serverOrigin) {
    createWindow(serverOrigin);
  }
});

app.on('before-quit', () => {
  if (desktopUpdater) desktopUpdater.stopAutoChecks();
  closeEmbeddedServer();
});

app.on('window-all-closed', () => {
  closeEmbeddedServer();
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
