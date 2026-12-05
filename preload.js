const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coolfy', {
  onState: (cb) => {
    ipcRenderer.removeAllListeners('state');
    ipcRenderer.on('state', (_, st) => {
      if (st && typeof st === 'object') cb(st);
    });
  },
});
