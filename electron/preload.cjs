const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopRuntime', {
  isElectron: true,
  platform: process.platform,
  arch: process.arch,
  getLocalStorageInfo: () => ipcRenderer.invoke('local-store:info'),
  loadLocalStore: () => ipcRenderer.invoke('local-store:load'),
  saveLocalStore: (jsonString) => ipcRenderer.invoke('local-store:save', jsonString),
  saveLocalStoreSync: (jsonString) => ipcRenderer.sendSync('local-store:save-sync', jsonString),
  openLocalDataFolder: () => ipcRenderer.invoke('local-store:open-folder'),
  updater: {
    getState: () => ipcRenderer.invoke('exe-updater:get-state'),
    getConfig: () => ipcRenderer.invoke('exe-updater:get-config'),
    saveConfig: (patch) => ipcRenderer.invoke('exe-updater:save-config', patch),
    check: () => ipcRenderer.invoke('exe-updater:check'),
    download: () => ipcRenderer.invoke('exe-updater:download'),
    installAndRestart: () => ipcRenderer.invoke('exe-updater:install'),
    listBackups: () => ipcRenderer.invoke('exe-updater:list-backups'),
    openBackupsFolder: () => ipcRenderer.invoke('exe-updater:open-backups-folder'),
    onStateChange: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, nextState) => {
        callback(nextState);
      };
      ipcRenderer.on('exe-updater:state', listener);
      return () => {
        ipcRenderer.removeListener('exe-updater:state', listener);
      };
    },
  },
});
