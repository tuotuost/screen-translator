'use strict';

/**
 * Render demo PNGs from a real OCR→translate→layout pass + HTML fixture.
 * Writes:
 *   /tmp/mvp-overlay.png
 *   /tmp/mvp-wordbook.png
 *   /tmp/mvp-main-ui.png (optional chrome capture of control panel markup)
 */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

class MemoryStore {
  constructor(opts) {
    this.data = JSON.parse(JSON.stringify(opts.defaults || {}));
  }
  get(k) {
    return this.data[k];
  }
  set(k, v) {
    this.data[k] = v;
  }
}
const resolved = require.resolve('electron-store');
require.cache[resolved] = {
  id: resolved,
  filename: resolved,
  loaded: true,
  exports: MemoryStore
};

const { recognize } = require('../src/main/ocr');
const { translateBatch } = require('../src/main/translate');
const { placeTranslations } = require('../src/main/layout');

function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function buildOverlayHtml(imagePath, placed, width, height) {
  const itemsHtml = placed
    .map((item) => {
      const enSize = Math.max(11, Math.round(item.enBox.height * 0.78));
      return `
      <div class="en" style="left:${item.enBox.left}px;top:${item.enBox.top}px;font-size:${enSize}px;line-height:${item.enBox.height}px">${esc(item.en)}</div>
      <button class="zh" style="left:${item.zhPos.x}px;top:${item.zhPos.y}px;font-size:${item.zhPos.fontSize}px">${esc(item.zh)}</button>`;
    })
    .join('\n');

  // Embed screenshot as background so Chinese sits beside English like the product
  const b64 = fs.readFileSync(imagePath).toString('base64');
  return `<!DOCTYPE html>
<html><head><meta charset="UTF-8"/><style>
html,body{margin:0;width:${width}px;height:${height + 80}px;font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;background:#cfd5dc;}
.stage{position:relative;width:${width}px;height:${height}px;background:#e4e7eb url(data:image/png;base64,${b64}) left top/contain no-repeat;}
.en{position:absolute;color:#b0b4ba;font-weight:400;white-space:nowrap;text-shadow:0 0 6px rgba(255,255,255,.55);}
.zh{position:absolute;color:#111;font-weight:700;white-space:nowrap;border:0;background:transparent;padding:1px 4px;font-family:inherit;}
.caption{padding:14px 18px;color:#445;font-size:13px;}
</style></head>
<body>
<div class="stage">${itemsHtml}</div>
<div class="caption">真实流水线：Tesseract OCR → 离线词表/翻译 → 右侧叠字（浅灰原文 + 加粗黑译文）</div>
</body></html>`;
}

function buildWordbookHtml(entries) {
  const rows = entries
    .map(
      (e) =>
        `<li><div><div class="en">${esc(e.en)}</div><div class="zh">${esc(e.zh)}</div></div><span class="tag">已添加</span></li>`
    )
    .join('');
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"/>
<style>
html,body{margin:0;background:linear-gradient(165deg,#e8eef4,#f7fafc);font-family:"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;color:#14181f;}
.wrap{max-width:440px;margin:28px auto;padding:24px;}
.brand{font-size:28px;font-weight:700;}
.panel{margin-top:18px;background:rgba(255,255,255,.8);border-radius:14px;padding:18px;box-shadow:0 18px 40px rgba(20,40,70,.12);}
h2{margin:0 0 6px;font-size:16px;}
p{margin:0 0 12px;color:#5c6775;font-size:13px;}
ul{list-style:none;margin:0;padding:0;}
li{display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-bottom:1px solid #c9d3de;}
.en{font-size:12px;color:#9aa3ad;}
.zh{font-size:16px;font-weight:700;margin-top:2px;}
.tag{font-size:12px;color:#067647;font-weight:600;}
.toast{display:inline-block;background:#067647;color:#fff;padding:8px 12px;border-radius:10px;font-weight:600;font-size:13px;margin-bottom:12px;}
</style></head>
<body>
<div class="wrap">
  <div class="brand">屏幕翻译</div>
  <div class="panel">
    <div class="toast">已加入单词本：${esc(entries[0]?.en || 'File')}</div>
    <h2>单词本</h2>
    <p>在叠层上点击中文译文即可添加</p>
    <ul>${rows}</ul>
  </div>
</div>
</body></html>`;
}

function buildMainUiHtml() {
  return `<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="UTF-8"/>
<link rel="stylesheet" href="file://${path.join(__dirname, '../src/renderer/styles.css')}"/>
</head><body>
<div class="app">
  <header class="hero">
    <div class="brand">屏幕翻译</div>
    <p class="tagline">一键把全屏英文译成简体中文，边用边学</p>
  </header>
  <section class="primary">
    <button class="btn-primary" type="button">翻译全屏</button>
    <p class="hint">热键：Ctrl+Shift+T</p>
    <div class="status ok">完成：识别 4，译出 4（0s）</div>
  </section>
  <nav class="tabs"><button class="tab active">主页</button><button class="tab">单词本</button><button class="tab">设置</button></nav>
  <section class="panel active">
    <h2>使用说明</h2>
    <ol class="steps">
      <li>打开含英文界面的窗口</li>
      <li>点击「翻译全屏」或按下热键</li>
      <li>透明叠层会在英文旁显示中文</li>
      <li>点击译文可加入单词本；按 Esc 关闭叠层</li>
    </ol>
  </section>
</div>
</body></html>`;
}

function chromeShot(htmlPath, outPng, w, h) {
  const outDir = path.dirname(outPng);
  const base = path.basename(outPng, '.png');
  // Chrome headless screenshot
  execFileSync(
    'google-chrome',
    [
      '--headless=new',
      '--no-sandbox',
      '--disable-gpu',
      `--window-size=${w},${h}`,
      `--screenshot=${outPng}`,
      `file://${htmlPath}`
    ],
    { stdio: 'inherit' }
  );
}

async function main() {
  const img = '/tmp/menu-en.png';
  const lines = await recognize(img, { lang: 'eng' });
  const map = await translateBatch(lines.map((l) => l.text));
  const enriched = lines.map((l) => ({ ...l, zh: map.get(l.text) }));
  const placed = placeTranslations(
    enriched.filter((e) => e.zh),
    800,
    120
  );

  const overlayHtml = await buildOverlayHtml(img, placed, 800, 120);
  const overlayPath = '/tmp/mvp-overlay.html';
  fs.writeFileSync(overlayPath, overlayHtml);

  const wbEntries = placed.map((p) => ({ en: p.en, zh: p.zh }));
  const wbHtml = buildWordbookHtml(wbEntries);
  const wbPath = '/tmp/mvp-wordbook.html';
  fs.writeFileSync(wbPath, wbHtml);

  const mainHtml = buildMainUiHtml();
  const mainPath = '/tmp/mvp-main-ui.html';
  fs.writeFileSync(mainPath, mainHtml);

  chromeShot(overlayPath, '/tmp/mvp-overlay.png', 860, 240);
  chromeShot(wbPath, '/tmp/mvp-wordbook.png', 520, 640);
  chromeShot(mainPath, '/tmp/mvp-main-ui.png', 480, 720);

  console.log('wrote /tmp/mvp-overlay.png /tmp/mvp-wordbook.png /tmp/mvp-main-ui.png');
  console.log('placed', placed.length);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
