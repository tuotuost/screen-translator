'use strict';

const Store = require('electron-store');
const { HOTKEY_DEFAULT } = require('../shared/constants');

const store = new Store({
  name: 'screen-translator',
  defaults: {
    settings: {
      hotkey: HOTKEY_DEFAULT,
      translateProvider: 'mymemory',
      apiEndpoint: '',
      apiKey: '',
      ocrLang: 'eng'
    },
    wordbook: [],
    translationCache: {},
    lastRegion: null
  }
});

function getSettings() {
  return store.get('settings');
}

function saveSettings(partial) {
  const next = { ...getSettings(), ...partial };
  store.set('settings', next);
  return next;
}

function getWordbook() {
  return store.get('wordbook') || [];
}

function addWord(entry) {
  const list = getWordbook();
  const en = (entry.en || '').trim();
  const zh = (entry.zh || '').trim();
  // Wordbook entries are English–Chinese pairs (en required)
  if (!en) return { list, added: false };
  const key = `${en.toLowerCase()}|${zh}`;
  if (list.some((w) => `${(w.en || '').toLowerCase()}|${w.zh || ''}` === key)) {
    return { list, added: false };
  }
  const item = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    en,
    zh,
    createdAt: new Date().toISOString()
  };
  list.unshift(item);
  store.set('wordbook', list);
  return { list, added: true, item };
}

function removeWord(id) {
  const list = getWordbook().filter((w) => w.id !== id);
  store.set('wordbook', list);
  return list;
}

function getCache() {
  return store.get('translationCache') || {};
}

function setCacheEntry(en, zh) {
  const cache = getCache();
  cache[en] = zh;
  // keep cache bounded
  const keys = Object.keys(cache);
  if (keys.length > 2000) {
    for (const k of keys.slice(0, keys.length - 1500)) delete cache[k];
  }
  store.set('translationCache', cache);
}

function getLastRegion() {
  return store.get('lastRegion') || null;
}

function setLastRegion(region) {
  if (!region) {
    store.set('lastRegion', null);
    return null;
  }
  const next = {
    x: Math.round(region.x),
    y: Math.round(region.y),
    width: Math.round(region.width),
    height: Math.round(region.height)
  };
  store.set('lastRegion', next);
  return next;
}

module.exports = {
  getSettings,
  saveSettings,
  getWordbook,
  addWord,
  removeWord,
  getCache,
  setCacheEntry,
  getLastRegion,
  setLastRegion
};
