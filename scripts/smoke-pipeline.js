'use strict';

/**
 * Headless smoke: OCR a PNG → translate → print layout JSON.
 * Usage: node scripts/smoke-pipeline.js [image.png]
 */

const path = require('path');
const fs = require('fs');

// Minimal stubs so store can load without Electron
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

require.cache[require.resolve('electron-store')] = {
  id: require.resolve('electron-store'),
  filename: require.resolve('electron-store'),
  loaded: true,
  exports: MemoryStore
};

// Avoid loading electron in capture — only OCR + translate + layout
const { recognize } = require('../src/main/ocr');
const { translateBatch } = require('../src/main/translate');
const { placeTranslations } = require('../src/main/layout');

async function main() {
  const img = process.argv[2] || '/tmp/menu-en.png';
  if (!fs.existsSync(img)) {
    console.error('missing image', img);
    process.exit(1);
  }
  console.log('OCR', img);
  const lines = await recognize(img, { lang: 'eng' });
  console.log('lines', lines.map((l) => l.text));
  const map = await translateBatch(lines.map((l) => l.text));
  const enriched = lines.map((l) => ({ ...l, zh: map.get(l.text) }));
  for (const e of enriched) console.log(`  ${e.text} → ${e.zh}`);
  const placed = placeTranslations(enriched.filter((e) => e.zh), 800, 120);
  console.log(JSON.stringify(placed, null, 2));
  fs.writeFileSync('/tmp/smoke-placed.json', JSON.stringify(placed, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
