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
});
