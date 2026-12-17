// Başlangıç, yönlendirme (hash) ve üst çubuk.
import { h, timeText, tl } from './util.js';
import { initStore, subscribe, S, lastSaveError } from './store.js';
import { isNative, toggleFullscreen, appInfo, updStatus } from './native.js';
import { icon, toast, confirmBox } from './ui.js';
import { renderTables } from './tables.js';
import { renderTicket } from './ticket.js';
import { renderSettings, anySettings } from './settings.js';
import { renderKitchen, pendingCount, setKitchenTab, kitchenTab } from './kitchen.js';
import { renderDayEnd } from './gunsonu.js';
import { renderCash, renderStatus, renderFinance, renderLogs, renderTasks } from './extras.js';
import { renderMuhasebe } from './muhasebe.js';
import { renderStok } from './stok.js';
import { renderMusteri } from './musteri.js';
import { renderOzet } from './ozet.js';
import { renderReports } from './reports.js';
import { renderAssistant } from './integr.js';
import { initLan } from './lan.js';
import { initTgo } from './tgo.js';
import { initQr } from './qrguest.js';
import { toggleBell, bellPanel, unreadCount, checkNew, bellVisible } from './notif.js';
import { renderClubEmbed, CLUB_TABS } from './clubview.js';
import { initCloud, renderCloudLogin, cloudLogout, clubSignOut, cloudState } from './cloud.js';
import { can, can2, loginRequired, isLoggedIn, currentStaff, logout, renderLogin, staffName, ROLES, accountModal, restoreSession } from './auth.js';
import { setStaffNameFn, newTicket, logAct, mutate, getData, ticketTotal } from './store.js';
import { sigOf } from './closed.js';

const app = document.getElementById('app');
let clockEl = null;

