'use strict';

const root = document.getElementById('root');
const metaEl = document.getElementById('meta');
const toast = document.getElementById('toast');
let toastTimer = null;

function showToast(text) {
  toast.hidden = false;
  toast.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, 1400);
}

function render(payload) {
  root.innerHTML = '';
  const items = payload.items || [];
  metaEl.textContent = `译出 ${items.length} 处 · 点击中文加入单词本`;

  for (const item of items) {
    const wrap = document.createElement('div');
    wrap.className = 'item';

    const en = document.createElement('div');
    en.className = 'en';
    en.textContent = item.en;
    en.style.left = `${item.enBox.left}px`;
    en.style.top = `${item.enBox.top}px`;
    en.style.fontSize = `${Math.max(11, Math.round(item.enBox.height * 0.78))}px`;
    en.style.lineHeight = `${item.enBox.height}px`;

    const zh = document.createElement('button');
    zh.type = 'button';
    zh.className = 'zh';
    zh.textContent = item.zh;
    zh.title = `点击加入单词本：${item.en}`;
    zh.style.left = `${item.zhPos.x}px`;
    zh.style.top = `${item.zhPos.y}px`;
    zh.style.fontSize = `${item.zhPos.fontSize}px`;
    zh.style.lineHeight = '1.1';

    zh.addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const result = await window.overlayApi.addWord({ en: item.en, zh: item.zh });
      if (result.added) {
        zh.classList.add('added');
        showToast(`已加入单词本：${item.en}`);
      } else {
        showToast(`单词本已有：${item.en}`);
      }
    });

    // Absolute children relative to root, not wrap — place both on root
    root.appendChild(en);
    root.appendChild(zh);
  }
}

document.getElementById('btn-close').addEventListener('click', () => {
  window.overlayApi.close();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.overlayApi.close();
});

window.overlayApi.onShow((data) => {
  render(data || { items: [] });
});
