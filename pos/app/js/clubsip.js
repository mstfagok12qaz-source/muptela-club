// Club müşteri siparişleri (Gel-Al / Paket) -> POS hesabı. Durumlar siparisDurum / tahsilat ile Club'a geri yazılır.
// Hesap kimliği siparişten türetilir (aynı siparişi iki kasa alsa da tek hesap olur).
import { tl } from './util.js';
import { S, getData, mutate, logAct, ticketTotal } from './store.js';
import { toast } from './ui.js';
import { saveCustomer, normPhone, autoCourierId } from './delivery.js';
import { sendKitchen } from './print.js';
import { notify } from './notif.js';
import { playSound } from './sound.js';

export const ticketIdOf = (orderId) => {
  let a = 5381; let b = 52711;
  for (const ch of String(orderId)) { const c = ch.charCodeAt(0); a = ((a * 33) ^ c) >>> 0; b = ((b * 31) + c) >>> 0; }
  return 'co' + a.toString(36) + b.toString(36) + String(orderId).length;
};
const ORDER = ['yeni', 'onaylandi', 'hazirlaniyor', 'hazir', 'yolda', 'teslim'];
const ACTION = { onaylandi: 'onayla', hazirlaniyor: 'hazirlaniyor', hazir: 'hazir', yolda: 'yolda', teslim: 'teslim', iptal: 'iptal' };

function ingest(o) {
  const id = ticketIdOf(o.id); const d = getData();
  if (d.tickets.some((t) => t.id === id) || (d.cloudMeta && d.cloudMeta[id]) || (d.clubSeen && d.clubSeen[o.id])) return null;
  const paket = o.channel === 'paket'; const a = o.address || {};
  const addr = paket ? [a.neighborhood, a.street, a.detail, a.note].filter(Boolean).join(', ') : '';
  const label = o.noText || ('#' + o.no);
  mutate((x) => {
    x.counters.ticket = (x.counters.ticket || 0) + 1;
    const t = { id, no: x.counters.ticket, tableId: null, name: `Club ${label}`, kind: paket ? 'paket' : 'hizli', staff: 'Club', openedAt: Date.now(), lines: [], payments: [], discountKurus: 0, status: 'open',
      note: [o.note && 'Müşteri notu: ' + o.note, addr, o.customerPhone && 'Tel: ' + o.customerPhone].filter(Boolean).join(' | '),
      club: { orderId: o.id, step: 'yeni', paid: false, label } };
    t.customer = { id: '', phone: normPhone(o.customerPhone || ''), name: o.customerName || 'Club müşterisi', address: addr };
    if (paket) { t.courierId = autoCourierId(); t.deliv = 'bekliyor'; }
    // Aynı Club siparişini iki cihaz alırsa satırlar da aynı kimlikle birleşmeli.
    for (const [index, l] of (o.items || []).entries()) {
      t.lines.push({ lid: id + '_p' + index, itemId: l.id || l.itemId || '', name: l.name,
        qty: l.qty, priceKurus: l.priceKurus, extraKurus: 0, note: '', options: [], sentQty: 0 });
    }
    if (o.deliveryFeeKurus > 0) t.lines.push({
      lid: id + '_fee', itemId: '_servis', name: 'Paket servis ücreti', qty: 1, priceKurus: o.deliveryFeeKurus,
      extraKurus: 0, note: '', options: [], sentQty: 1, doneQty: 1, deliveredQty: 1,
    });
    x.tickets.push(t); (x.clubSeen ||= {})[o.id] = 1;
  });
  if (o.customerPhone && paket) saveCustomer({ phone: o.customerPhone, name: o.customerName, address: addr }, { count: true });
  logAct('Club siparişi alındı', `${label} · ${o.customerName || ''} · ${tl(o.totalKurus || 0)}`);
  notify && notify({ kind: 'trendyol', title: 'Yeni Club siparişi', text: `${label} · ${o.customerName || ''} · ${tl(o.totalKurus || 0)}` });
  if (S().autoKitchen !== false) sendKitchen(id).catch(() => {});
  return id;
}

// target: bu hesabın olması gereken Club durumu
function wanted(t) {
  if (t.status === 'closed') return 'teslim';
  if (t.deliv === 'teslim') return 'teslim';
  if (t.deliv === 'yolda') return 'yolda';
  return 'hazirlaniyor';
}

