const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('launcherAPI', {
  getConfig: () => ipcRenderer.invoke('get-config'),
  saveConfig: (config) => ipcRenderer.invoke('save-config', config),
  selectDirectory: (defaultPath) => ipcRenderer.invoke('select-directory', defaultPath),
  launchGame: (data) => ipcRenderer.invoke('launch-game', data),
  onStatus: (callback) => ipcRenderer.on('launch-status', (_, payload) => callback(payload)),
  onDirUpdated: (callback) => ipcRenderer.on('dir-updated', (_, dir) => callback(dir)),
  minimize: () => ipcRenderer.send('window-minimize'),
  close: () => ipcRenderer.send('window-close')
});
