const { contextBridge, ipcRenderer } = require('electron');

const THROTTLE_MS = 400;
let lastSentAt = 0;

function notifyActivity() {
  const now = Date.now();
  if (now - lastSentAt < THROTTLE_MS) {
    return;
  }
  lastSentAt = now;
  ipcRenderer.send('totem:user-activity');
}

if (window.location.protocol === 'file:') {
  contextBridge.exposeInMainWorld('totemError', {
    retryNow: () => ipcRenderer.send('totem:retry-now'),
    getState: () => ipcRenderer.invoke('totem:get-error-state'),
    onCountdown: (callback) => {
      const listener = (_event, state) => callback(state);
      ipcRenderer.on('totem:error-countdown', listener);
      return () => ipcRenderer.removeListener('totem:error-countdown', listener);
    },
    getConfigErrors: () => ipcRenderer.invoke('totem:get-config-errors'),
  });
} else {
  // Conteudo web externo: nao expoe nenhuma API no window (contextIsolation ativo).
  for (const eventName of ['pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll']) {
    window.addEventListener(eventName, notifyActivity, { capture: true, passive: true });
  }
}
