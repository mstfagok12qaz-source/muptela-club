// Başlangıç, yönlendirme (hash) ve üst çubuk.
import { h, timeText } from './util.js';
import { initStore, subscribe, S, lastSaveError } from './store.js';
import { isNative, toggleFullscreen, appInfo } from './native.js';
import { icon, toast } from './ui.js';
import { renderTables } from './tables.js';
import { renderTicket } from './ticket.js';
import { renderSettings, anySettings } from './settings.js';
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
import { setStaffNameFn, newTicket, logAct, mutate, getData } from './store.js';
import { sigOf } from './closed.js';

const app = document.getElementById('app');
let clockEl = null;

export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* yok say */ } };
const DOCKED = ['club', 'settings', 'dayend', 'tables', 'kitchen', 'reports', 'cash', 'status', 'finance', 'logs', 'tasks', 'ai'];
const mq = window.matchMedia('(max-width: 800px)');
export const isMobile = () => mq.matches;
let navOpen = lsGet('pos_nav') !== '0';
// Web/iPhone sürümünde elle güncellenir (Windows'ta kurulu programın gerçek sürümü gelir).
const WEB_VER = '0.9.40';
let appVer = isNative ? '' : WEB_VER;
if (isNative) appInfo().then((i) => { appVer = (i && i.version) || ''; render(); }).catch(() => {});
let userMenu = false;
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
  const settingsOn = dec.startsWith('#/settings') && !['#/settings/cari', '#/settings/kapanan', '#/settings/ozet', '#/settings/personel'].includes(dec);
  const gen = [
    ...((can2('gunsonu_kisitli') || can2('gunsonu_tum')) ? [link('Raporlar', 'star', '#/reports', at('#/reports'))] : []),
    ...(can2('g_acik') ? [link('Masalar', 'menu', '#/tables', isTables)] : []),
    ...(can2('g_hizli') && can2('yeni_siparis') ? [link('Hızlı Sipariş', 'plus', () => go('#/ticket/' + newTicket({ name: 'Hızlı Satış', kind: 'hizli' })), false)] : []),
    ...(can2('g_hazirla') ? [link('Hazırlanacaklar', 'dots', () => { setKitchenTab('hazirla'); go('#/kitchen'); }, at('#/kitchen') && kitchenTab() === 'hazirla', pendingCount())] : []),
    ...(can2('g_teslim') ? [link('Teslim Edilecekler', 'check', () => { setKitchenTab('teslim'); go('#/kitchen'); }, at('#/kitchen') && kitchenTab() === 'teslim')] : []),
    ...(can2('g_paket') ? [link('Paket Servis', 'pack', '#/tables/' + encodeURIComponent('Paket Servis'), dec.includes('Paket Servis'))] : []),
    ...(can2('cari_duzenle') && can2('g_cari') ? [link('Cari Hesaplar', 'user2', '#/settings/cari', at('#/settings/cari'))] : []),
    ...(can2('odeme_al') || can2('urun_duzenle') ? [link('Ürün Durumu', 'edit', '#/status', at('#/status'))] : []),
  ];
  // Açılıp kapanan ana madde (Finans, Personel Yönetimi): durum bu cihazda hatırlanır
  const parent = (id, label, ic, kids, anyOn) => { if (!kids.length) return null; const open = lsGet('pos_fold_' + id) === '1' || (lsGet('pos_fold_' + id) === null && anyOn); return h('div', { class: 'sn-par' }, h('button', { class: 'sn' + (anyOn && !open ? ' on' : ''), onclick: () => { lsSet('pos_fold_' + id, open ? '0' : '1'); render(); } }, icon(ic), h('span', { class: 'sn-l' }, label), h('span', { class: 'chev', style: { marginLeft: 'auto' } }, open ? '▾' : '▸')), open ? h('div', { class: 'sn-kids2' }, ...kids) : null); };
  const finKids = [
    ...(can2('gelir_ekle') || can2('gelir_duzenle') ? [link('Finans', 'card', '#/finance', at('#/finance'))] : []),
    ...(can2('odeme_al') ? [link('Kasa', 'card', '#/cash', at('#/cash'))] : []),
    ...(can2('odeme_al') || (can2('gunsonu_kisitli') || can2('gunsonu_tum')) ? [link('Gün Sonu', 'star', '#/dayend', at('#/dayend'))] : []),
    ...((can2('gunsonu_kisitli') || can2('gunsonu_tum')) ? [link('Gün Sonu Özeti', 'star', '#/settings/ozet', at('#/settings/ozet'))] : [])];
  const perKids = [
    ...(can2('calisan_duzenle') ? [link('Çalışanlar', 'user', '#/settings/personel', at('#/settings/personel'))] : []),
    link('Görevler', 'check', '#/tasks', at('#/tasks'))];
  const yon = [
    parent('finans', 'Finans', 'card', finKids, finKids.length && finKids.some((_, i) => ['#/finance', '#/cash', '#/dayend', '#/settings/ozet'].includes(dec))),
    parent('personel', 'Personel Yönetimi', 'user', perKids, ['#/settings/personel', '#/tasks'].includes(dec)),
    ...(S().aiEnabled && (can2('gunsonu_kisitli') || can2('gunsonu_tum')) ? [link('Asistan (YZ)', 'star', '#/ai', at('#/ai'))] : []),
    ...(can2('kapanan_duzenle') || can2('kapanan_sil') ? [link('Kapanan Masalar', 'check', '#/settings/kapanan', at('#/settings/kapanan'))] : []),
    ...((can2('gunsonu_kisitli') || can2('gunsonu_tum')) && can2('g_log') ? [link('Logs', 'eye', '#/logs', at('#/logs'))] : []),
    ...(anySettings() && can2('g_ayar') ? [link('Ayarlar', 'gear', '#/settings/genel', settingsOn)] : []),
  ].filter(Boolean);
  const yonOk = !loginRequired() || can('ust') || (st && st.role === 'yonetici') || can2('g_yonetim') || yon.length > 0;
  const who = st ? st.name : S().staffName;
  const docked = DOCKED.includes((location.hash.replace(/^#\//, '') || 'tables').split('/')[0]) && !isMobile();
  return h('div', { class: 'sidenav' + (docked && navMini ? ' mini' : '') }, docked ? h('button', { class: 'sn-collapse', title: navMini ? 'Menüyü genişlet' : 'Menüyü daralt', onclick: () => { navMini = !navMini; lsSet('pos_nav_mini', navMini ? '1' : '0'); render(); } }, navMini ? '»' : '«') : null, grp('GENEL'), ...gen, ...(yonOk && yon.length ? [grp('YÖNETİM'), ...yon] : []),
    h('div', { class: 'usercard' },
      userMenu ? h('div', { class: 'umenu' }, h('div', { class: 'umh' }, 'HESAP'),
        st ? link('Hesap Ayarları', 'user', () => { userMenu = false; accountModal(); }, false, 0, 'acc') : null,
        S().cloudSync && location.pathname.indexOf('/pos') === 0 ? link('Club paneline dön', 'back', () => { location.href = '/'; }, false, 0, 'club') : null,
        link('Çıkış Yap', 'back', () => { userMenu = false; doLogout(); }, false, 0, 'out')) : null,
      h('div', { class: 'who', style: { cursor: 'pointer' }, onclick: () => { userMenu = !userMenu; render(); } }, h('span', { class: 'av' }, (who || '?').slice(0, 1).toLocaleUpperCase('tr')), h('div', { style: { flex: 1 } }, h('b', null, who), h('small', null, st ? (ROLES[st.role] || {}).label || '' : 'Giriş zorunlu değil'), appVer ? h('small', { class: 'ver', style: { display: 'block', opacity: .65 } }, 'Sürüm ' + appVer) : null), h('span', { class: 'uchev' }, userMenu ? '⌃' : '⌄'))));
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
  /* rapor erişimi NEEDS ile */
  const NEEDS = { ai: ['gunsonu_kisitli', 'gunsonu_tum'], reports: ['gunsonu_kisitli', 'gunsonu_tum'], finance: ['gelir_ekle', 'gelir_duzenle'], logs: ['gunsonu_kisitli', 'gunsonu_tum', 'ust_yonetici'], cash: ['odeme_al'], dayend: ['odeme_al', 'gunsonu_kisitli', 'gunsonu_tum'], club: ['isletme', 'entegrasyon'] };
  if (NEEDS[route[0]] && !NEEDS[route[0]].flat().some((k) => can2(k))) { location.hash = '#/tables'; return; }
  if (route[0] === 'status' && !(can2('odeme_al') || can2('urun_duzenle'))) { location.hash = '#/tables'; return; }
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
  // Geri açılan hesapta 10 sn içinde işlem yapılmazsa eski adıyla ve ödemeleriyle yeniden kapanır.
  setInterval(() => {
    const now = Date.now();
    const t = getData().tickets.find((x) => x.status === 'open' && x.reopenBackup && !x.reopenTouched && now - (x.reopenedAt || 0) > 10000);
    if (!t) return;
    if (sigOf(t) !== t.reopenSig) { mutate((d) => { const k = d.tickets.find((x) => x.id === t.id); if (k) k.reopenTouched = true; }, { silent: true }); return; }
    const nm = t.reopenBackup.name;
    mutate((d) => { const k = d.tickets.find((x) => x.id === t.id); const b = k.reopenBackup; k.status = 'closed'; k.payments = b.payments; k.name = b.name; k.closedAt = b.closedAt || now; if (b.closedBy) k.closedBy = b.closedBy; delete k.reopenBackup; delete k.reopenSig; delete k.reopenSnap; delete k.reopenedFrom; delete k.reopenedAt; });
    logAct('Geri açılan hesap işlem görmediği için tekrar kapandı', nm); toast(`"${nm}" işlem yapılmadığı için tekrar kapandı.`);
  }, 1000);
  setInterval(() => { const e = lastSaveError(); if (e) toast('Kayıt hatası: ' + e, 'err'); }, 20000);
  render();
  initLan(); initTgo(); initQr();
}
let pendingRender = false;
new MutationObserver(() => { if (pendingRender && !document.querySelector('.modal-bg')) { pendingRender = false; render(); } }).observe(document.body, { childList: true });
boot();
void isNative;
