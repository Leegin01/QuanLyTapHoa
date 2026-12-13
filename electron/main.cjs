const { app, BrowserWindow, dialog, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let serverHandle = null;
let serverOrigin = '';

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
  const iconPath = path.join(app.getAppPath(), 'build', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1366,
    height: 820,
    minWidth: 1024,
    minHeight: 680,
    title: 'Quản Lý Tạp Hoá',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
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

app.whenReady().then(async () => {
  try {
    const appUrl = await bootEmbeddedServer();
    configureCounterHardwarePermissions();
    createWindow(appUrl);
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

app.on('window-all-closed', () => {
  if (serverHandle && typeof serverHandle.close === 'function') {
    serverHandle.close();
    serverHandle = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
