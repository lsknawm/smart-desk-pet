const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('electronAPI', {
  isElectron: true,
  setAlwaysOnTop: (enabled) => ipcRenderer.invoke('window:set-always-on-top', Boolean(enabled)),
  setMode: (mode) => ipcRenderer.invoke('window:set-mode', mode),
  resizePet: (expanded) => ipcRenderer.invoke('window:resize-pet', { expanded: Boolean(expanded) }),
  moveBy: (dx, dy) => ipcRenderer.invoke('window:move-by', { dx, dy }),
  notify: (title, body) => ipcRenderer.invoke('app:notify', { title, body }),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
})
