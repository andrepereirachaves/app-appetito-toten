const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('totemAdmin', {
  submitPassword: (password) => ipcRenderer.invoke('totem:admin-verify-exit', password),
  cancel: () => ipcRenderer.send('totem:admin-cancel'),
});
