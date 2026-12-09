// Üst düzey yöneticiye bildirimler: iptaller ve geri açılan hesapta fiyat değişikliği. Bildirime tıklayınca ilgili log açılır.
import { h, dateText, timeText } from './util.js';
import { getData, mutate } from './store.js';
import { toast } from './ui.js';
import { can } from './auth.js';
import { go, render } from './main.js';
import { setLogFocus } from './extras.js';
import { playSound } from './sound.js';

export function notify({ kind, title, text, logId }) {
  mutate((d) => { (d.notifs ||= []).push({ id: Math.random().toString(36).slice(2, 10), at: Date.now(), kind, title, text, logId, read: false }); if (d.notifs.length > 1000) d.notifs.splice(0, d.notifs.length - 1000); }, { silent: true });
}
export const unreadCount = () => (getData().notifs || []).filter((n) => !n.read).length;
let lastSeen = null;
// Her çizimde çağrılır: yeni bildirim geldiyse üst düzey yönetici oturumundaysa uyarır.
export function checkNew() {
  const n = unreadCount(); if (lastSeen === null) { lastSeen = n; return; }
  if (n > lastSeen && can('ust')) { try { playSound('bip'); } catch { /* yok say */ } const last = [...(getData().notifs || [])].reverse().find((x) => !x.read); if (last) toast('🔔 ' + last.title); }
  lastSeen = n;
}
let panelOpen = false;
export const toggleBell = () => { panelOpen = !panelOpen; render(); };
// Üst çubuktaki zil açılır paneli (Uyarılar)
export function bellPanel() {
  if (!panelOpen || !can('ust')) return null;
  const l = [...(getData().notifs || [])].reverse().slice(0, 60); const un = unreadCount();
  const go2 = (n) => { mutate((d) => { const x = d.notifs.find((k) => k.id === n.id); if (x) x.read = true; }, { silent: true }); panelOpen = false; setLogFocus(n.logId, n.at); go('#/logs'); render(); };
  return h('div', { class: 'bell-bg', onclick: () => { panelOpen = false; render(); } }, h('div', { class: 'bell-panel', onclick: (e) => e.stopPropagation() },
    h('div', { class: 'bell-h' }, h('b', null, 'Uyarılar'), h('span', null, `${un} uyarı`), un ? h('button', { class: 'btn sm', onclick: () => { mutate((d) => { (d.notifs || []).forEach((x) => { x.read = true; }); }, { silent: true }); render(); } }, 'Okundu yap') : null),
    l.length ? l.map((n) => h('button', { class: 'notif' + (n.read ? '' : ' unread'), onclick: () => go2(n) },
      h('div', { class: 'notif-t' }, h('b', null, n.title), h('span', { class: 'crit' }, n.kind === 'fiyat' ? 'KRİTİK' : 'İPTAL')), h('div', null, n.text), h('small', null, dateText(n.at) + ' ' + timeText(n.at)))) : h('div', { class: 'hint', style: { padding: '16px' } }, 'Uyarı yok.')));
}
