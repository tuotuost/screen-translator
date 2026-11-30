'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');
const { promisify } = require('util');
const { desktopCapturer, screen, nativeImage } = require('electron');

const execFileAsync = promisify(execFile);

async function captureWithScreenshotDesktop(outPath) {
  const screenshot = require('screenshot-desktop');
  const img = await screenshot({ format: 'png' });
  fs.writeFileSync(outPath, img);
  return outPath;
}

async function captureWithDesktopCapturer(outPath) {
  const primary = screen.getPrimaryDisplay();
  const { width, height } = primary.size;
  const scale = primary.scaleFactor || 1;
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: {
      width: Math.round(width * scale),
      height: Math.round(height * scale)
    }
  });
  if (!sources.length) throw new Error('无法获取屏幕源');
  const png = sources[0].thumbnail.toPNG();
  fs.writeFileSync(outPath, png);
  return outPath;
}

async function captureWithImport(outPath) {
  await execFileAsync('import', ['-window', 'root', outPath]);
  return outPath;
}

/**
 * Capture the primary (full) screen once to a temp PNG.
 * Tries several backends for Linux/Windows robustness.
 */
async function captureFullscreen() {
  const outPath = path.join(
    os.tmpdir(),
    `screen-translator-${Date.now()}.png`
  );

  const errors = [];
  for (const fn of [captureWithScreenshotDesktop, captureWithDesktopCapturer, captureWithImport]) {
    try {
      await fn(outPath);
      if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
        const img = nativeImage.createFromPath(outPath);
        const size = img.getSize();
        return { path: outPath, width: size.width, height: size.height };
      }
    } catch (err) {
      errors.push(`${fn.name}: ${err.message}`);
    }
  }
  throw new Error(`截屏失败：${errors.join(' | ')}`);
}

module.exports = { captureFullscreen };
