// Bridge between the settings window and the main process.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('vortex', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (data) => ipcRenderer.invoke('settings:save', data),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openBackgrounds: () => ipcRenderer.invoke('open-data-folder'),
  openReports: () => ipcRenderer.invoke('open-reports-folder'),
  pickWebcam: () => ipcRenderer.invoke('webcam:pick'),
  pickSshKey: () => ipcRenderer.invoke('noaa:pick-key'),
  pickFolder: () => ipcRenderer.invoke('noaa:pick-folder'),
  uploadStatus: () => ipcRenderer.invoke('noaa:upload-status'),
  checkForUpdates: () => ipcRenderer.invoke('check-updates'),
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  serialPorts: () => ipcRenderer.invoke('serial:list'),
  pickCumulus: () => ipcRenderer.invoke('cumulus:pick'),
  importCumulus: (units) => ipcRenderer.invoke('cumulus:import', units),
  onCumulusProgress: (fn) => ipcRenderer.on('cumulus:progress', (_e, msg) => fn(msg)),
  onTunnelStatus: (fn) => ipcRenderer.on('tunnel:status', (_e, s) => fn(s)),
});
