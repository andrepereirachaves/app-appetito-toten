const { contextBridge, ipcRenderer } = require('electron');

// Somente a janela administrativa local usa este preload; o processo
// principal recusa chamadas de qualquer outra origem.
contextBridge.exposeInMainWorld('totemAdmin', {
  submitPassword: (password) => ipcRenderer.invoke('totem:admin-verify-exit', password),
  cancel: () => ipcRenderer.send('totem:admin-cancel'),
  // iFood distribuído local (OC-08B): status e autorização sem sair do quiosque.
  ifoodGetStatus: () => ipcRenderer.invoke('totem:ifood-get-status'),
  ifoodStartAuthorization: () => ipcRenderer.invoke('totem:ifood-start-authorization'),
  ifoodCompleteAuthorization: (code) =>
    ipcRenderer.invoke('totem:ifood-complete-authorization', code),
  ifoodSaveCredentials: (clientId, clientSecret) =>
    ipcRenderer.invoke('totem:ifood-save-credentials', clientId, clientSecret),
  ifoodSaveNucleoToken: (token) => ipcRenderer.invoke('totem:ifood-save-nucleo-token', token),
});
