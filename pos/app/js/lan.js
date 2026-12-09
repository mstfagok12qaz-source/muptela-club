// QR menü / ek ekran verisini yayınlar, dış siparişleri alır, webhook gönderir.
import { norm, tlShort } from './util.js';
import { S, getData, mutate, logAct, subscribe, ticketById, ticketSub, ticketTotal, ticketPaid, ticketRemaining, lineTotal, newTicket } from './store.js';
import { autoCourierId, couriers, courierToken, setLoc, setDeliv, normPhone, saveCustomer } from './delivery.js';
import { lanConfig, lanPublish, lanOrders, lanCourierIn, sendWebhook, isNative, displayOpen } from './native.js';
import { toast } from './ui.js';
import { playSound } from './sound.js';

export let lanState = { running: false, port: 0, ips: [], error: '' };
let pubTimer = null;

export function menuUrls() {
  const s = S(); const base = (s.menuBaseUrl || '').trim().replace(/\/+$/, '');
  const out = [];
  if (base) out.push(base);
  if (lanState.running) lanState.ips.forEach((ip) => out.push(`http://${ip}:${lanState.port}/menu`));
  return out;
}

import { guestCfg } from './qrguest.js';
const guestCfgLite = () => guestCfg();
export function buildMenu() {
  const d = getData(); const s = S();
  const cats = [...d.categories].filter((c) => c.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
  return {
    guest: guestCfgLite(), business: s.business, intro: s.menuIntro || '', showPrices: s.menuShowPrices !== false, showUnavail: s.menuShowUnavail !== false, updated: Date.now(),
    categories: cats.map((c) => ({ name: c.name, items: d.items.filter((i) => i.categoryId === c.id && i.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0)).map((i) => ({ name: i.name, desc: i.desc || '', id: i.id, price: i.priceKurus, image: i.image || '', available: i.available !== false })) })).filter((c) => c.items.length),
  };
}

