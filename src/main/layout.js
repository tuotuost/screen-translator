'use strict';

/**
 * Place Chinese translation to the right of each English box when space allows,
 * otherwise slightly below. Avoids heavy overlap with neighboring English boxes.
 */
function placeTranslations(items, screenWidth, screenHeight) {
  const placed = [];

  for (const item of items) {
    const en = item.text;
    const zh = item.zh;
    if (!zh) continue;

    const fontSize = Math.max(14, Math.min(28, Math.round(item.height * 1.15)));
    const approxZhWidth = Math.max(fontSize * zh.length * 0.95, 24);
    const gap = Math.max(8, Math.round(item.height * 0.35));

    let x = item.left + item.width + gap;
    let y = item.top + Math.max(0, Math.round((item.height - fontSize) / 2));
    let side = 'right';

    // If not enough room on the right, try below
    if (x + approxZhWidth > screenWidth - 8) {
      x = item.left;
      y = item.top + item.height + 2;
      side = 'below';
    }

    // Clamp
    x = Math.max(4, Math.min(x, screenWidth - approxZhWidth - 4));
    y = Math.max(4, Math.min(y, screenHeight - fontSize - 8));

    placed.push({
      en,
      zh,
      enBox: {
        left: item.left,
        top: item.top,
        width: item.width,
        height: item.height
      },
      zhPos: { x, y, fontSize, side },
      words: item.words || [{ text: en, left: item.left, top: item.top, width: item.width, height: item.height }]
    });
  }

  return placed;
}

module.exports = { placeTranslations };
