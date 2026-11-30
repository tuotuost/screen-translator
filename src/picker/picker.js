'use strict';

const box = document.getElementById('box');
const sizeTag = document.getElementById('size-tag');
let dragging = false;
let startX = 0;
let startY = 0;

function normalizeRect(x0, y0, x1, y1) {
  const left = Math.min(x0, x1);
  const top = Math.min(y0, y1);
  const width = Math.abs(x1 - x0);
  const height = Math.abs(y1 - y0);
  return { x: left, y: top, width, height };
}

function paint(rect) {
  if (rect.width < 2 || rect.height < 2) {
    box.hidden = true;
    sizeTag.hidden = true;
    return;
  }
  box.hidden = false;
  box.style.left = `${rect.x}px`;
  box.style.top = `${rect.y}px`;
  box.style.width = `${rect.width}px`;
  box.style.height = `${rect.height}px`;
  sizeTag.hidden = false;
  sizeTag.textContent = `${Math.round(rect.width)} × ${Math.round(rect.height)}`;
  sizeTag.style.left = `${rect.x}px`;
  sizeTag.style.top = `${Math.max(8, rect.y - 28)}px`;
}

window.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  if (e.target.closest('.hint-bar')) return;
  dragging = true;
  startX = e.clientX;
  startY = e.clientY;
  paint({ x: startX, y: startY, width: 0, height: 0 });
});

window.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  paint(normalizeRect(startX, startY, e.clientX, e.clientY));
});

window.addEventListener('mouseup', (e) => {
  if (!dragging || e.button !== 0) return;
  dragging = false;
  const rect = normalizeRect(startX, startY, e.clientX, e.clientY);
  if (rect.width < 12 || rect.height < 12) {
    box.hidden = true;
    sizeTag.hidden = true;
    return;
  }
  window.pickerApi.confirm(rect);
});

document.getElementById('btn-cancel').addEventListener('click', () => {
  window.pickerApi.cancel();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') window.pickerApi.cancel();
});
