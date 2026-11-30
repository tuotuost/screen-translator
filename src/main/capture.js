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

/**
 * Capture a rectangular region (DIP coords relative to primary display bounds).
 * Internally captures fullscreen then crops, mapping DIP → bitmap pixels.
 */
async function captureRegion(region) {
  const display = screen.getPrimaryDisplay();
  const bounds = display.bounds;
  const full = await captureFullscreen();
  const scaleX = full.width / bounds.width;
  const scaleY = full.height / bounds.height;

  const sx = Math.max(0, Math.round(region.x * scaleX));
  const sy = Math.max(0, Math.round(region.y * scaleY));
  const sw = Math.max(1, Math.round(region.width * scaleX));
  const sh = Math.max(1, Math.round(region.height * scaleY));
  const width = Math.min(sw, full.width - sx);
  const height = Math.min(sh, full.height - sy);

  if (width < 8 || height < 8) {
    try {
      fs.unlinkSync(full.path);
    } catch (_) {
      /* ignore */
    }
    throw new Error('选区太小，请重新框选');
  }

  const img = nativeImage.createFromPath(full.path);
  const cropped = img.crop({ x: sx, y: sy, width, height });
  const outPath = path.join(
    os.tmpdir(),
    `screen-translator-region-${Date.now()}.png`
  );
  fs.writeFileSync(outPath, cropped.toPNG());
  try {
    fs.unlinkSync(full.path);
  } catch (_) {
    /* ignore */
  }

  const size = cropped.getSize();
  return {
    path: outPath,
    width: size.width,
    height: size.height,
    region: {
      x: Math.round(region.x),
      y: Math.round(region.y),
      width: Math.round(region.width),
      height: Math.round(region.height)
    }
  };
}

module.exports = { captureFullscreen, captureRegion };
