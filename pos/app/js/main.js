// Başlangıç, yönlendirme (hash) ve üst çubuk.
import { h, timeText } from './util.js';
import { initStore, subscribe, S, lastSaveError } from './store.js';
import { isNative, toggleFullscreen } from './native.js';
import { icon, toast } from './ui.js';
import { renderTables } from './tables.js';
import { renderTicket } from './ticket.js';
import { renderSettings } from './settings.js';
import { renderKitchen, pendingCount, setKitchenTab, kitchenTab } from './kitchen.js';
import { renderDayEnd } from './gunsonu.js';
import { renderCash, renderStatus, renderFinance, renderLogs, renderTasks } from './extras.js';
import { renderReports } from './reports.js';
import { renderAssistant } from './integr.js';
import { initLan } from './lan.js';
import { initTgo } from './tgo.js';
import { initQr } from './qrguest.js';
import { toggleBell, bellPanel, unreadCount, checkNew } from './notif.js';
import { renderClubEmbed, CLUB_TABS } from './clubview.js';
import { initCloud, renderCloudLogin, cloudLogout, clubSignOut, cloudState } from './cloud.js';
import { can, can2, loginRequired, isLoggedIn, currentStaff, logout, renderLogin, staffName, ROLES, accountModal, restoreSession } from './auth.js';
import { setStaffNameFn, newTicket, logAct } from './store.js';

const app = document.getElementById('app');
let clockEl = null;

export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* yok say */ } };
const DOCKED = ['club', 'tables', 'kitchen', 'reports', 'cash', 'status', 'finance', 'logs', 'tasks', 'ai'];
const mq = window.matchMedia('(max-width: 800px)');
export const isMobile = () => mq.matches;
let navOpen = lsGet('pos_nav') !== '0';
let navMini = lsGet('pos_nav_mini') === '1';
let drawer = false;

async function doLogout() {
  if (!S().cloudSync && !loginRequired()) { toast('Giriş zorunluluğu kapalı. Açmak için: Personel & Yetkiler › "Girişte şifre/PIN zorunlu olsun".', 'err'); return; }
  logAct('Çıkış yapıldı', ''); if (S().cloudSync) { cloudLogout(); await clubSignOut(); } logout(); drawer = false; render(); if (S().cloudSync && location.pathname.indexOf('/pos') === 0) location.href = '/';
}

