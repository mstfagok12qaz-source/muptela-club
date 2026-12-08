// Başlangıç, yönlendirme (hash) ve üst çubuk.
import { h, timeText } from './util.js';
import { initStore, subscribe, S, lastSaveError } from './store.js';
import { isNative, toggleFullscreen } from './native.js';
import { icon, toast } from './ui.js';
import { renderTables } from './tables.js';
import { renderTicket } from './ticket.js';
import { renderSettings } from './settings.js';

const app = document.getElementById('app');
let clockEl = null;

export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

function topBar(route) {
  clockEl = h('span', { class: 'clock' }, timeText());
  return h('div', { class: 'top' },
    h('div', { class: 'brand' }, h('img', { src: 'assets/logo.png', alt: '' }), h('div', null, 'Müptela POS', h('small', null, S().business))),
    h('span', { class: 'badge-demo', title: 'Siparişler Müptela Club sistemine gönderilmez; bu bilgisayarda tutulur.' }, 'Yerel / deneme modu'),
    h('span', { class: 'sp' }),
    clockEl,
    route[0] !== 'tables' ? h('button', { class: 'icon-btn', title: 'Açık masalar', onclick: () => go('#/tables') }, icon('menu')) : null,
    h('button', { class: 'icon-btn', title: 'Tam ekran', onclick: () => toggleFullscreen() }, icon('eye')),
    h('button', { class: 'icon-btn', title: 'Ayarlar', onclick: () => go('#/settings/genel') }, icon('gear')),
  );
}

export function render() {
  const route = (location.hash.replace(/^#\//, '') || 'tables').split('/');
  const view = route[0] === 'ticket' ? renderTicket(route[1]) : route[0] === 'settings' ? renderSettings(route[1] || 'genel') : renderTables(decodeURIComponent(route[1] || ''));
  const keep = document.querySelector('.main,.prods,.sbody,.lines');
  app.replaceChildren(topBar(route), ...(Array.isArray(view) ? view : [view]));
  void keep;
}

async function boot() {
  try {
    await initStore();
  } catch (e) {
    app.textContent = 'Veri yüklenemedi: ' + e; return;
  }
  subscribe(() => { if (!document.querySelector('.modal-bg')) render(); else pendingRender = true; });
  window.addEventListener('hashchange', render);
  setInterval(() => { if (clockEl) clockEl.textContent = timeText(); }, 15000);
  setInterval(() => { if (location.hash.startsWith('#/tables') || !location.hash) { if (!document.querySelector('.modal-bg')) render(); } }, 30000);
  setInterval(() => { const e = lastSaveError(); if (e) toast('Kayıt hatası: ' + e, 'err'); }, 20000);
  render();
}
let pendingRender = false;
new MutationObserver(() => { if (pendingRender && !document.querySelector('.modal-bg')) { pendingRender = false; render(); } }).observe(document.body, { childList: true });
boot();
void isNative;
