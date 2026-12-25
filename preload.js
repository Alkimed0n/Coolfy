const { contextBridge, ipcRenderer } = require('electron');

const ALLOWED_ACTIONS = new Set(['prev', 'toggle', 'next']);

contextBridge.exposeInMainWorld('coolfy', {
  onState: (cb) => {
    ipcRenderer.removeAllListeners('state');
    ipcRenderer.on('state', (_, st) => {
      if (st && typeof st === 'object') cb(st);
    });
  },
  control: (action) => {
    if (typeof action === 'string' && ALLOWED_ACTIONS.has(action)) {
      ipcRenderer.send('control', action);
    }
  },
});
