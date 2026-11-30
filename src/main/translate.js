'use strict';

const https = require('https');
const http = require('http');
const { getCache, setCacheEntry, getSettings } = require('./store');
const { lookupGlossary } = require('./glossary');

function requestJson(url, options = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const lib = u.protocol === 'https:' ? https : http;
    const req = lib.request(
      {
        hostname: u.hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: u.pathname + u.search,
        method: options.method || 'GET',
        headers: {
          'User-Agent': 'screen-translator/0.1',
          Accept: 'application/json',
          ...(options.headers || {})
        },
        timeout: 15000
      },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          if (res.statusCode >= 400) {
            reject(new Error(`HTTP ${res.statusCode}: ${data.slice(0, 200)}`));
            return;
          }
          try {
            resolve(JSON.parse(data));
          } catch (e) {
            reject(new Error(`无效 JSON 响应：${data.slice(0, 120)}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('翻译请求超时'));
    });
    if (options.body) req.write(options.body);
    req.end();
  });
}

function isMyMemoryWarning(text) {
  return /MYMEMORY WARNING|YOU USED ALL AVAILABLE FREE TRANSLATIONS/i.test(text || '');
}

/** MyMemory free API — no key required (rate-limited). */
async function translateMyMemory(text) {
  const q = encodeURIComponent(text);
  const url = `https://api.mymemory.translated.net/get?q=${q}&langpair=en|zh-CN`;
  const json = await requestJson(url);
  const translated = json?.responseData?.translatedText;
  if (!translated || isMyMemoryWarning(translated)) {
    throw new Error('MyMemory 今日免费额度已用尽，请稍后重试或改用自建接口');
  }
  return translated;
}

/** LibreTranslate-compatible POST /translate */
async function translateLibre(text, endpoint, apiKey) {
  const base = (endpoint || '').replace(/\/$/, '');
  if (!base) throw new Error('请在设置中填写 LibreTranslate 接口地址');
  const body = JSON.stringify({
    q: text,
    source: 'en',
    target: 'zh',
    format: 'text',
    api_key: apiKey || undefined
  });
  const json = await requestJson(`${base}/translate`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body)
    },
    body
  });
  if (!json?.translatedText) throw new Error('LibreTranslate 未返回译文');
  return json.translatedText;
}

/** Generic custom endpoint */
async function translateCustom(text, endpoint, apiKey) {
  if (!endpoint) throw new Error('请在设置中填写自定义翻译接口');
  const url = endpoint
    .replace('{text}', encodeURIComponent(text))
    .replace('{key}', encodeURIComponent(apiKey || ''));
  if (endpoint.includes('{text}')) {
    const json = await requestJson(url);
    return (
      json.translatedText ||
      json.translation ||
      json.text ||
      json?.data?.translations?.[0]?.translatedText ||
      null
    );
  }
  const body = JSON.stringify({ text, source: 'en', target: 'zh-CN', apiKey });
  const json = await requestJson(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {})
    },
    body
  });
  return (
    json.translatedText ||
    json.translation ||
    json.text ||
    json?.data?.translations?.[0]?.translatedText ||
    null
  );
}

async function translateOnline(text, settings) {
  const provider = settings.translateProvider || 'mymemory';
  if (provider === 'libre') {
    return translateLibre(text, settings.apiEndpoint, settings.apiKey);
  }
  if (provider === 'custom') {
    const out = await translateCustom(text, settings.apiEndpoint, settings.apiKey);
    if (!out) throw new Error('自定义接口未返回译文');
    return out;
  }
  if (provider === 'glossary') {
    const hit = lookupGlossary(text);
    if (!hit) throw new Error('离线词表未收录该短语');
    return hit;
  }
  return translateMyMemory(text);
}

async function translateOne(text, settings) {
  const glossaryHit = lookupGlossary(text);
  // Prefer glossary for exact UI phrases (fast + offline)
  if (glossaryHit) return glossaryHit;

  try {
    return await translateOnline(text, settings || getSettings());
  } catch (err) {
    // Last resort: if online failed, still try glossary-normalized variants already done
    throw err;
  }
}

/**
 * Batch translate unique English strings with local cache + glossary.
 * Returns Map<en, zh>
 */
async function translateBatch(texts, onProgress) {
  const settings = getSettings();
  const cache = getCache();
  const unique = [...new Set(texts.map((t) => t.trim()).filter(Boolean))];
  const result = new Map();
  let done = 0;
  let lastError = null;

  for (const text of unique) {
    if (cache[text]) {
      result.set(text, cache[text]);
      done += 1;
      onProgress?.(done, unique.length, text);
      continue;
    }
    try {
      const zh = await translateOne(text, settings);
      setCacheEntry(text, zh);
      result.set(text, zh);
    } catch (err) {
      lastError = err.message;
      result.set(text, null);
      result.set(`__error__:${text}`, err.message);
    }
    done += 1;
    onProgress?.(done, unique.length, text);
    const provider = settings.translateProvider || 'mymemory';
    if (provider === 'mymemory' && !lookupGlossary(text)) {
      await new Promise((r) => setTimeout(r, 120));
    }
  }

  if (lastError) result.set('__last_error__', lastError);
  return result;
}

module.exports = { translateBatch, translateOne };
