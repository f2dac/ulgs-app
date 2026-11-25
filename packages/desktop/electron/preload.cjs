const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('llmgw', {
  apiBase: process.env.LLMGW_API || 'http://127.0.0.1:3456',
  pickFolders: () => ipcRenderer.invoke('pick-folders'),
})
