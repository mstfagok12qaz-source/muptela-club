// Uber Eats Trendyol Go – Yemek: gelen siparişleri paket servis hesabına çevirir, durumları Trendyol'a bildirir.
import { h, tl, uid } from './util.js';
import { S, getData, mutate, logAct, newTicket, ticketById, ticketTotal } from './store.js';
import { toast } from './ui.js';
import { isNative, tgoIn, tgoAction, tgoGet } from './native.js';
import { saveCustomer, normPhone, autoCourierId } from './delivery.js';
import { playSound } from './sound.js';
import { sendKitchen } from './print.js';
import { notify } from './notif.js';
import { recordCancel } from './reasons.js';

export const act = (a) => (String(a.packageId || '').startsWith('TEST-') ? Promise.resolve({ ok: true, test: true }) : tgoAction(a));
export const isTgo = (t) => !!(t && t.tgo && t.tgo.packageId);
const kurus = (n) => Math.round((+n || 0) * 100);
export const TGO_REASONS = [[623, 'Mağaza siparişi hazırlayamıyor'], [621, 'Tedarik problemi'], [622, 'Mağaza kapalı'], [627, 'Sipariş karışıklığı'], [624, 'Yüksek yoğunluk / kurye yok'], [626, 'Alan dışı']];

export function ingest(pkg, accepted, acceptError, opts = {}) {
  if (getData().tickets.some((t) => t.tgo && t.tgo.packageId === pkg.id)) return null;
  const a = pkg.address || {}; const c = pkg.customer || {};
  const custName = [c.firstName || a.firstName, c.lastName || a.lastName].filter(Boolean).join(' ').trim() || 'Trendyol müşterisi';
  const addr = [a.address1, a.neighborhood, a.district, a.city].filter(Boolean).join(', ');
  const phone = a.phone || ''; const orderNo = pkg.orderCode || pkg.orderNumber || String(pkg.id).slice(0, 6);
  const id = newTicket({ name: `Trendyol ${orderNo}`, kind: 'paket' });
  const itemIds = [];
  mutate((x) => {
    const t = x.tickets.find((k) => k.id === id);
    t.customer = { id: '', phone: normPhone(phone), name: custName, address: addr }; t.courierId = autoCourierId(); t.deliv = 'bekliyor';
    const pay = pkg.payment || {}; const onDel = pay.paymentType === 'PAY_WITH_ON_DELIVERY';
    t.note = [pkg.customerNote && 'Müşteri notu: ' + pkg.customerNote, onDel && 'KAPIDA ÖDEME: ' + (pay.onDelivery && (pay.onDelivery.paymentType || pay.onDelivery.type || JSON.stringify(pay.onDelivery)) || ''), addr, phone && 'Tel: ' + phone].filter(Boolean).join(' | ');
    for (const l of pkg.lines || []) {
      const alive = (l.items || []).filter((i) => !i.isCancelled); (l.items || []).forEach((i) => itemIds.push(String(i.packageItemId)));
      if (!alive.length) continue;
      const mods = (l.modifierProducts || []).map((m) => m.name + (m.price ? ` (+${m.price})` : '')).join(', ');
      const rem = (l.modifierProducts || []).flatMap((m) => (m.removedIngredients || []).map((r) => 'çıkar: ' + (r.name || r)));
      t.lines.push({ lid: uid(), itemId: '', name: l.name, qty: alive.length, priceKurus: kurus(l.price), extraKurus: 0, note: [mods, ...rem].filter(Boolean).join(' · '), options: [], sentQty: 0 });
    }
    // Trendyol'un bildirdiği toplamla eşitle (teslimat/ek ücret/indirim farkı şeffaf bir satır olarak görünür)
    const want = kurus(pkg.totalPrice); const have = t.lines.reduce((s, l) => s + l.qty * (l.priceKurus + (l.extraKurus || 0)), 0);
    if (want && want !== have) {
      if (want > have) t.lines.push({ lid: uid(), itemId: '', name: 'Trendyol fark (ek ürün/teslimat)', qty: 1, priceKurus: want - have, extraKurus: 0, note: '', options: [], sentQty: 0 });
      else t.discountKurus = have - want;
    }
    if (!onDel && want) t.payments.push({ id: uid(), methodId: '', methodName: 'Trendyol Online', kind: 'kart', amountKurus: want, at: Date.now(), reason: '' });
    t.tgo = { packageId: pkg.id, orderNumber: pkg.orderNumber || '', orderCode: orderNo, deliveryType: pkg.deliveryType || '', paymentType: pay.paymentType || '', itemIds, pin: a.pinCode || '', accepted: !!accepted, fromCloud: !!opts.fromCloud, preparing: false, pickup: !!pkg.storePickupSelected, total: want, at: Date.now() };
  });
  { const cid = getData().tickets.find((k) => k.id === id).courierId; if (cid) logAct('Kurye otomatik atandı', `${orderNo} → ${(getData().staff.find((s) => s.id === cid) || {}).name}`); }
  if (phone) saveCustomer({ phone, name: custName, address: addr }, { count: true });
  logAct('Trendyol siparişi alındı', `${orderNo} · ${custName} · ${tl(kurus(pkg.totalPrice))}${accepted ? ' · otomatik kabul edildi' : ''}`);
  if (!accepted && acceptError) { toast('Trendyol siparişi kabul edilemedi: ' + acceptError, 'err'); }
  if (!opts.fromCloud) import('./bildirim.js').then((m) => { m.emit('paket_yeni', 'Yeni Trendyol siparişi', `${orderNo} · ${custName} · ${tl(kurus(pkg.totalPrice))}`); }).catch(() => {});
  notify && notify({ kind: 'trendyol', title: 'Yeni Trendyol siparişi', text: `${orderNo} · ${custName} · ${tl(kurus(pkg.totalPrice))}` });
  if (!opts.fromCloud && S().autoKitchen !== false) sendKitchen(id).catch(() => {});
  return id;
}

