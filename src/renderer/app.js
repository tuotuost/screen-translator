'use strict';

const statusEl = document.getElementById('status');
const btnTranslate = document.getElementById('btn-translate');
const hotkeyHint = document.getElementById('hotkey-hint');
const wordbookList = document.getElementById('wordbook-list');
const wordbookEmpty = document.getElementById('wordbook-empty');
const settingsMsg = document.getElementById('settings-msg');

function setStatus(text, kind = '') {
  statusEl.textContent = text || '';
  statusEl.className = `status${kind ? ` ${kind}` : ''}`;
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
  btnTranslate.disabled = true;
  setStatus('准备翻译…');
  try {
    await window.api.translateFullscreen();
  } catch (err) {
    setStatus(err?.message || '启动翻译失败', 'error');
    btnTranslate.disabled = false;
  }
});

window.api.onProgress((data) => {
  setStatus(data.message || '');
});

window.api.onDone((data) => {
  btnTranslate.disabled = false;
  setStatus(
    `完成：识别 ${data.ocrCount}，译出 ${data.translatedCount}` +
      (data.skipped ? `，跳过 ${data.skipped}` : '') +
      `（${Math.round((data.elapsedMs || 0) / 1000)}s）`,
    'ok'
  );
});

window.api.onError((data) => {
  btnTranslate.disabled = false;
  setStatus(data.message || '出错了', 'error');
});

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
        <div class="word-en"></div>
        <div class="word-zh"></div>
      </div>
      <button class="btn-danger" type="button">删除</button>
    `;
    li.querySelector('.word-en').textContent = w.en;
    li.querySelector('.word-zh').textContent = w.zh || '—';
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
  hotkeyHint.textContent = `热键：${hk.replace('CommandOrControl', 'Ctrl')}`;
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
    hotkeyHint.textContent = `热键：${(next.hotkey || '').replace('CommandOrControl', 'Ctrl')}`;
  } catch (err) {
    settingsMsg.textContent = err?.message || '保存失败';
    settingsMsg.className = 'status error';
  }
});

loadSettings();
renderWordbook();
