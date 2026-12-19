// Arayüz ile ana süreç arasındaki tek kapı. Arayüz yalnızca bu iki fonksiyonu görür; API anahtarları buradan geçmez.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('debaterNative', {
  invoke: (method, args) => ipcRenderer.invoke('debater:invoke', method, args),
  onEvent(fn) {
    ipcRenderer.on('debater:event', (_e, name, data) => fn(name, data));
  },
});