// Hızlı Sipariş: açık "Hızlı Satış" hesabı varsa önce sorar (yanlışlıkla ikinci hesap açılmasın).
async function openQuickSale() {
  const isQs = (t) => t.status === 'open' && t.kind === 'hizli' && /^hızlı satış( \(\d+\))?$/.test(String(t.name || '').trim().toLocaleLowerCase('tr'));
  const open = getData().tickets.filter(isQs);
  const empty = open.find((t) => !t.lines.length && !t.payments.length);
  if (empty) { go('#/ticket/' + empty.id); return; }
  const full = open[0];
  if (full && await confirmBox(`Açık "${full.name}" hesabı zaten var (${tl(ticketTotal(full))}). Var olan hesaba mı eklemek istiyorsunuz?`, { title: 'Açık hızlı satış var', okText: 'Evet, var olana ekle', cancelText: 'Hayır, yeni aç' })) { go('#/ticket/' + full.id); return; }
  let name = 'Hızlı Satış'; if (full) { let n = 1; const names = open.map((t) => t.name); while (names.includes(`Hızlı Satış (${n})`)) n++; name = `Hızlı Satış (${n})`; }
  go('#/ticket/' + newTicket({ name, kind: 'hizli' }));
}
export const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* yok say */ } };
const DOCKED = ['club', 'muhasebe', 'stok', 'musteri', 'ozet', 'settings', 'dayend', 'tables', 'kitchen', 'reports', 'cash', 'status', 'finance', 'logs', 'tasks', 'ai'];
const mq = window.matchMedia('(max-width: 800px)');
export const isMobile = () => mq.matches;
let navOpen = lsGet('pos_nav') !== '0';
// Web/iPhone sürümünde elle güncellenir (Windows'ta kurulu programın gerçek sürümü gelir).
const WEB_VER = '0.9.63';
let appVer = isNative ? '' : WEB_VER;
// Sürüm bekçisi (yalnızca web/iPhone sürümü; Windows programı kendi güncelleyicisini kullanır):
// web'de yeni POS sürümü yayınlanınca sayfa sert yenilenir; App Store uygulamasında minimum sürümün altındaysa kilitlenir.
if (!isNative) {
  const capN = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname); // yalnızca pakete gömülü (iOS); Android canlı siteyi yükler
  const cmpV = (a, b) => { const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
  const verCheck = async () => {
    try {
      const base = capN() ? 'https://muptela-clup.web.app' : '';
      const r = await fetch(base + '/version.json?t=' + Date.now(), { cache: 'no-store' }); if (!r.ok) return; const v = await r.json();
      if (capN()) {
        if (v.minPos && cmpV(WEB_VER, v.minPos) < 0 && !document.getElementById('verblock')) {
          const d = document.createElement('div'); d.id = 'verblock';
          d.style.cssText = 'position:fixed;inset:0;z-index:2147483647;background:#0d2a1f;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;padding:28px;text-align:center;font:600 16px sans-serif';
          d.innerHTML = '<div style="font-size:44px">⬆️</div><h2 style="margin:0">Yeni sürüm mevcut</h2><p style="max-width:320px;margin:0;opacity:.9">Devam etmek için lütfen uygulamayı güncelleyin.</p>';
          const b = document.createElement('button'); b.textContent = 'Güncelle'; b.style.cssText = 'padding:12px 32px;border-radius:12px;border:0;font:700 16px sans-serif;background:#e8d9a8;color:#0d2a1f'; b.onclick = () => { location.href = v.iosUrl || 'itms-apps://apps.apple.com/app/id6842692248'; }; d.appendChild(b); document.body.appendChild(d);
        }
        return;
      }
      if (v.pos && v.pos !== WEB_VER) {
        const n = Number(sessionStorage.getItem('pos_reload') || 0); const last = Number(sessionStorage.getItem('pos_reload_at') || 0);
        if (Date.now() - last < 60000 && n >= 2) return;
        sessionStorage.setItem('pos_reload', String(Date.now() - last < 60000 ? n + 1 : 1)); sessionStorage.setItem('pos_reload_at', String(Date.now()));
        try { const k = await caches.keys(); await Promise.all(k.map((x) => caches.delete(x))); } catch { /* yok say */ }
        location.reload();
      }
    } catch { /* ağ yok: sessiz */ }
  };
  setTimeout(verCheck, 3000); setInterval(verCheck, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') verCheck(); });
}
if (isNative) appInfo().then((i) => { appVer = (i && i.version) || ''; render(); }).catch(() => {});
let updTxt = '';
if (isNative) setInterval(() => { updStatus().then((u) => { const t = u && u.state && !['guncel', 'bekliyor', 'denetliyor', 'kapali'].includes(u.state) ? u.text : ''; if (t !== updTxt) { updTxt = t; render(); } }).catch(() => {}); }, 20000);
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
    ...(can2('g_hizli') && can2('yeni_siparis') ? [link('Hızlı Sipariş', 'plus', openQuickSale, false)] : []),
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
    ...(can2('muhasebe') && S().cloudSync ? [link('Muhasebe', 'card', '#/muhasebe', at('#/muhasebe')), link('Muhasebe Özeti', 'star', '#/ozet', at('#/ozet')), link('Stok ve Reçeteler', 'menu', '#/stok', at('#/stok'))] : []),
    ...(can2('musteri') && S().cloudSync ? [link('Müşteriler', 'user', '#/musteri', at('#/musteri'))] : []),
    ...(can2('odeme_al') ? [link('Kasa', 'card', '#/cash', at('#/cash'))] : []),
    ...(can2('odeme_al') || (can2('gunsonu_kisitli') || can2('gunsonu_tum')) ? [link('Gün Sonu', 'star', '#/dayend', at('#/dayend'))] : []),
    ...((can2('gunsonu_kisitli') || can2('gunsonu_tum')) ? [link('Gün Sonu Özeti', 'star', '#/settings/ozet', at('#/settings/ozet'))] : [])];
  const perKids = [
    ...(can2('calisan_duzenle') ? [link('Çalışanlar', 'user', '#/settings/personel', at('#/settings/personel'))] : []),
    link('Görevler', 'check', '#/tasks', at('#/tasks'))];
  const yon = [
    parent('finans', 'Finans', 'card', finKids, finKids.length && finKids.some((_, i) => ['#/finance', '#/muhasebe', '#/ozet', '#/stok', '#/musteri', '#/cash', '#/dayend', '#/settings/ozet'].includes(dec))),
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
        S().cloudSync ? link('Bildirimleri bu cihazda aç', 'star', () => { userMenu = false; const u = 'https://' + (((S().cloud || (S().settings && S().settings.cloud) || {}).projectId) || 'muptela-clup') + '.web.app/?bildirim=1'; if (window.posNative && window.posNative.openExternal) window.posNative.openExternal(u); else location.href = '/?bildirim=1'; }, false, 0, 'pushreg') : null,
        S().cloudSync && location.pathname.indexOf('/pos') === 0 ? link('Club paneline dön', 'back', () => { location.href = '/'; }, false, 0, 'club') : null,
        S().cloudSync && window.posNative && window.posNative.openExternal ? link('Müptela Club\'a git', 'back', () => { userMenu = false; const pj = (S().cloud || (S().settings && S().settings.cloud) || {}).projectId || 'muptela-clup'; const url = `https://${pj}.web.app/`; if (window.posNative && window.posNative.openExternal) window.posNative.openExternal(url); else location.href = '/'; }, false, 0) : null,
        link('Çıkış Yap', 'back', () => { userMenu = false; doLogout(); }, false, 0, 'out')) : null,
      h('div', { class: 'who', style: { cursor: 'pointer' }, onclick: () => { userMenu = !userMenu; render(); } }, h('span', { class: 'av' }, (who || '?').slice(0, 1).toLocaleUpperCase('tr')), h('div', { style: { flex: 1 } }, h('b', null, who), h('small', null, st ? (ROLES[st.role] || {}).label || '' : 'Giriş zorunlu değil'), appVer ? h('small', { class: 'ver', style: { display: 'block', opacity: .65 } }, 'Sürüm ' + appVer + (updTxt ? ' · ' + updTxt : '')) : null), h('span', { class: 'uchev' }, userMenu ? '⌃' : '⌄'))));
}

