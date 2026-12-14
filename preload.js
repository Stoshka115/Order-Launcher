const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcherAPI', {
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),
  selectDirectory: (defaultPath) => ipcRenderer.invoke('select-directory', defaultPath),
  selectBgImage: () => ipcRenderer.invoke('select-bg-image'),
  openExternal: (url) => ipcRenderer.send('open-external', url),
  openGameFolder: (dir) => ipcRenderer.invoke('open-game-folder', dir),
  getBgImages: () => ipcRenderer.invoke('get-bg-images'),
  launchGame: (data) => ipcRenderer.invoke('launch-game', data),
  installUpdate: (info) => ipcRenderer.invoke('install-launcher-update', info),
  onUpdateAvailable: (callback) => ipcRenderer.on('update-available', (_, info) => callback(info)),
  onStatus: (callback) => ipcRenderer.on('launch-status', (_, payload) => callback(payload)),
  onDirUpdated: (callback) => ipcRenderer.on('dir-updated', (_, dir) => callback(dir)),
  minimize: () => ipcRenderer.send('window-minimize'),
  toggleMaximize: () => ipcRenderer.send('window-toggle-maximize'),
  onMaximizedChange: (callback) => ipcRenderer.on('window-maximized', (_, isMax) => callback(isMax)),
  close: () => ipcRenderer.send('window-close')
});
