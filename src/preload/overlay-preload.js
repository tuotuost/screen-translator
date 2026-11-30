'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const { CHANNELS } = require('../shared/constants');

contextBridge.exposeInMainWorld('overlayApi', {
  onShow: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on(CHANNELS.OVERLAY_SHOW, handler);
    return () => ipcRenderer.removeListener(CHANNELS.OVERLAY_SHOW, handler);
  },
  close: () => ipcRenderer.send(CHANNELS.OVERLAY_CLOSE),
  addWord: (entry) => ipcRenderer.invoke(CHANNELS.OVERLAY_ADD_WORD, entry)
});
