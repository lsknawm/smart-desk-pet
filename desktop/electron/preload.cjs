const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('window:set-always-on-top', Boolean(enabled)),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
})
