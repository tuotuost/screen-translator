'use strict';

const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs');
const path = require('path');
const os = require('os');

const execFileAsync = promisify(execFile);

const MIN_CONF = 18;
const PSM_MODES = ['11', '6', '4', '3', '12'];

function findTesseract() {
  const candidates = [
    process.env.TESSERACT_PATH,
    'tesseract',
    'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
    'C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe'
  ].filter(Boolean);
  return candidates[0] || 'tesseract';
}

function findConvert() {
  return process.env.CONVERT_PATH || 'convert';
}

/**
 * Parse Tesseract TSV (level 5 = word) into boxes.
 * @param {string} tsv
 * @param {{ scale?: number }} opts  scale coords back if image was upscaled
 */
function parseTsv(tsv, opts = {}) {
  const scale = opts.scale || 1;
  const lines = tsv.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const header = lines[0].split('\t');
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const words = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = lines[i].split('\t');
    const level = Number(cols[idx.level]);
    if (level !== 5) continue;
    let text = (cols[idx.text] || '').trim();
    if (!text) continue;
    // Strip wrapping punctuation common in UI OCR noise
    text = text.replace(/^[|\[\(«"']+|[|\]\)»"':;,.]+$/g, '');
    if (!text) continue;
    const conf = Number(cols[idx.conf]);
    if (!Number.isFinite(conf) || conf < MIN_CONF) continue;
    if (!/[A-Za-z]/.test(text)) continue;
    // Drop pure symbols / very tiny OCR junk
    if (text.length === 1 && conf < 55) continue;

    words.push({
      text,
      left: Number(cols[idx.left]) / scale,
      top: Number(cols[idx.top]) / scale,
      width: Number(cols[idx.width]) / scale,
      height: Number(cols[idx.height]) / scale,
      conf
    });
  }
  return words;
}

/**
 * Cluster by row, sort left→right, then merge only tight inter-word gaps
 * (so "New Chat" merges, but spaced menu items "File  Edit" stay separate).
 */
function mergeIntoLines(words) {
  if (!words.length) return [];
  const sorted = [...words].sort((a, b) => a.top - b.top || a.left - b.left);
  const rows = [];
  for (const w of sorted) {
    const row = rows.find(
      (r) => Math.abs(r.top - w.top) < Math.max(12, Math.max(r.height, w.height) * 0.7)
    );
    if (row) {
      row.items.push(w);
      row.top = Math.min(row.top, w.top);
      row.height = Math.max(row.height, w.height);
    } else {
      rows.push({ top: w.top, height: w.height, items: [w] });
    }
  }

  const lines = [];
  for (const row of rows) {
    const ws = [...row.items].sort((a, b) => a.left - b.left);
    let current = null;
    for (const w of ws) {
      if (!current) {
        current = { ...w, words: [w] };
        continue;
      }
      const gap = w.left - (current.left + current.width);
      // Phrase gap ≈ letter spacing; menu gaps are wider
      const maxGap = Math.max(10, Math.min(20, current.height * 0.6));
      if (gap >= -4 && gap <= maxGap) {
        const right = Math.max(current.left + current.width, w.left + w.width);
        const left = Math.min(current.left, w.left);
        current.text = `${current.text} ${w.text}`.replace(/\s+/g, ' ').trim();
        current.left = left;
        current.width = right - left;
        current.height = Math.max(current.height, w.height);
        current.top = Math.min(current.top, w.top);
        current.conf = Math.min(current.conf ?? 100, w.conf ?? 100);
        current.words.push(w);
      } else {
        lines.push(current);
        current = { ...w, words: [w] };
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

function boxKey(b) {
  return `${Math.round(b.left / 4)}_${Math.round(b.top / 4)}_${(b.text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')}`;
}

function iou(a, b) {
  const ax2 = a.left + a.width;
  const ay2 = a.top + a.height;
  const bx2 = b.left + b.width;
  const by2 = b.top + b.height;
  const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(a.left, b.left));
  const iy = Math.max(0, Math.min(ay2, by2) - Math.max(a.top, b.top));
  const inter = ix * iy;
  if (inter <= 0) return 0;
  const union = a.width * a.height + b.width * b.height - inter;
  return union > 0 ? inter / union : 0;
}

function dedupeWords(words) {
  const byKey = new Map();
  for (const w of words) {
    const key = boxKey(w);
    const prev = byKey.get(key);
    if (!prev || w.conf > prev.conf) byKey.set(key, w);
  }
  const list = [...byKey.values()];
  // Second pass: near-duplicate boxes with similar text
  list.sort((a, b) => b.conf - a.conf);
  const kept = [];
  for (const w of list) {
    const norm = w.text.toLowerCase().replace(/\s+/g, ' ');
    const dup = kept.find((k) => {
      const kn = k.text.toLowerCase().replace(/\s+/g, ' ');
      return (kn === norm || kn.includes(norm) || norm.includes(kn)) && iou(k, w) > 0.35;
    });
    if (!dup) kept.push(w);
  }
  return kept;
}

async function preprocessImage(imagePath) {
  const outPath = path.join(
    os.tmpdir(),
    `st-ocr-prep-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.png`
  );
  const bin = findConvert();
  try {
    // Upscale + contrast helps sparse UI labels (sidebar, menus)
    await execFileAsync(
      bin,
      [
        imagePath,
        '-colorspace',
        'Gray',
        '-normalize',
        '-contrast-stretch',
        '1%x1%',
        '-sharpen',
        '0x1.2',
        '-resize',
        '200%',
        outPath
      ],
      { maxBuffer: 40 * 1024 * 1024 }
    );
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 100) {
      return { path: outPath, scale: 2, cleanup: true };
    }
  } catch (_) {
    /* fall through — use original */
  }
  return { path: imagePath, scale: 1, cleanup: false };
}

async function runTesseractOnce(imagePath, lang, psm) {
  const bin = findTesseract();
  const base = path.join(
    os.tmpdir(),
    `st-ocr-${Date.now()}-${psm}-${Math.random().toString(36).slice(2, 6)}`
  );
  const tsvPath = `${base}.tsv`;

  try {
    await execFileAsync(
      bin,
      [
        imagePath,
        base,
        '-l',
        lang,
        '--psm',
        String(psm),
        '-c',
        'preserve_interword_spaces=1',
        'tsv'
      ],
      { maxBuffer: 20 * 1024 * 1024 }
    );
  } catch (err) {
    const msg = err.message || String(err);
    if (/ENOENT|not found|不是内部或外部命令/i.test(msg)) {
      throw new Error(
        '未找到 Tesseract OCR。请安装：Windows 见 README；Linux: sudo apt install tesseract-ocr tesseract-ocr-eng'
      );
    }
    if (!fs.existsSync(tsvPath)) return '';
  }

  if (!fs.existsSync(tsvPath)) return '';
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
 * Runs preprocess + multiple PSM modes and merges detections.
 */
async function recognize(imagePath, options = {}) {
  const lang = options.lang || 'eng';
  const prep = await preprocessImage(imagePath);

  try {
    const allWords = [];
    // Run PSM modes sequentially to avoid thrashing; short-circuit not needed
    for (const psm of PSM_MODES) {
      const tsv = await runTesseractOnce(prep.path, lang, psm);
      if (!tsv) continue;
      allWords.push(...parseTsv(tsv, { scale: prep.scale }));
    }

    const words = dedupeWords(allWords);
    const lines = mergeIntoLines(words);

    // Keep phrases and short UI labels (e.g. "New Chat", "Help", "AI")
    return lines.filter((l) => {
      const t = l.text.trim();
      if (!/[A-Za-z]{2,}/.test(t)) return false;
      // Drop likely noise: long strings of consonants without vowels rarely UI
      if (t.length <= 2 && (l.conf || 0) < 30) return false;
      return true;
    });
  } finally {
    if (prep.cleanup) {
      try {
        fs.unlinkSync(prep.path);
      } catch (_) {
        /* ignore */
      }
    }
  }
}

module.exports = { recognize, parseTsv, mergeIntoLines, dedupeWords };
