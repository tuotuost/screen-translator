'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const { CHANNELS } = require('../shared/constants');

contextBridge.exposeInMainWorld('pickerApi', {
  confirm: (rect) => ipcRenderer.send(CHANNELS.PICKER_CONFIRM, rect),
  cancel: () => ipcRenderer.send(CHANNELS.PICKER_CANCEL)
});