function buildDisplay() {
  const s = S(); const d = getData();
  const m = location.hash.match(/^#\/ticket\/(.+)$/); const t = m ? ticketById(m[1]) : null;
  const slides = d.items.filter((i) => i.active !== false && i.available !== false && i.image).slice(0, 24).map((i) => ({ name: i.name, image: i.image, price: s.menuShowPrices !== false ? i.priceKurus : 0 }));
  const sub = (l) => [...(l.options || []).map((o) => o.choice), l.note].filter(Boolean).join(' · ');
  return {
    business: s.business, idleSec: s.displayIdleSec || 6, message: s.displayMsg || '', footer: s.displayFooter || '', slides,
    ticket: t && t.status === 'open' ? { name: t.name, no: t.no, lines: t.lines.map((l) => ({ qty: l.qty, name: l.name, sub: sub(l), total: lineTotal(l) })), discount: t.discountKurus || 0, paid: ticketPaid(t), total: ticketTotal(t), remaining: ticketRemaining(t) } : null,
  };
}

export function publishNow() {
  if (!getData()) return;
  lanPublish({ menu: buildMenu(), display: buildDisplay(), couriers: buildCouriers() });
}
function buildCouriers() {
  const d = getData(); const out = {};
  for (const c of couriers()) {
    const tok = courierToken(c.id); if (!tok) continue;
    out[tok] = { name: c.name, orders: d.tickets.filter((t) => t.status === 'open' && t.kind === 'paket' && t.courierId === c.id && t.deliv !== 'teslim' && t.lines.length).map((t) => ({ id: t.id, no: t.no, customer: (t.customer && t.customer.name) || t.name, phone: (t.customer && t.customer.phone) || '', address: (t.customer && t.customer.address) || '', note: t.note || '', total: ticketTotal(t), due: Math.max(0, ticketTotal(t) - t.payments.reduce((a, p) => a + p.amountKurus, 0)), pay: '', items: t.lines.map((x) => `${x.qty}× ${x.name}`).join(', '), deliv: t.deliv || 'bekliyor' })) };
  }
  return out;
}
function publishSoon() { clearTimeout(pubTimer); pubTimer = setTimeout(publishNow, 150); }

export async function applyLan() {
  const s = S();
  const r = await lanConfig({ enabled: !!s.lanEnabled, port: Number(s.lanPort) || 8787, apiEnabled: !!s.apiOrderEnabled, apiToken: s.apiToken || '', guest: guestCfg() });
  lanState = { running: !!r.running, port: r.port || 0, ips: r.ips || [], error: r.ok === false ? (r.error || '') : '' };
  publishNow();
  return lanState;
}

export function genToken() {
  const a = new Uint8Array(18); crypto.getRandomValues(a);
  return Array.from(a, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 24);
}

// Dış sipariş → paket servis hesabı
function intake(o) {
  const d = getData(); let id = '';
  const name = (o.source ? o.source + ' · ' : '') + (o.customer || 'Dış sipariş');
  id = newTicket({ name, kind: 'paket' });
  mutate((x) => {
    const t = x.tickets.find((k) => k.id === id);
    t.note = [o.phone && 'Tel: ' + o.phone, o.address, o.note].filter(Boolean).join(' | ');
    t.customer = { id: '', phone: normPhone(o.phone), name: o.customer || '', address: o.address || '' }; t.courierId = autoCourierId(); t.deliv = 'bekliyor';
    for (const l of o.items) {
      const it = x.items.find((i) => norm(i.name) === norm(l.name));
      t.lines.push({ lid: Math.random().toString(36).slice(2, 10), itemId: it ? it.id : '', name: it ? it.name : l.name, qty: l.qty, priceKurus: it ? it.priceKurus : 0, extraKurus: 0, note: l.note || (it ? '' : '(menüde yok — fiyatı girin)'), options: [], sentQty: 0 });
    }
  });
  if (o.phone) saveCustomer({ phone: o.phone, name: o.customer || '', address: o.address || '' }, { count: true });
  logAct('Dış sipariş alındı', name);
  return id;
}

export function emit(event, payload) {
  const s = S(); if (!s.webhookUrl) return;
  if (event === 'hesap_kapandi' && s.webhookOnClose === false) return;
  if (event === 'mutfaga_gonderildi' && !s.webhookOnSend) return;
  sendWebhook({ url: s.webhookUrl, secret: s.webhookSecret, body: { event, business: s.business, at: new Date().toISOString(), ...payload } }).then((r) => { if (!r.ok) logAct('Webhook hatası', r.error || ('HTTP ' + r.status)); });
}
export function ticketPayload(t) {
  return { ticket: { no: t.no, name: t.name, kind: t.kind, staff: t.staff, total: ticketTotal(t) / 100, discount: (t.discountKurus || 0) / 100, lines: t.lines.map((l) => ({ name: l.name, qty: l.qty, unitPrice: (l.priceKurus + (l.extraKurus || 0)) / 100, note: l.note || '' })), payments: t.payments.map((p) => ({ method: p.methodName, amount: p.amountKurus / 100 })) } };
}

export function initLan() {
  subscribe(publishSoon);
  window.addEventListener('hashchange', publishSoon);
  applyLan();
  if (isNative && S().displayEnabled) displayOpen({ monitor: S().displayMonitor ?? 1 });
  if (isNative) setInterval(async () => {
    const ci = await lanCourierIn();
    for (const e of ci || []) {
      const c = couriers().find((x) => courierToken(x.id) === e.k); if (!c) continue;
      if (e.type === 'loc') setLoc(c.id, e.lat, e.lng, e.acc, e.at);
      else if (e.type === 'status') { const t = getData().tickets.find((x) => x.id === e.id); if (t && t.courierId === c.id && t.status === 'open') { setDeliv(e.id, e.status, c.name, e.pay); if (e.status === 'teslim') toast(`${c.name}: ${t.name} teslim edildi.`); } }
    }
  }, 3000);
  if (isNative) setInterval(async () => {
    if (!S().apiOrderEnabled) return;
    const list = await lanOrders();
    if (list && list.length) { list.forEach(intake); try { playSound('bip'); } catch { /* yok say */ } toast(`${list.length} yeni dış sipariş geldi (Paket Servis).`); }
  }, 4000);
}
void tlShort; void ticketSub;
