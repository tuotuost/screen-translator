'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');
const os = require('os');

const execFileAsync = promisify(execFile);

function findTesseract() {
  const candidates = [
    process.env.TESSERACT_PATH,
    'tesseract',
    'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
    'C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe'
  ].filter(Boolean);

  for (const bin of candidates) {
    try {
      // sync check via which-like: just return and let exec fail later if missing
      return bin;
    } catch (_) {
      /* continue */
    }
  }
  return 'tesseract';
}

/**
 * Parse Tesseract TSV (level 5 = word) into boxes.
 */
function parseTsv(tsv) {
  const lines = tsv.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const header = lines[0].split('\t');
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const words = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('\t');
    const level = Number(cols[idx.level]);
    if (level !== 5) continue;
    const text = (cols[idx.text] || '').trim();
    if (!text) continue;
    const conf = Number(cols[idx.conf]);
    if (!Number.isFinite(conf) || conf < 40) continue;
    // Keep lines that look like English / Latin UI text
    if (!/[A-Za-z]/.test(text)) continue;

    words.push({
      text,
      left: Number(cols[idx.left]),
      top: Number(cols[idx.top]),
      width: Number(cols[idx.width]),
      height: Number(cols[idx.height]),
      conf
    });
  }
  return words;
}

/**
 * Merge adjacent words on the same baseline into phrases/lines.
 * Helps place one Chinese label beside a menu item rather than per glyph.
 */
function mergeIntoLines(words, maxGapX = 18) {
  if (!words.length) return [];
  const sorted = [...words].sort((a, b) => a.top - b.top || a.left - b.left);
  const lines = [];
  let current = null;

  for (const w of sorted) {
    if (!current) {
      current = { ...w, words: [w] };
      continue;
    }
    const sameLine =
      Math.abs(w.top - current.top) < Math.max(10, current.height * 0.55);
    const closeX = w.left - (current.left + current.width) < maxGapX;
    if (sameLine && closeX) {
      const right = Math.max(current.left + current.width, w.left + w.width);
      current.text = `${current.text} ${w.text}`.replace(/\s+/g, ' ').trim();
      current.width = right - current.left;
      current.height = Math.max(current.height, w.height);
      current.top = Math.min(current.top, w.top);
      current.words.push(w);
    } else {
      lines.push(current);
      current = { ...w, words: [w] };
    }
  }
  if (current) lines.push(current);
  return lines;
}

async function runTesseract(imagePath, lang = 'eng') {
  const bin = findTesseract();
  const base = path.join(os.tmpdir(), `st-ocr-${Date.now()}`);
  const tsvPath = `${base}.tsv`;

  try {
    await execFileAsync(
      bin,
      [imagePath, base, '-l', lang, '--psm', '11', 'tsv'],
      { maxBuffer: 20 * 1024 * 1024 }
    );
  } catch (err) {
    const msg = err.message || String(err);
    if (/ENOENT|not found|不是内部或外部命令/i.test(msg)) {
      throw new Error(
        '未找到 Tesseract OCR。请安装：Windows 见 README；Linux: sudo apt install tesseract-ocr tesseract-ocr-eng'
      );
    }
    // tesseract sometimes exits non-zero but still writes TSV
    if (!fs.existsSync(tsvPath)) throw err;
  }

  if (!fs.existsSync(tsvPath)) {
    throw new Error('OCR 未生成结果文件');
  }
  const tsv = fs.readFileSync(tsvPath, 'utf8');
  try {
    fs.unlinkSync(tsvPath);
  } catch (_) {
    /* ignore */
  }
  return tsv;
}

/**
 * OCR image → array of { text, left, top, width, height, words? }
 */
async function recognize(imagePath, options = {}) {
  const lang = options.lang || 'eng';
  const tsv = await runTesseract(imagePath, lang);
  const words = parseTsv(tsv);
  const lines = mergeIntoLines(words);
  // Filter very short noise / single punctuation leftovers
  return lines.filter((l) => /[A-Za-z]{2,}/.test(l.text));
}

module.exports = { recognize, parseTsv, mergeIntoLines };
