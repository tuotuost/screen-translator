'use strict';

const path = require('path');
const fs = require('fs');
const {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  Tray,
  Menu,
  nativeImage,
  screen
} = require('electron');
const { CHANNELS, HOTKEY_DEFAULT } = require('../shared/constants');
const store = require('./store');
const { captureFullscreen } = require('./capture');
const { recognize } = require('./ocr');
const { translateBatch } = require('./translate');
const { placeTranslations } = require('./layout');

let mainWindow = null;
let overlayWindow = null;
let tray = null;
let translating = false;

const isDev = process.argv.includes('--dev');

// Cloud / container Linux often lacks chrome sandbox privileges
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu-sandbox');

function preloadPath(name) {
  return path.join(__dirname, '..', 'preload', name);
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 420,
    height: 640,
    minWidth: 360,
    minHeight: 480,
    title: '屏幕翻译',
    show: false,
    webPreferences: {
      preload: preloadPath('main-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  mainWindow.once('ready-to-show', () => mainWindow.show());
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createOverlayWindow(displayBounds) {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
  }

  overlayWindow = new BrowserWindow({
    x: displayBounds.x,
    y: displayBounds.y,
    width: displayBounds.width,
    height: displayBounds.height,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    focusable: true,
    hasShadow: false,
    fullscreenable: false,
    webPreferences: {
      preload: preloadPath('overlay-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.loadFile(path.join(__dirname, '..', 'overlay', 'index.html'));

  overlayWindow.on('closed', () => {
    overlayWindow = null;
  });

  return overlayWindow;
}

function sendProgress(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(CHANNELS.TRANSLATE_PROGRESS, payload);
  }
}

async function runTranslateFullscreen() {
  if (translating) {
    sendProgress({ stage: 'busy', message: '正在翻译中，请稍候…' });
    return;
  }
  translating = true;
  const started = Date.now();

  try {
    sendProgress({ stage: 'capture', message: '正在截取全屏…' });
    // Hide control window briefly so it is less likely to dominate OCR
    const wasVisible = mainWindow && mainWindow.isVisible();
    if (wasVisible) mainWindow.hide();
    await new Promise((r) => setTimeout(r, 180));

    const shot = await captureFullscreen();
    if (wasVisible && mainWindow && !mainWindow.isDestroyed()) mainWindow.show();

    sendProgress({ stage: 'ocr', message: '正在识别英文…' });
    const settings = store.getSettings();
    const lines = await recognize(shot.path, { lang: settings.ocrLang || 'eng' });

    if (!lines.length) {
      throw new Error('未识别到英文文本。请确认屏幕上有清晰英文，且已安装 Tesseract。');
    }

    sendProgress({
      stage: 'translate',
      message: `识别到 ${lines.length} 处英文，正在翻译…`,
      total: lines.length
    });

    const map = await translateBatch(
      lines.map((l) => l.text),
      (done, total) => {
        sendProgress({
          stage: 'translate',
          message: `翻译中 ${done}/${total}…`,
          done,
          total
        });
      }
    );

    const failed = lines.filter((l) => !map.get(l.text));
    if (failed.length === lines.length) {
      const sampleErr =
        map.get(`__error__:${failed[0].text}`) || '翻译服务不可用';
      throw new Error(`翻译失败：${sampleErr}。请检查网络或在设置中配置翻译接口。`);
    }

    const enriched = lines.map((l) => ({
      ...l,
      zh: map.get(l.text) || null
    }));

    const display = screen.getPrimaryDisplay();
    const placed = placeTranslations(
      enriched.filter((e) => e.zh),
      shot.width || display.size.width,
      shot.height || display.size.height
    );

    const bounds = display.bounds;
    createOverlayWindow(bounds);

    await new Promise((resolve) => {
      overlayWindow.webContents.once('did-finish-load', resolve);
      if (!overlayWindow.webContents.isLoading()) resolve();
    });

    overlayWindow.webContents.send(CHANNELS.OVERLAY_SHOW, {
      items: placed,
      screen: { width: bounds.width, height: bounds.height },
      meta: {
        elapsedMs: Date.now() - started,
        ocrCount: lines.length,
        translatedCount: placed.length,
        skipped: failed.length
      }
    });

    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS.TRANSLATE_DONE, {
        ocrCount: lines.length,
        translatedCount: placed.length,
        skipped: failed.length,
        elapsedMs: Date.now() - started
      });
    }

    try {
      fs.unlinkSync(shot.path);
    } catch (_) {
      /* ignore */
    }
  } catch (err) {
    const message = err?.message || String(err);
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.show();
      mainWindow.webContents.send(CHANNELS.TRANSLATE_ERROR, { message });
    }
  } finally {
    translating = false;
  }
}

function registerHotkey() {
  globalShortcut.unregisterAll();
  const settings = store.getSettings();
  const hotkey = settings.hotkey || HOTKEY_DEFAULT;
  const ok = globalShortcut.register(hotkey, () => {
    runTranslateFullscreen();
  });
  if (!ok && mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(CHANNELS.TRANSLATE_ERROR, {
      message: `全局热键注册失败：${hotkey}（可能被占用）`
    });
  }
}

function createTray() {
  const icon = nativeImage.createEmpty();
  // 16x16 simple tray fallback
  const size = 16;
  const buf = Buffer.alloc(size * size * 4, 0);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      buf[i] = 30;
      buf[i + 1] = 30;
      buf[i + 2] = 30;
      buf[i + 3] = x > 2 && x < 13 && y > 2 && y < 13 ? 255 : 0;
    }
  }
  tray = new Tray(nativeImage.createFromBuffer(buf, { width: size, height: size }));
  tray.setToolTip('屏幕翻译');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '翻译全屏', click: () => runTranslateFullscreen() },
      { label: '显示主窗口', click: () => mainWindow?.show() },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() }
    ])
  );
  tray.on('click', () => mainWindow?.show());
}

function wireIpc() {
  ipcMain.handle(CHANNELS.TRANSLATE_FULLSCREEN, async () => {
    await runTranslateFullscreen();
    return { ok: true };
  });

  ipcMain.handle(CHANNELS.GET_SETTINGS, () => store.getSettings());
  ipcMain.handle(CHANNELS.SAVE_SETTINGS, (_e, partial) => {
    const next = store.saveSettings(partial || {});
    registerHotkey();
    return next;
  });

  ipcMain.handle(CHANNELS.GET_WORDBOOK, () => store.getWordbook());
  ipcMain.handle(CHANNELS.ADD_WORD, (_e, entry) => store.addWord(entry || {}));
  ipcMain.handle(CHANNELS.REMOVE_WORD, (_e, id) => store.removeWord(id));

  ipcMain.on(CHANNELS.OVERLAY_CLOSE, () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) overlayWindow.close();
  });

  ipcMain.handle(CHANNELS.OVERLAY_ADD_WORD, (_e, entry) => {
    const result = store.addWord(entry || {});
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(CHANNELS.GET_WORDBOOK, result.list);
    }
    return result;
  });
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    // Linux cloud / CI often need no-sandbox
    createMainWindow();
    createTray();
    wireIpc();
    registerHotkey();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
