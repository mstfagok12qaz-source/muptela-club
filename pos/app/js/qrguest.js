// QR misafir sistemi: üyeliksiz menü → sipariş / garson çağırma. Müşteri verisi tutulmaz (yalnızca masa + not).
import { h, tl, agoText } from './util.js';
import { S, getData, mutate, logAct, newTicket, openTickets, subscribe } from './store.js';
import { lanGuestIn, lanGuestStatus, isNative } from './native.js';
import { toast, openModal } from './ui.js';
import { playSound } from './sound.js';
import { can2 } from './auth.js';

export const guestCfg = () => { const s = S(); return { order: !!s.qrOrder, call: !!s.qrCall, calls: (s.qrCallReasons || 'Garson çağır, Hesap iste, Peçete / su').split(',').map((x) => x.trim()).filter(Boolean).slice(0, 6) }; };
const pend = () => { const d = getData(); return { orders: (d.qrInbox || []).filter((o) => o.state === 'bekliyor'), calls: (d.qrCalls || []).filter((c) => !c.done) }; };
export const qrPendingCount = () => { const p = pend(); return p.orders.length + p.calls.length; };

function tableByName(n) { const d = getData(); const k = String(n || '').trim().toLocaleLowerCase('tr'); return d.tables.find((t) => t.active !== false && t.name.toLocaleLowerCase('tr') === k); }

function addToTable(o) {
  const tb = tableByName(o.table); const d = getData();
  let t = tb ? openTickets().find((x) => x.tableId === tb.id) : null;
  const id = t ? t.id : newTicket({ tableId: tb ? tb.id : null, name: tb ? tb.name : (o.table ? 'QR · ' + o.table : 'QR sipariş'), kind: tb ? 'masa' : 'paket' });
  mutate((x) => {
    const tk = x.tickets.find((k) => k.id === id);
    for (const l of o.lines) {
      const it = x.items.find((i) => i.id === l.id); if (!it) continue;
      tk.lines.push({ lid: Math.random().toString(36).slice(2, 10), itemId: it.id, name: it.name, qty: l.qty, priceKurus: it.priceKurus, extraKurus: 0, note: l.note || '', options: [], sentQty: 0, source: 'qr' });
    }
    if (o.note) tk.note = [tk.note, 'QR: ' + o.note].filter(Boolean).join(' | ');
  });
  void d; return id;
}

export function decide(oid, ok) {
  const o = (getData().qrInbox || []).find((x) => x.id === oid); if (!o || o.state !== 'bekliyor') return;
  if (ok) addToTable(o);
  mutate((x) => { const q = x.qrInbox.find((k) => k.id === oid); q.state = ok ? 'onaylandi' : 'reddedildi'; q.doneAt = Date.now(); });
  logAct(ok ? 'QR sipariş onaylandı' : 'QR sipariş reddedildi', o.table);
  if (ok) import('./bildirim.js').then((m) => m.emit('siparis_onay', 'QR sipariş onaylandı', o.table)).catch(() => {});
  lanGuestStatus({ [oid]: ok ? 'onaylandi' : 'reddedildi' });
}
export function doneCall(cid) { mutate((x) => { const c = (x.qrCalls || []).find((k) => k.id === cid); if (c) c.done = true; }); }

function intake(g) {
  const s = S();
  mutate((d) => {
    d.qrInbox ||= []; d.qrCalls ||= [];
    if (g.kind === 'call') d.qrCalls.push({ id: g.id, at: g.at, table: g.table, reason: g.reason, done: false });
    else d.qrInbox.push({ id: g.id, at: g.at, table: g.table, note: g.note, lines: g.lines, state: 'bekliyor' });
    d.qrInbox = d.qrInbox.slice(-200); d.qrCalls = d.qrCalls.slice(-200);
  }, { silent: false });
  if (g.kind === 'order' && s.qrAutoAccept) decide(g.id, true);
  logAct(g.kind === 'call' ? 'QR çağrı' : 'QR sipariş geldi', `${g.table || '?'}${g.reason ? ' · ' + g.reason : ''}`);
}

export function initQr() {
  if (!isNative) return;
  setInterval(async () => {
    const list = await lanGuestIn(); if (!list || !list.length) return;
    list.forEach(intake);
    try { playSound('bip'); } catch { /* yok say */ }
    const c = list.filter((x) => x.kind === 'call').length; const o = list.length - c;
    toast([o && `${o} yeni QR sipariş`, c && `${c} masa garson çağırıyor`].filter(Boolean).join(' · '));
  }, 3000);
}

export function qrModal() {
  const body = h('div'); let m;
  function draw() {
    const p = pend();
    body.replaceChildren(...[
      !p.calls.length && !p.orders.length ? h('div', { class: 'hint' }, 'Bekleyen QR sipariş veya çağrı yok.') : null,
      ...p.calls.map((c) => h('div', { class: 'card', style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' } },
        h('div', null, h('b', null, '🔔 ' + (c.table ? 'Masa ' + c.table : 'Masa ?')), h('div', { class: 'hint' }, c.reason + ' · ' + agoText(c.at))),
        h('button', { class: 'btn primary', onclick: () => { doneCall(c.id); draw(); } }, 'İlgilenildi'))),
      ...p.orders.map((o) => h('div', { class: 'card' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between' } }, h('b', null, '📱 ' + (o.table ? 'Masa ' + o.table : 'Masa ?')), h('span', { class: 'hint' }, agoText(o.at))),
        ...o.lines.map((l) => h('div', null, `${l.qty}× ${l.name}`, l.note ? h('small', { style: { color: 'var(--mut)' } }, ' — ' + l.note) : null)),
        o.note ? h('div', { class: 'hint' }, 'Not: ' + o.note) : null,
        h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => { decide(o.id, true); draw(); } }, 'Onayla ve masaya ekle'), h('button', { class: 'btn danger', onclick: () => { decide(o.id, false); draw(); } }, 'Reddet'))))].filter(Boolean));
  }
  draw();
  const unsub = subscribe(() => { if (m && document.body.contains(body)) draw(); });
  m = openModal({ title: 'QR siparişleri ve çağrılar', wide: true, body, footer: [h('button', { class: 'btn', onclick: () => { unsub(); m.close(); } }, 'Kapat')] });
}

// Masalar ekranının üstündeki uyarı şeridi (garson yalnızca masa + sipariş görür; müşteri bilgisi yok)
export function qrBar() {
  const n = qrPendingCount(); if (!n || !can2('yeni_siparis')) return null;
  const p = pend();
  return h('button', { class: 'qrbar', onclick: qrModal }, '🔔 ', [p.calls.length && `${p.calls.length} çağrı`, p.orders.length && `${p.orders.length} QR sipariş`].filter(Boolean).join(' · '), ' — görmek için dokunun');
}
void tl;
