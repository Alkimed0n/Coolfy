const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('coolfy', {
  onRepaint: (cb) => ipcRenderer.on('repaint', () => cb()),
  onStatus: (cb) => ipcRenderer.on('status', (_, msg) => cb(msg)),
  onState: (cb) => ipcRenderer.on('state', (_, st) => cb(st)),
  skip: (n) => {
    if (Number.isInteger(n) && n >= 1 && n <= 10) ipcRenderer.send('skip', n);
  },
  hover: (on) => ipcRenderer.send('hover', Boolean(on)),
});