export async function handleCancel(pkg, fromCloud) {
  const t = getData().tickets.find((x) => x.tgo && x.tgo.packageId === pkg.id); if (!t) return;
  mutate((x) => { const k = x.tickets.find((q) => q.id === t.id); k.tgo.cancelledByCustomer = true; k.note = '⚠ TRENDYOL İPTAL ETTİ | ' + (k.note || ''); });
  logAct('Trendyol siparişi iptal edildi (müşteri/Trendyol)', `${t.name} · ${tl(ticketTotal(t))}`);
  try { playSound('bip'); } catch { /* yok say */ }
  toast(`⚠ ${t.name} Trendyol tarafından iptal edildi!`, 'err');
  if (!fromCloud) import('./bildirim.js').then((m) => m.emit('paket_iptal', 'Trendyol siparişi iptal edildi', `${t.name} · ${tl(ticketTotal(t))}`)).catch(() => {});
}

export function initTgo() {
  if (!isNative) return;
  setInterval(async () => {
    const list = await tgoIn(); if (!list || !list.length) return;
    let n = 0;
    for (const e of list) { if (e.type === 'cancel') await handleCancel(e.pkg); else if (e.pkg) { if (ingest(e.pkg, e.accepted, e.acceptError)) n++; } }
    if (n) { try { playSound('zil'); } catch { /* yok say */ } toast(`${n} yeni Trendyol siparişi geldi (Paket Servis).`); }
  }, 4000);
}

// Durum bildirimi (hazır / yolda / teslim). Hata olursa ekranda gösterilir, POS işlemi bozulmaz.
export async function tgoNotifyStatus(tid, action) {
  const t = ticketById(tid); if (!isTgo(t)) return { ok: true, skipped: true };
  const own = t.tgo.deliveryType !== 'GO'; // GO = Trendyol kuryesi (model 2)
  if ((action === 'shipped' || action === 'delivered') && !own) return { ok: true, skipped: true };
  const r = await act({ action, packageId: t.tgo.packageId });
  mutate((x) => { const k = x.tickets.find((q) => q.id === tid); if (k && k.tgo && r.ok) { if (action === 'ready') k.tgo.ready = true; if (action === 'shipped') k.tgo.shipped = true; if (action === 'delivered') k.tgo.delivered = true; } }, { silent: true });
  if (!r.ok) { toast(`Trendyol'a bildirilemedi (${action}): ${r.error}`, 'err'); logAct('Trendyol bildirimi başarısız', `${t.name} · ${action} · ${r.error}`); }
  else logAct('Trendyol durumu', `${t.name} · ${{ ready: 'hazır', shipped: 'yola çıktı', delivered: 'teslim edildi', accept: 'kabul' }[action] || action}`);
  return r;
}
export async function tgoCancel(tid, reasonId, reasonText) {
  const t = ticketById(tid); if (!isTgo(t)) return { ok: false, error: 'Trendyol siparişi değil' };
  const r = await act({ action: 'cancel', packageId: t.tgo.packageId, itemIds: t.tgo.itemIds, reasonId });
  if (!r.ok) { toast('Trendyol iptali başarısız: ' + r.error, 'err'); return r; }
  recordCancel({ what: 'Trendyol siparişi iptal edildi', ticket: t, amountKurus: ticketTotal(t), reason: reasonText });
  mutate((x) => { const i = x.tickets.findIndex((q) => q.id === tid); if (i >= 0) x.tickets.splice(i, 1); });
  return r;
}
export { tgoGet, h };

// Trendyol'a hiç gitmeyen deneme siparişi (POS tarafını denemek için)
export function demoOrder() {
  const n = String(Math.floor(Math.random() * 900 + 100));
  return ingest({ id: 'TEST-' + Date.now(), orderCode: 'T' + n, orderNumber: '9' + n, packageStatus: 'Created', deliveryType: 'STORE', totalPrice: 245.5, customerNote: 'DENEME SİPARİŞİ — Trendyol\'a bildirilmez',
    payment: { paymentType: 'PAY_WITH_ON_DELIVERY', onDelivery: { paymentType: 'CASH' } }, address: { firstName: 'Deneme', lastName: 'Müşteri', address1: 'Atatürk Cd. No:5', district: 'Reyhanlı', city: 'Hatay', phone: '5320000000', pinCode: n }, customer: { firstName: 'Deneme', lastName: 'Müşteri' },
    lines: [{ price: 120, name: 'Deneme Burger Menü', items: [{ packageItemId: 'd1', isCancelled: false }, { packageItemId: 'd2', isCancelled: false }], modifierProducts: [] }, { price: 5.5, name: 'Deneme Su', items: [{ packageItemId: 'd3', isCancelled: false }], modifierProducts: [] }] }, true, '');
}
