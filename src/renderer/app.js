'use strict';

const statusEl = document.getElementById('status');
const btnTranslate = document.getElementById('btn-translate');
const btnRegion = document.getElementById('btn-region');
const btnLastRegion = document.getElementById('btn-last-region');
const lastRegionHint = document.getElementById('last-region-hint');
const hotkeyHint = document.getElementById('hotkey-hint');
const wordbookList = document.getElementById('wordbook-list');
const wordbookEmpty = document.getElementById('wordbook-empty');
const settingsMsg = document.getElementById('settings-msg');

function setStatus(text, kind = '') {
  statusEl.textContent = text || '';
  statusEl.className = `status${kind ? ` ${kind}` : ''}`;
}

function setBusy(busy) {
  btnTranslate.disabled = busy;
  btnRegion.disabled = busy;
  btnLastRegion.disabled = busy;
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.tab === name);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${name}`);
  });
}

document.querySelectorAll('.tab').forEach((tab) => {
  tab.addEventListener('click', () => switchTab(tab.dataset.tab));
});

btnTranslate.addEventListener('click', async () => {
  setBusy(true);
  setStatus('准备全屏翻译…');
  try {
    await window.api.translateFullscreen();
  } catch (err) {
    setStatus(err?.message || '启动翻译失败', 'error');
    setBusy(false);
  }
});

btnRegion.addEventListener('click', async () => {
  setBusy(true);
  setStatus('请拖拽框选翻译区域…');
  try {
    await window.api.translateRegion();
  } catch (err) {
    setStatus(err?.message || '启动区域翻译失败', 'error');
    setBusy(false);
  }
});

btnLastRegion.addEventListener('click', async () => {
  setBusy(true);
  setStatus('正在翻译上次区域…');
  try {
    await window.api.translateLastRegion();
  } catch (err) {
    setStatus(err?.message || '启动失败', 'error');
    setBusy(false);
  }
});

window.api.onProgress((data) => {
  setStatus(data.message || '');
});

window.api.onDone((data) => {
  setBusy(false);
  const modeLabel = data.mode === 'region' ? '区域' : '全屏';
  setStatus(
    `完成（${modeLabel}）：识别 ${data.ocrCount}，译出 ${data.translatedCount}` +
      (data.skipped ? `，跳过 ${data.skipped}` : '') +
      `（${Math.round((data.elapsedMs || 0) / 1000)}s）`,
    'ok'
  );
  refreshLastRegion();
});

window.api.onError((data) => {
  setBusy(false);
  setStatus(data.message || '出错了', 'error');
});

async function refreshLastRegion() {
  const region = await window.api.getLastRegion();
  if (!region) {
    btnLastRegion.hidden = true;
    lastRegionHint.hidden = true;
    return;
  }
  btnLastRegion.hidden = false;
  lastRegionHint.hidden = false;
  lastRegionHint.textContent = `上次选区：${region.width}×${region.height} @ (${region.x}, ${region.y})`;
}

async function renderWordbook(list) {
  const items = list || (await window.api.getWordbook());
  wordbookList.innerHTML = '';
  if (!items.length) {
    wordbookEmpty.style.display = 'block';
    return;
  }
  wordbookEmpty.style.display = 'none';
  for (const w of items) {
    const li = document.createElement('li');
    li.innerHTML = `
      <div>
        <div class="word-pair-label">英 → 中</div>
        <div class="word-en"></div>
        <div class="word-zh"></div>
      </div>
      <button class="btn-danger" type="button">删除</button>
    `;
    li.querySelector('.word-en').textContent = w.en;
    li.querySelector('.word-zh').textContent = w.zh ? `中文：${w.zh}` : '中文：（暂无）';
    li.querySelector('button').addEventListener('click', async () => {
      const next = await window.api.removeWord(w.id);
      renderWordbook(next);
    });
    wordbookList.appendChild(li);
  }
}

document.getElementById('btn-refresh-wb').addEventListener('click', () => {
  renderWordbook();
});

window.api.onWordbookUpdated((list) => {
  renderWordbook(list);
});

async function loadSettings() {
  const s = await window.api.getSettings();
  document.getElementById('setting-hotkey').value = s.hotkey || '';
  document.getElementById('setting-provider').value = s.translateProvider || 'mymemory';
  document.getElementById('setting-endpoint').value = s.apiEndpoint || '';
  document.getElementById('setting-key').value = s.apiKey || '';
  const hk = s.hotkey || 'CommandOrControl+Shift+T';
  hotkeyHint.textContent = `全屏热键：${hk.replace('CommandOrControl', 'Ctrl')}`;
}

document.getElementById('settings-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const partial = {
    hotkey: document.getElementById('setting-hotkey').value.trim(),
    translateProvider: document.getElementById('setting-provider').value,
    apiEndpoint: document.getElementById('setting-endpoint').value.trim(),
    apiKey: document.getElementById('setting-key').value.trim()
  };
  try {
    const next = await window.api.saveSettings(partial);
    settingsMsg.textContent = '已保存';
    settingsMsg.className = 'status ok';
    hotkeyHint.textContent = `全屏热键：${(next.hotkey || '').replace('CommandOrControl', 'Ctrl')}`;
  } catch (err) {
    settingsMsg.textContent = err?.message || '保存失败';
    settingsMsg.className = 'status error';
  }
});

loadSettings();
renderWordbook();
refreshLastRegion();