function topBar(route) {
  clockEl = h('span', { class: 'clock' }, timeText());
  const isTables = DOCKED.includes(route[0]) && !isMobile();
  return h('div', { class: 'top' },
    h('button', { class: 'icon-btn', id: 'burger', title: 'Menü', onclick: () => { if (isTables) { navOpen = !navOpen; lsSet('pos_nav', navOpen ? '1' : '0'); } else drawer = !drawer; render(); } }, icon('menu')),
    h('div', { class: 'brand' }, h('img', { src: 'assets/logo.png', alt: '' }), h('div', null, 'Müptela POS', h('small', null, S().business))),
    S().cloudSync ? h('span', { class: 'badge-demo', style: { background: cloudState.ok ? '#2e9e63' : '#E08E1B' }, title: cloudState.error || 'Hesaplar Müptela Club ile eşitleniyor.' }, cloudState.ok ? 'Club ile bağlı' : 'Bağlantı bekleniyor') : h('span', { class: 'badge-demo', title: 'Siparişler Müptela Club sistemine gönderilmez; bu bilgisayarda tutulur.' }, 'Yerel / deneme modu'),
    h('span', { class: 'sp' }),
    bellVisible() ? h('button', { class: 'icon-btn', title: 'Bildirimler', onclick: () => toggleBell() }, '🔔', unreadCount() ? h('span', { class: 'bell-n' }, unreadCount()) : null) : null,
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
  const NEEDS = { ai: ['gunsonu_kisitli', 'gunsonu_tum'], reports: ['gunsonu_kisitli', 'gunsonu_tum'], finance: ['gelir_ekle', 'gelir_duzenle'], muhasebe: ['muhasebe'], stok: ['muhasebe'], musteri: ['musteri'], ozet: ['muhasebe'], logs: ['gunsonu_kisitli', 'gunsonu_tum', 'ust_yonetici'], cash: ['odeme_al'], dayend: ['odeme_al', 'gunsonu_kisitli', 'gunsonu_tum'], club: ['isletme', 'entegrasyon'] };
  if (NEEDS[route[0]] && !NEEDS[route[0]].flat().some((k) => can2(k))) { location.hash = '#/tables'; return; }
  if (route[0] === 'status' && !(can2('odeme_al') || can2('urun_duzenle'))) { location.hash = '#/tables'; return; }
  document.documentElement.dataset.theme = S().darkMode ? 'dark' : 'light';
  document.body.style.zoom = String((S().fontPct || 100) / 100);
  document.body.classList.toggle('noanim', S().animations === false);
  const EX = { club: () => renderClubEmbed(route[1]), ai: renderAssistant, dayend: renderDayEnd, cash: renderCash, status: renderStatus, finance: renderFinance, muhasebe: renderMuhasebe, stok: renderStok, musteri: renderMusteri, ozet: renderOzet, logs: renderLogs, tasks: renderTasks };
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
