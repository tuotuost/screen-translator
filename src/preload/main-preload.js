'use strict';

const { contextBridge, ipcRenderer } = require('electron');
const { CHANNELS } = require('../shared/constants');

contextBridge.exposeInMainWorld('api', {
  translateFullscreen: () => ipcRenderer.invoke(CHANNELS.TRANSLATE_FULLSCREEN),
  translateRegion: () => ipcRenderer.invoke(CHANNELS.TRANSLATE_REGION),
  translateLastRegion: () => ipcRenderer.invoke(CHANNELS.TRANSLATE_LAST_REGION),
  getLastRegion: () => ipcRenderer.invoke(CHANNELS.GET_LAST_REGION),
  getSettings: () => ipcRenderer.invoke(CHANNELS.GET_SETTINGS),
  saveSettings: (partial) => ipcRenderer.invoke(CHANNELS.SAVE_SETTINGS, partial),
  getWordbook: () => ipcRenderer.invoke(CHANNELS.GET_WORDBOOK),
  addWord: (entry) => ipcRenderer.invoke(CHANNELS.ADD_WORD, entry),
  removeWord: (id) => ipcRenderer.invoke(CHANNELS.REMOVE_WORD, id),
  onProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on(CHANNELS.TRANSLATE_PROGRESS, handler);
    return () => ipcRenderer.removeListener(CHANNELS.TRANSLATE_PROGRESS, handler);
  },
  onDone: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on(CHANNELS.TRANSLATE_DONE, handler);
    return () => ipcRenderer.removeListener(CHANNELS.TRANSLATE_DONE, handler);
  },
  onError: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on(CHANNELS.TRANSLATE_ERROR, handler);
    return () => ipcRenderer.removeListener(CHANNELS.TRANSLATE_ERROR, handler);
  },
  onWordbookUpdated: (cb) => {
    const handler = (_e, list) => cb(list);
    ipcRenderer.on(CHANNELS.GET_WORDBOOK, handler);
    return () => ipcRenderer.removeListener(CHANNELS.GET_WORDBOOK, handler);
  }
});