/** query(): açık Club siparişlerini döndürür. call(name,data): callable. */
export async function clubOrdersRound({ query, call }) {
  const open = await query(); let n = 0;
  for (const o of open) {
    if (!['gelal', 'paket'].includes(o.channel)) continue;
    const id = ticketIdOf(o.id); const t = getData().tickets.find((q) => q.id === id);
    if (!t) {
      if (getData().clubSeen && getData().clubSeen[o.id]) { // hesap POS'ta silinmiş: Club'ta da iptal et
        if (o.status !== 'iptal') { try { await call('siparisDurum', { orderId: o.id, action: 'iptal' }); } catch (e) { if (e.auth) throw e; } }
        continue;
      }
      if (o.status === 'iptal' || o.open === false) continue;
      if (o.status === 'yeni') { try { await call('siparisDurum', { orderId: o.id, action: 'onayla' }); } catch { continue; } } // önce sahiplen; başka kasa aldıysa hata verir
      if (ingest({ ...o, status: o.status === 'yeni' ? 'onaylandi' : o.status })) { n++; import('./bildirim.js').then((m) => { m.emit('paket_yeni', 'Yeni Club siparişi', o.name || o.customerName || ''); }).catch(() => {}); }
      mutate((x) => { const k = x.tickets.find((q) => q.id === id); if (k && k.club) k.club.step = o.status === 'yeni' ? 'onaylandi' : o.status; }, { silent: true });
      continue;
    }
    if (!t.club) continue;
    if (o.status === 'iptal' && t.status === 'open' && !t.club.cancelled) {
      mutate((x) => { const k = x.tickets.find((q) => q.id === id); k.club.cancelled = true; k.note = '⚠ MÜŞTERİ İPTAL ETTİ | ' + (k.note || ''); });
      import('./bildirim.js').then((m) => m.emit('paket_iptal', 'Müşteri siparişi iptal etti', t.name)).catch(() => {});
      try { playSound('bip'); } catch { /* yok say */ } toast(`⚠ ${t.name} müşteri tarafından iptal edildi!`, 'err'); continue;
    }
    await pushOne(t, o, call);
  }
  if (n) { try { playSound('zil'); } catch { /* yok say */ } toast(`${n} yeni Club siparişi geldi.`); }
  // Kapanmış / silinmiş hesaplar (artık "açık" listede olmayabilir)
  for (const t of getData().tickets) {
    if (!t.club || t.club.step === 'teslim' || t.club.step === 'iptal') continue;
    if (open.some((o) => o.id === t.club.orderId)) continue;
    await pushOne(t, null, call);
  }
}

async function pushOne(t, o, call) {
  const c = t.club; if (!c || c.step === 'iptal') return;
  const set = (patch) => mutate((x) => { const k = x.tickets.find((q) => q.id === t.id); if (k && k.club) Object.assign(k.club, patch); }, { silent: true });
  if (o && ORDER.includes(o.status) && ORDER.indexOf(o.status) > ORDER.indexOf(c.step)) set({ step: o.status });
  let step = o ? o.status : c.step;
  if (c.cancelled) return;
  // Ödeme: POS'ta ödenen hesap Club'ta "tahsil" olsun (müşteri puanı da burada verilir)
  const paid = t.payments.reduce((s, p) => s + p.amountKurus, 0);
  const wantStep = wanted(t); 
  const needPay = t.status === 'closed' && paid > 0 && !c.paid && !(o && o.payment === 'tahsil');
  const goTo = async (target) => {
    try { await call('siparisDurum', { orderId: c.orderId, action: ACTION[target] }); step = target; set({ step }); } catch (e) { if (e.auth) throw e; if (/artık|bulunamadı/.test(e.message || '')) set({ step: target }); throw e; }
  };
  try {
    const seq = t.kind === 'paket' ? ORDER : ORDER.filter((x) => x !== 'yolda');
    let guard = 0;
    while (seq.indexOf(step) >= 0 && seq.indexOf(step) < seq.indexOf(wantStep === 'yolda' && t.kind !== 'paket' ? 'hazir' : wantStep) && guard++ < 6) {
      const nxt = seq[seq.indexOf(step) + 1];
      if (nxt === 'teslim' && needPay && !c.paid) {
        const m = t.payments.some((p) => p.kind === 'nakit') ? 'nakit' : 'pos';
        try { await call('tahsilat', { orderId: c.orderId, method: m }); set({ paid: true }); } catch (e) { if (e.auth) throw e; if (/zaten/.test(e.message || '')) set({ paid: true }); else throw e; }
      }
      await goTo(nxt);
    }
    if (needPay && !c.paid && step === 'teslim') { const m = t.payments.some((p) => p.kind === 'nakit') ? 'nakit' : 'pos'; try { await call('tahsilat', { orderId: c.orderId, method: m }); } catch (e) { if (!/zaten/.test(e.message || '')) throw e; } set({ paid: true }); }
  } catch (e) { if (e.auth) throw e; /* Club'a bildirilemedi; sonraki turda tekrar denenir */ }
}

