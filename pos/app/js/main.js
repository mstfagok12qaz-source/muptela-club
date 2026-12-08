// Başlangıç, yönlendirme (hash) ve üst çubuk.
import { h, timeText } from './util.js';
import { initStore, subscribe, S, lastSaveError } from './store.js';
import { isNative, toggleFullscreen } from './native.js';
import { icon, toast } from './ui.js';
import { renderTables } from './tables.js';
import { renderTicket } from './ticket.js';
import { renderSettings } from './settings.js';
import { renderKitchen, pendingCount } from './kitchen.js';
import { renderReports } from './reports.js';
import { can, loginRequired, isLoggedIn, currentStaff, logout, renderLogin, staffName } from './auth.js';
import { setStaffNameFn, newTicket } from './store.js';

const app = document.getElementById('app');
let clockEl = null;

export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* yok say */ } };
const DOCKED = ['tables', 'kitchen', 'reports'];
const mq = window.matchMedia('(max-width: 800px)');
export const isMobile = () => mq.matches;
let navOpen = lsGet('pos_nav') !== '0';
let drawer = false;

function sideNav(hash, close) {
  const dec = decodeURIComponent(hash);
  const link = (label, ic, to, on, badge) => h('button', { class: 'sn' + (on ? ' on' : ''), onclick: () => { drawer = false; if (typeof to === 'function') to(); else go(to); if (close) close(); } }, icon(ic), label, badge ? h('span', { class: 'n' }, badge) : null);
  const isTables = dec === '' || dec === '#/tables' || (dec.startsWith('#/tables/') && !dec.includes('Paket Servis'));
  return h('div', { class: 'sidenav' },
    h('div', { class: 'sn-h' }, 'GENEL'),
    link('Açık Masalar', 'menu', '#/tables', isTables), link('Hızlı Sipariş', 'plus', () => go('#/ticket/' + newTicket({ name: 'Hızlı Satış', kind: 'hizli' })), false), link('Hazırlanacaklar', 'dots', '#/kitchen', dec === '#/kitchen', pendingCount()), link('Paket Servis', 'pack', '#/tables/' + encodeURIComponent('Paket Servis'), dec.includes('Paket Servis')),
    ...(can('raporlar') ? [link('Raporlar', 'star', '#/reports', dec === '#/reports'), link('Cari Hesaplar', 'user2', '#/settings/cari', dec === '#/settings/cari'), link('Kapanan Hesaplar', 'check', '#/settings/kapanan', dec === '#/settings/kapanan'), link('Gün Sonu Özeti', 'star', '#/settings/ozet', dec === '#/settings/ozet')] : []),
    ...(can('ayarlar') || can('personel') ? [h('div', { class: 'sn-h' }, 'YÖNETİM')] : []),
    ...(can('ayarlar') ? [link('Kategoriler', 'edit', '#/settings/kategoriler', dec === '#/settings/kategoriler'), link('Ürünler', 'plus', '#/settings/urunler', dec === '#/settings/urunler'), link('Ödeme Yöntemleri', 'card', '#/settings/odeme', dec === '#/settings/odeme'), link('Yazıcılar', 'print', '#/settings/yazicilar', dec === '#/settings/yazicilar'), link('Ayarlar', 'gear', '#/settings/genel', dec === '#/settings/genel')] : []),
    ...(can('personel') ? [link('Personel', 'user', '#/settings/personel', dec === '#/settings/personel')] : []));
}

function topBar(route) {
  clockEl = h('span', { class: 'clock' }, timeText());
  const isTables = DOCKED.includes(route[0]) && !isMobile();
  return h('div', { class: 'top' },
    h('button', { class: 'icon-btn', id: 'burger', title: 'Menü', onclick: () => { if (isTables) { navOpen = !navOpen; lsSet('pos_nav', navOpen ? '1' : '0'); } else drawer = !drawer; render(); } }, icon('menu')),
    h('div', { class: 'brand' }, h('img', { src: 'assets/logo.png', alt: '' }), h('div', null, 'Müptela POS', h('small', null, S().business))),
    h('span', { class: 'badge-demo', title: 'Siparişler Müptela Club sistemine gönderilmez; bu bilgisayarda tutulur.' }, 'Yerel / deneme modu'),
    h('span', { class: 'sp' }),
    clockEl,
    loginRequired() && currentStaff() ? h('button', { class: 'pill-btn', title: 'Çıkış yap', onclick: () => { logout(); render(); } }, icon('user'), currentStaff().name, ' · Çıkış') : null,
    h('button', { class: 'icon-btn', title: 'Tam ekran', onclick: () => toggleFullscreen() }, icon('eye')),
  );
}

export function render() {
  if (!isLoggedIn()) { app.replaceChildren(renderLogin(() => { location.hash = '#/tables'; render(); })); return; }
  const route = (location.hash.replace(/^#\//, '') || 'tables').split('/');
  if (route[0] === 'reports' && !can('raporlar')) { location.hash = '#/tables'; return; }
  const view = route[0] === 'kitchen' ? renderKitchen() : route[0] === 'reports' ? renderReports() : route[0] === 'ticket' ? renderTicket(route[1]) : route[0] === 'settings' ? renderSettings(route[1] || 'genel') : renderTables(decodeURIComponent(route[1] || ''));
  const kids = Array.isArray(view) ? view : [view];
  const bar = topBar(route);
  if (DOCKED.includes(route[0]) && !isMobile()) {
    app.replaceChildren(bar, h('div', { class: 'shell' }, navOpen ? sideNav(location.hash) : null, h('div', { class: 'content' }, ...kids)));
  } else {
    const extra = drawer ? h('div', { class: 'drawer-bg', onclick: () => { drawer = false; render(); } }, h('div', { class: 'drawer', onclick: (e) => e.stopPropagation() }, sideNav(location.hash, () => {}))) : null;
    app.replaceChildren(bar, ...kids, extra);
  }
}

async function boot() {
  try {
    await initStore();
  } catch (e) {
    app.textContent = 'Veri yüklenemedi: ' + e; return;
  }
  setStaffNameFn(staffName);
  subscribe(() => { if (!document.querySelector('.modal-bg')) render(); else pendingRender = true; });
  window.addEventListener('hashchange', render);
  mq.addEventListener('change', () => { drawer = false; render(); });
  setInterval(() => { if (clockEl) clockEl.textContent = timeText(); }, 15000);
  setInterval(() => { if (location.hash.startsWith('#/tables') || location.hash.startsWith('#/kitchen') || !location.hash) { if (!document.querySelector('.modal-bg')) render(); } }, 30000);
  setInterval(() => { const e = lastSaveError(); if (e) toast('Kayıt hatası: ' + e, 'err'); }, 20000);
  render();
}
let pendingRender = false;
new MutationObserver(() => { if (pendingRender && !document.querySelector('.modal-bg')) { pendingRender = false; render(); } }).observe(document.body, { childList: true });
boot();
void isNative;
