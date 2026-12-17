// Rol bazlı personel bildirimleri.
// Olayı yaşayan POS "staffNotifs" belgesi yazar (hangi rollere gideceği ayardan gelir); her açık POS kendi rolüne uyanı 3-4 sn içinde alır.
// Yönlendirme ayarı: Ayarlar › Kategoriye göre bildirim (notifConfig/main).
import { h } from './util.js';
import { cloudOn, cloudCommit, cloudGet, cloudQuery, newDocId, cloudStaffInfo } from './cloud.js';
import { toast } from './ui.js';
import { playSound } from './sound.js';
import { getData, mutate } from './store.js';
import { toast as _t } from './ui.js';

export const ROLE_NAMES = [['owner', 'İşletme Sahibi'], ['admin', 'Üst Düzey Yönetici'], ['manager', 'Yönetici (Müdür)'], ['cashier', 'Kasiyer'], ['waiter', 'Garson'], ['courier', 'Kurye'], ['barista', 'Barista'], ['cook', 'Mutfakçı'], ['kitchen', 'Mutfak']];
export const KINDS = [
  ['siparis_onay', 'Sipariş onaylandı', 'Trendyol, QR veya Club siparişi onaylanınca (mutfağa/bara haber)'],
  ['siparis_iptal', 'Sipariş / ödeme iptal edildi', 'Kasada bir sipariş, ürün, ödeme veya paket iptal edilince'],
  ['paket_yeni', 'Yeni paket sipariş', 'Trendyol ve Club paket siparişi gelince'],
  ['paket_iptal', 'Paket sipariş müşteri/Trendyol tarafından iptal edildi', 'Müşteri veya Trendyol siparişi iptal edince'],
];
export const DEFAULT_ROUTES = {
  siparis_onay: ['barista', 'cook', 'kitchen'],
  siparis_iptal: ['owner', 'admin', 'manager', 'barista', 'cook', 'kitchen'],
  paket_yeni: ['cashier', 'courier'],
  paket_iptal: ['owner', 'admin', 'manager', 'cashier', 'courier', 'barista', 'cook', 'kitchen'],
};
let cfgCache = null; let cfgAt = 0;
export async function getRoutes(force) {
  if (!force && cfgCache && Date.now() - cfgAt < 60000) return cfgCache;
  let r = {}; try { const d = await cloudGet('notifConfig/main'); r = (d && d.routes) || {}; } catch { /* varsayılan */ }
  cfgCache = { ...DEFAULT_ROUTES, ...Object.fromEntries(Object.entries(r).filter(([, v]) => Array.isArray(v))) }; cfgAt = Date.now(); return cfgCache;
}
// Olayı bildirir (hata verirse sessiz geçer: asıl işlem bozulmasın).
const recent = new Map();
export async function emit(kind, title, body = '', key = '') {
  try {
    if (key) { const n = Date.now(); for (const [k, t] of recent) if (n - t > 120000) recent.delete(k); if (recent.has(kind + key)) return; recent.set(kind + key, n); }
    if (!cloudOn()) return; const me = cloudStaffInfo(); if (!me || !me.uid) return;
    const roles = (await getRoutes())[kind] || []; if (!roles.length) return;
    await cloudCommit([{ type: 'set', path: 'staffNotifs/' + newDocId(), data: { kind, title: String(title).slice(0, 80), body: String(body).slice(0, 240), roles, staffId: me.uid, staffName: String(me.name || '').slice(0, 60) }, time: ['createdAt'] }]);
  } catch { /* yok say */ }
}
// Gelenleri al (cloud.js senkron turundan çağrılır).
let since = 0; const seen = new Set(); let busy = false;
export async function pollNotifs() {
  if (busy || !cloudOn()) return; const me = cloudStaffInfo(); if (!me || !me.role) return; busy = true;
  try {
    if (!since) since = Date.now() - 2 * 60000;
    const rows = await cloudQuery('staffNotifs', [['createdAt', 'GREATER_THAN_OR_EQUAL', new Date(since - 5000)]]);
    rows.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const n of rows) {
      if (seen.has(n.id)) continue; seen.add(n.id); const at = Date.parse(n.createdAt) || Date.now(); if (at > since) since = at;
      if (!Array.isArray(n.roles) || !n.roles.includes(me.role)) continue;
      mutate((d) => { (d.notifs ||= []).push({ id: n.id, at, kind: 'n_' + n.kind, title: n.title, text: [n.body, n.staffName && '— ' + n.staffName].filter(Boolean).join(' '), roles: n.roles, read: false }); if (d.notifs.length > 1000) d.notifs.splice(0, d.notifs.length - 1000); });
      try { playSound(/iptal/.test(n.kind) ? 'bip' : 'zil'); } catch { /* yok say */ } toast('🔔 ' + n.title + (n.body ? ' — ' + n.body : ''), /iptal/.test(n.kind) ? 'err' : undefined);
    }
    if (seen.size > 500) { const a = [...seen]; a.slice(0, 250).forEach((x) => seen.delete(x)); }
  } catch { /* ağ yok: sonra */ } finally { busy = false; }
}
// ---- Ayar sayfası ----
export function renderNotifSettings() {
  const wrap = h('div', null, h('div', { class: 'hint' }, 'Yükleniyor…'));
  (async () => {
    if (!cloudOn()) { wrap.replaceChildren(h('div', { class: 'hint' }, 'Bu ayar için Müptela Club bağlantısı gerekir.')); return; }
    let routes = JSON.parse(JSON.stringify(await getRoutes(true)));
    const save = async () => { try { await cloudCommit([{ type: 'set', path: 'notifConfig/main', data: { routes }, time: ['updatedAt'] }]); cfgCache = null; toast('Kaydedildi.'); } catch (e) { toast(e.message || 'Kaydedilemedi', 'err'); } };
    const draw = () => wrap.replaceChildren(
      h('p', { class: 'lead' }, 'Her olay için bildirimin hangi görevlilere gideceğini seçin. Bildirim, o rolde giriş yapmış kişinin POS ekranında zil sesi ve uyarı olarak çıkar. Hiçbir rol seçili değilse o olay için bildirim gönderilmez.'),
      ...KINDS.map(([k, label, desc]) => h('div', { class: 'card' }, h('b', null, label), h('div', { class: 'hint', style: { margin: '2px 0 8px' } }, desc),
        h('div', { class: 'tools' }, ROLE_NAMES.map(([r, rl]) => { const on = (routes[k] || []).includes(r); return h('button', { class: 'btn' + (on ? ' primary' : ''), onclick: () => { const a = new Set(routes[k] || []); if (on) a.delete(r); else a.add(r); routes[k] = [...a]; draw(); } }, (on ? '✓ ' : '') + rl); })))),
      h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: save }, 'Kaydet'), h('button', { class: 'btn', onclick: () => { routes = JSON.parse(JSON.stringify(DEFAULT_ROUTES)); draw(); } }, '↺ Varsayılana dön')));
    draw();
  })();
  return [wrap];
}
void _t;
