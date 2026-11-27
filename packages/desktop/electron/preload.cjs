const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('llmgw', {
  apiBase: process.env.LLMGW_API || 'http://127.0.0.1:3456',
  pickFolders: () => ipcRenderer.invoke('pick-folders'),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  setSettings: (patch) => ipcRenderer.invoke('set-settings', patch),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
})