function sideNav(hash, close) {
  const dec = decodeURIComponent(hash);
  const link = (label, ic, to, on, badge, cls) => h('button', { class: 'sn' + (on ? ' on' : '') + (cls ? ' ' + cls : ''), onclick: () => { drawer = false; if (typeof to === 'function') to(); else go(to); if (close) close(); } }, icon(ic), h('span', { class: 'sn-l' }, label), badge ? h('span', { class: 'n' }, badge) : null);
  const at = (p) => dec === p;
  const isTables = dec === '' || dec === '#/tables' || (dec.startsWith('#/tables/') && !dec.includes('Paket Servis'));
  const st = currentStaff();
  const grp = (t) => h('div', { class: 'sn-h' }, t);
  const gen = [
    ...(can2('g_acik') ? [link('Açık Masalar', 'menu', '#/tables', isTables)] : []),
    ...(can2('g_hizli') && can2('yeni_siparis') ? [link('Hızlı Sipariş', 'plus', () => go('#/ticket/' + newTicket({ name: 'Hızlı Satış', kind: 'hizli' })), false)] : []),
    ...(can2('g_hazirla') ? [link('Hazırlanacaklar', 'dots', () => { setKitchenTab('hazirla'); go('#/kitchen'); }, at('#/kitchen') && kitchenTab() === 'hazirla', pendingCount())] : []),
    ...(can2('g_teslim') ? [link('Teslim Edilecekler', 'check', () => { setKitchenTab('teslim'); go('#/kitchen'); }, at('#/kitchen') && kitchenTab() === 'teslim')] : []),
    ...(can2('g_paket') ? [link('Paket Servis', 'pack', '#/tables/' + encodeURIComponent('Paket Servis'), dec.includes('Paket Servis'))] : []),
    ...(can('odeme') ? [link('Kasa', 'card', '#/cash', at('#/cash')), link('Gün Sonu', 'star', '#/dayend', at('#/dayend'))] : []),
    ...(can('raporlar') ? [link('Raporlar', 'star', '#/reports', at('#/reports')), ...(can2('g_cari') ? [link('Cari Hesaplar', 'user2', '#/settings/cari', at('#/settings/cari'))] : []), link('Kapanan Masalar', 'check', '#/settings/kapanan', at('#/settings/kapanan')), link('Gün Sonu Özeti', 'star', '#/settings/ozet', at('#/settings/ozet'))] : []),
  ];
  const yonItems = {
    rapor: [
      ...(can('finans') ? [link('Finans', 'card', '#/finance', at('#/finance'))] : []),
      link('Görevler', 'check', '#/tasks', at('#/tasks')),
      ...(S().aiEnabled && can('raporlar') ? [link('Asistan (YZ)', 'star', '#/ai', at('#/ai'))] : []),
      ...(can('raporlar') && can2('g_log') ? [link('Loglar', 'eye', '#/logs', at('#/logs'))] : [])],
    menu: [
      ...(can('odeme') || can('ayarlar') ? [link('Ürün Durumu', 'edit', '#/status', at('#/status'))] : []),
      ...(can('ayarlar') && can2('g_ayar') ? [link('Kategoriler', 'edit', '#/settings/kategoriler', at('#/settings/kategoriler')), link('Ürünler', 'plus', '#/settings/urunler', at('#/settings/urunler')), link('Ödeme Yöntemleri', 'card', '#/settings/odeme', at('#/settings/odeme'))] : [])],
    club: S().cloudSync && can('ayarlar') ? [link(CLUB_TABS.sipay, 'pack', '#/club/sipay', at('#/club/sipay'))] : [],
    sistem: [
      ...(can('ayarlar') && can2('g_ayar') ? [link('Yazıcılar', 'print', '#/settings/yazicilar', at('#/settings/yazicilar')), link('Ayarlar', 'gear', '#/settings/genel', at('#/settings/genel'))] : []),
      ...(can('personel') ? [link('Personel Yönetimi', 'user', '#/settings/personel', at('#/settings/personel'))] : [])],
  };
  // Açılıp kapanan menü grupları (durum bu cihazda hatırlanır)
  const fold = (id, title, kids, sub) => { if (!kids.length) return null; const open = lsGet('pos_fold_' + id) !== '0'; return h('div', { class: 'sn-fold' + (sub ? ' sub' : '') }, h('button', { class: 'sn-h fold', onclick: () => { lsSet('pos_fold_' + id, open ? '0' : '1'); render(); } }, h('span', null, title), h('span', { class: 'chev' }, open ? '▾' : '▸')), open ? h('div', { class: 'sn-kids' }, ...kids) : null); };
  const yonOk = !loginRequired() || can('ust') || (st && st.role === 'yonetici') || can2('g_yonetim');
  const yon = yonOk ? [fold('rapor', 'Raporlama', yonItems.rapor, true), fold('menu', 'Menü & Ürünler', yonItems.menu, true), fold('club', 'Gel-Al / Paket', yonItems.club, true), fold('sistem', 'Sistem', yonItems.sistem, true)].filter(Boolean) : [];
  const who = st ? st.name : S().staffName;
  const docked = DOCKED.includes((location.hash.replace(/^#\//, '') || 'tables').split('/')[0]) && !isMobile();
  return h('div', { class: 'sidenav' + (docked && navMini ? ' mini' : '') }, docked ? h('button', { class: 'sn-collapse', title: navMini ? 'Menüyü genişlet' : 'Menüyü daralt', onclick: () => { navMini = !navMini; lsSet('pos_nav_mini', navMini ? '1' : '0'); render(); } }, navMini ? '»' : '«') : null, fold('genel', 'GENEL', gen), ...(yon.length ? [fold('yonetim', 'YÖNETİM', yon)] : []),
    h('div', { class: 'usercard' }, h('div', { class: 'who' }, h('span', { class: 'av' }, (who || '?').slice(0, 1).toLocaleUpperCase('tr')), h('div', null, h('b', null, who), h('small', null, st ? (ROLES[st.role] || {}).label || '' : 'Giriş zorunlu değil'))),
      st ? link('Hesap Ayarları', 'user', () => accountModal(), false, 0, 'acc') : null,
      S().cloudSync && location.pathname.indexOf('/pos') === 0 ? link('Club paneline dön', 'back', () => { location.href = '/'; }, false, 0, 'club') : null,
      link('Çıkış Yap', 'back', () => doLogout(), false, 0, 'out')));
}

function topBar(route) {
  clockEl = h('span', { class: 'clock' }, timeText());
  const isTables = DOCKED.includes(route[0]) && !isMobile();
  return h('div', { class: 'top' },
    h('button', { class: 'icon-btn', id: 'burger', title: 'Menü', onclick: () => { if (isTables) { navOpen = !navOpen; lsSet('pos_nav', navOpen ? '1' : '0'); } else drawer = !drawer; render(); } }, icon('menu')),
    h('div', { class: 'brand' }, h('img', { src: 'assets/logo.png', alt: '' }), h('div', null, 'Müptela POS', h('small', null, S().business))),
    S().cloudSync ? h('span', { class: 'badge-demo', style: { background: cloudState.ok ? '#2e9e63' : '#E08E1B' }, title: cloudState.error || 'Hesaplar Müptela Club ile eşitleniyor.' }, cloudState.ok ? 'Club ile bağlı' : 'Bağlantı bekleniyor') : h('span', { class: 'badge-demo', title: 'Siparişler Müptela Club sistemine gönderilmez; bu bilgisayarda tutulur.' }, 'Yerel / deneme modu'),
    h('span', { class: 'sp' }),
    can('ust') && loginRequired() ? h('button', { class: 'icon-btn', title: 'Bildirimler', onclick: () => toggleBell() }, '🔔', unreadCount() ? h('span', { class: 'bell-n' }, unreadCount()) : null) : null,
    clockEl,
    loginRequired() && currentStaff() ? h('button', { class: 'pill-btn', title: 'Hesap ayarları', onclick: () => accountModal() }, icon('user'), currentStaff().name) : null,
    loginRequired() && currentStaff() ? h('button', { class: 'pill-btn', title: 'Çıkış yap', onclick: () => doLogout() }, 'Çıkış') : null,
    h('button', { class: 'icon-btn', title: 'Tam ekran', onclick: () => toggleFullscreen() }, icon('eye')),
  );
}

export function render() {
  if (!isLoggedIn()) { app.replaceChildren((S().cloudSync ? renderCloudLogin : renderLogin)(() => { location.hash = '#/tables'; render(); })); return; }
  const route = (location.hash.replace(/^#\//, '') || 'tables').split('/');
  if (route[0] === 'reports' && !can('raporlar')) { location.hash = '#/tables'; return; }
  const NEEDS = { ai: 'raporlar', reports: 'raporlar', finance: 'finans', logs: 'raporlar', cash: 'odeme', dayend: 'odeme', club: 'ayarlar' };
  if (NEEDS[route[0]] && !can(NEEDS[route[0]])) { location.hash = '#/tables'; return; }
  if (route[0] === 'status' && !(can('odeme') || can('ayarlar'))) { location.hash = '#/tables'; return; }
  document.documentElement.dataset.theme = S().darkMode ? 'dark' : 'light';
  document.body.style.zoom = String((S().fontPct || 100) / 100);
  document.body.classList.toggle('noanim', S().animations === false);
  const EX = { club: () => renderClubEmbed(route[1]), ai: renderAssistant, dayend: renderDayEnd, cash: renderCash, status: renderStatus, finance: renderFinance, logs: renderLogs, tasks: renderTasks };
  const view = EX[route[0]] ? EX[route[0]]() : route[0] === 'kitchen' ? renderKitchen() : route[0] === 'reports' ? renderReports() : route[0] === 'ticket' ? renderTicket(route[1]) : route[0] === 'settings' ? renderSettings(route[1] || 'genel') : renderTables(decodeURIComponent(route[1] || ''));
  const kids = Array.isArray(view) ? view : [view];
  const bar = topBar(route);
  if (DOCKED.includes(route[0]) && !isMobile()) {
    app.replaceChildren(...[bar, h('div', { class: 'shell' }, navOpen ? sideNav(location.hash) : null, h('div', { class: 'content' }, ...kids)), bellPanel()].filter(Boolean)); checkNew();
  } else {
    const extra = drawer ? h('div', { class: 'drawer-bg', onclick: () => { drawer = false; render(); } }, h('div', { class: 'drawer', onclick: (e) => e.stopPropagation() }, sideNav(location.hash, () => {}))) : null;
    app.replaceChildren(...[bar, ...kids, extra, bellPanel()].filter(Boolean)); checkNew();
  }
}

async function boot() {
  try {
    await initStore();
    restoreSession();
    await initCloud();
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
  initLan(); initTgo(); initQr();
}
let pendingRender = false;
new MutationObserver(() => { if (pendingRender && !document.querySelector('.modal-bg')) { pendingRender = false; render(); } }).observe(document.body, { childList: true });
boot();
void isNative;
