// Bridge between the settings window and the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vortex', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (data) => ipcRenderer.invoke('settings:save', data),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openBackgrounds: () => ipcRenderer.invoke('open-data-folder'),
  checkForUpdates: () => ipcRenderer.invoke('check-updates'),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  onTunnelStatus: (fn) => ipcRenderer.on('tunnel:status', (_e, s) => fn(s)),
});
