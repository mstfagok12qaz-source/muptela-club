// Müptela POS bulut senkronu (Aşama 2) - Cloud Functions.
// index.js sonuna şu satır eklenir:
//   Object.assign(exports, require('./pos')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
// Kurallar: posTickets koleksiyonunu istemci YAZAMAZ; yalnızca bu fonksiyonlar yazar.

const FULL = ['admin', 'manager', 'cashier'];       // ödeme, indirim, hesap kapatma yetkisi
const KIT = ['kitchen', 'barista', 'cook'];        // mutfak: yalnızca hazır/teslim adetlerini işaretler
const ORDER = [...FULL, 'waiter', ...KIT];         // POS'ta çalışabilenler
const KINDS = ['masa', 'paket', 'hizli'];

const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const int = (v, lo, hi, d = 0) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };

function cleanLine(l) {
  if (!l || typeof l !== 'object') return null;
  const lid = str(l.lid, 40).replace(/[^A-Za-z0-9_-]/g, '');
  if (!lid) return null;
  const qty = int(l.qty, 1, 99, 1);
  return {
    lid, itemId: str(l.itemId, 60).replace(/\//g, ''), name: str(l.name, 100), qty,
    priceKurus: int(l.priceKurus, 0, 5000000), extraKurus: int(l.extraKurus, 0, 5000000), manualExtra: int(l.manualExtra, 0, 5000000),
    note: str(l.note, 200), sentQty: int(l.sentQty, 0, qty), doneQty: int(l.doneQty, 0, qty), deliveredQty: int(l.deliveredQty, 0, qty),
    options: (Array.isArray(l.options) ? l.options : []).slice(0, 12).map((o) => ({ group: str(o && o.group, 60), choice: str(o && o.choice, 60), extraKurus: int(o && o.extraKurus, 0, 5000000) })),
  };
}
function cleanPayment(p) {
  if (!p || typeof p !== 'object') return null;
  const id = str(p.id, 40).replace(/[^A-Za-z0-9_-]/g, ''); if (!id) return null;
  return { id, methodId: str(p.methodId, 60), methodName: str(p.methodName, 80), kind: str(p.kind, 20), amountKurus: int(p.amountKurus, 0, 100000000), reason: str(p.reason, 200), at: int(p.at, 0, 4102444800000),
    lids: (Array.isArray(p.lids) ? p.lids : []).slice(0, 40).map((x) => str(x, 40).replace(/[^A-Za-z0-9_-]/g, '')).filter(Boolean) };
}
const lineTotal = (l) => l.qty * (l.priceKurus + (l.extraKurus || 0));
const sub = (t) => t.lines.reduce((a, l) => a + lineTotal(l), 0);
const total = (t) => Math.max(0, sub(t) - (t.discountKurus || 0));
const paid = (t) => t.payments.reduce((a, p) => a + p.amountKurus, 0);

// İstemciden gelen hesabı temizler (hiçbir alana güvenilmez).
function cleanTicket(t) {
  if (!t || typeof t !== 'object') throw new Error('Hesap geçersiz.');
  const id = str(t.id, 40).replace(/[^A-Za-z0-9_-]/g, ''); if (!id) throw new Error('Hesap kimliği yok.');
  const lines = (Array.isArray(t.lines) ? t.lines : []).slice(0, 200).map(cleanLine).filter(Boolean);
  const payments = (Array.isArray(t.payments) ? t.payments : []).slice(0, 30).map(cleanPayment).filter(Boolean);
  return {
    id, no: int(t.no, 0, 99999999), name: str(t.name, 80), kind: KINDS.includes(t.kind) ? t.kind : 'masa',
    tableId: t.tableId ? str(t.tableId, 60).replace(/\//g, '') : null, note: str(t.note, 300), staff: str(t.staff, 60),
    openedAt: int(t.openedAt, 0, 4102444800000, Date.now()), closedAt: t.closedAt ? int(t.closedAt, 0, 4102444800000) : null,
    discountKurus: int(t.discountKurus, 0, 100000000), status: ['open', 'closed', 'deleted'].includes(t.status) ? t.status : 'open',
    lines, payments, cancelReason: str(t.cancelReason, 200), discountName: str(t.discountName, 80), reopen: t.reopenedAt ? true : false,
  };
}

// Sunucudaki kayıt (server) ile istemcinin gönderdiği (incoming) birleştirilir.
// removed / removedPayments: istemcinin sildiği satır/ödeme kimlikleri. role: personel rolü.
// Hata fırlatırsa { code, message } alanlı Error döner.
function mergeTicket(server, incoming, { removed = [], removedPayments = [], role, changed = null, expectedRev = null } = {}) {
  const fail = (code, message) => { const e = new Error(message); e.code = code; return e; };
  if (!ORDER.includes(role)) throw fail('permission-denied', 'Bu işlem için yetkiniz yok.');
  const full = FULL.includes(role);
  const inc = incoming;
  let reopening = false;
  if (server && server.status === 'closed') {
    if (inc.reopen && full) reopening = true; // yetkili, kapanan hesabı geri açıyor
    else throw fail('failed-precondition', 'Bu hesap kapatılmış; değiştirilemez.');
  }
  if (server && server.status === 'deleted') throw fail('failed-precondition', 'Bu hesap silinmiş.');

  const base = server ? { ...server, ...(reopening ? { status: 'open', closedAt: null } : {}) } : { id: inc.id, no: 0, name: inc.name, kind: inc.kind, tableId: inc.tableId, note: '', staff: inc.staff, openedAt: inc.openedAt, closedAt: null, discountKurus: 0, status: 'open', lines: [], payments: [], rev: 0 };
  const rm = new Set(removed.map(String));
  const map = new Map(base.lines.filter((l) => !rm.has(l.lid)).map((l) => [l.lid, l]));
  const kit = KIT.includes(role);
  if (kit) { // mutfak rolü: satır ekleyemez/silemez/değiştiremez; yalnızca hazır ve teslim adetlerini ilerletir
    if (!server) throw fail('permission-denied', 'Bu işlem için yetkiniz yok.');
    if (inc.status === 'closed' || inc.status === 'deleted' || removed.length) throw fail('permission-denied', 'Bu işlem için yetkiniz yok.');
    for (const l of inc.lines) { const cur = map.get(l.lid); if (cur) map.set(l.lid, { ...cur, doneQty: Math.max(cur.doneQty || 0, Math.min(l.doneQty || 0, cur.qty)), deliveredQty: Math.max(cur.deliveredQty || 0, Math.min(l.deliveredQty || 0, cur.qty)) }); }
    return { ...base, lines: [...map.values()], rev: (base.rev || 0) + 1 };
  }
  const conflicts = [];
  const chg = Array.isArray(changed) ? new Set(changed.map(String)) : null; // istemcinin gerçekten değiştirdiği satırlar (yoksa eski davranış)
  const stale = server && expectedRev != null && (server.rev || 0) !== expectedRev;
  const sameBody = (x, y) => x.qty === y.qty && x.priceKurus === y.priceKurus && (x.extraKurus || 0) === (y.extraKurus || 0) && (x.note || '') === (y.note || '') && x.name === y.name;
  for (const l0 of inc.lines) {
    const cur = map.get(l0.lid);
    let l = l0;
    if (cur && stale && chg) {
      if (!chg.has(l0.lid)) l = { ...cur, sentQty: l0.sentQty, doneQty: l0.doneQty, deliveredQty: l0.deliveredQty }; // bu cihaz dokunmadı: başka cihazdaki değişiklik ezilmesin
      else if (!sameBody(cur, l0)) conflicts.push(l0.lid); // iki cihaz aynı satırı değiştirdi: son gelen geçerli, istemciye bildirilir
    }
    map.set(l.lid, cur ? { ...l, sentQty: Math.max(cur.sentQty || 0, l.sentQty || 0), doneQty: Math.max(cur.doneQty || 0, l.doneQty || 0), deliveredQty: Math.max(cur.deliveredQty || 0, l.deliveredQty || 0) } : l); // gönderilmiş/hazır/teslim adet geri alınmaz
  }
  // Garson, mutfağa gönderilmiş satırı silemez / azaltamaz.
  if (!full && server) {
    for (const l of base.lines) {
      const now = map.get(l.lid);
      if ((l.sentQty || 0) > 0 && (!now || now.qty < l.sentQty)) throw fail('permission-denied', 'Mutfağa gönderilmiş ürünü değiştirmek için kasiyer/müdür yetkisi gerekir.');
    }
  }
  const out = { ...base, lines: [...map.values()], name: base.name || inc.name, note: inc.note, tableId: base.tableId || inc.tableId, kind: base.kind || inc.kind };
  if (server) out.name = inc.name || base.name;
  if (full) {
    const rp = new Set(removedPayments.map(String));
    const pm = new Map(base.payments.filter((p) => !rp.has(p.id)).map((p) => [p.id, p]));
    for (const p of inc.payments) if (!pm.has(p.id)) pm.set(p.id, p);
    out.payments = [...pm.values()];
    out.discountKurus = Math.min(inc.discountKurus, sub(out));
    out.discountName = inc.discountKurus ? inc.discountName || '' : '';
  } else {
    out.payments = base.payments; out.discountKurus = base.discountKurus;
  }
  if (inc.status === 'closed') {
    if (!full) throw fail('permission-denied', 'Hesabı kapatmak için kasiyer/müdür yetkisi gerekir.');
    if (!out.lines.length) throw fail('failed-precondition', 'Boş hesap kapatılamaz.');
    if (paid(out) < total(out)) throw fail('failed-precondition', 'Ödeme tamamlanmadan hesap kapatılamaz.');
    out.status = 'closed'; out.closedAt = inc.closedAt || Date.now();
  } else if (inc.status === 'deleted') {
    if (out.payments.length) throw fail('failed-precondition', 'Ödemesi olan hesap silinemez.');
    if (!full && out.lines.some((l) => (l.sentQty || 0) > 0)) throw fail('permission-denied', 'Mutfağa gönderilmiş hesabı silmek için yetki gerekir.');
    out.status = 'deleted';
  }
  if (reopening) { out.reopenedAt = Date.now(); delete out.reopen; }
  delete out.reopen;
  out.rev = (base.rev || 0) + 1;
  Object.defineProperty(out, '_conflicts', { value: conflicts, enumerable: false });
  return out;
}

// Yeni eklenen menü satırlarının fiyatı menüyle uyuşuyor mu? (porsiyon: x0,5 / x1,5 serbest). Uyuşmayanların lid listesi döner.
function priceMismatches(newLines, menu) {
  const bad = [];
  for (const l of newLines) {
    if (!l.itemId || l.itemId[0] === '_') continue;
    const m = menu.get(l.itemId); if (!m || !Number.isFinite(m.priceKurus)) continue; // menüde yok (Trendyol, Club...): doğrulanamaz
    const ok = [m.priceKurus, Math.round(m.priceKurus * 0.5), Math.round(m.priceKurus * 1.5)];
    if (!ok.includes(l.priceKurus)) bad.push({ lid: l.lid, name: l.name, got: l.priceKurus, want: m.priceKurus });
  }
  return bad;
}

module.exports = (deps) => {
  const { db, onCall, HttpsError, FieldValue, staffOf, bad } = deps;
  const posKaydet = onCall(async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
    const st = await staffOf(req.auth.uid);
    if (!st || !ORDER.includes(st.role)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
    let inc; try { inc = cleanTicket(req.data && req.data.ticket); } catch (e) { throw bad(e.message); }
    const removed = Array.isArray(req.data.removed) ? req.data.removed.slice(0, 300).map((x) => str(x, 40)) : [];
    const removedPayments = Array.isArray(req.data.removedPayments) ? req.data.removedPayments.slice(0, 60).map((x) => str(x, 40)) : [];
    const changed = Array.isArray(req.data.changed) ? req.data.changed.slice(0, 300).map((x) => str(x, 40)) : null;
    const expectedRev = Number.isFinite(Number(req.data.expectedRev)) && req.data.expectedRev !== null ? Math.round(Number(req.data.expectedRev)) : null;
    const ref = db.doc(`posTickets/${inc.id}`);
    const out = await db.runTransaction(async (tx) => {
      const sn = await tx.get(ref);
      const server = sn.exists ? sn.data() : null;
      // Fiyat doğrulama: yalnız YENİ eklenen menü satırları; menüde karşılığı olan ürünün fiyatı uyuşmalı.
      const have = new Set(((server && server.lines) || []).map((l) => l.lid));
      const fresh = inc.lines.filter((l) => !have.has(l.lid) && l.itemId && l.itemId[0] !== '_');
      const ids = [...new Set(fresh.map((l) => l.itemId))].slice(0, 30);
      const menu = new Map();
      if (ids.length) { const snaps = await tx.getAll(...ids.map((i) => db.doc(`menuItems/${i}`))); snaps.forEach((m, k) => { if (m.exists) menu.set(ids[k], m.data()); }); }
      const mism = priceMismatches(fresh, menu);
      if (mism.length && !FULL.includes(st.role)) { const fix = new Map(mism.map((x) => [x.lid, x.want])); inc.lines.forEach((l) => { if (fix.has(l.lid)) l.priceKurus = fix.get(l.lid); }); } // garson: fiyat sunucuda menüden düzeltilir (kasiyer/müdür serbest, denetime yazılır)
      let merged;
      try { merged = mergeTicket(server, inc, { removed, removedPayments, role: st.role, changed, expectedRev }); } catch (e) { throw new HttpsError(e.code || 'failed-precondition', e.message); }
      if (!server || !server.no) {
        const cRef = db.doc('counters/pos_ticket'); const cs = await tx.get(cRef);
        merged.no = (cs.exists ? cs.data().n : 0) + 1; tx.set(cRef, { n: merged.no });
      }
      merged.staff = merged.staff || st.name || '';
      tx.set(ref, { ...merged, updatedAt: FieldValue.serverTimestamp(), updatedBy: st.uid, updatedByName: st.name || st.email || '' });
      if (mism.length) tx.set(db.collection('auditLogs').doc(), { action: 'pos_fiyat_farki', detail: `#${merged.no} ${mism.slice(0, 5).map((x) => `${x.name}: ${(x.got / 100).toFixed(2)} (menü ${(x.want / 100).toFixed(2)})`).join('; ')}`, targetId: inc.id, staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
      if (inc.status === 'closed' || inc.status === 'deleted') {
        tx.set(db.collection('auditLogs').doc(), { action: inc.status === 'closed' ? 'pos_hesap_kapandi' : 'pos_hesap_silindi', detail: `#${merged.no} ${merged.name} · ${(total(merged) / 100).toFixed(2)} TL${inc.cancelReason ? ' · sebep: ' + inc.cancelReason : ''}${merged.payments.some((p) => p.reason) ? ' · ' + merged.payments.filter((p) => p.reason).map((p) => p.methodName + ': ' + p.reason).join('; ') : ''}`, targetId: inc.id, staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
      }
      return merged;
    });
    return { ticket: out, conflicts: out._conflicts || [] };
  });
  return { posKaydet };
};
module.exports.mergeTicket = mergeTicket;
module.exports.cleanTicket = cleanTicket;
module.exports.priceMismatches = priceMismatches;
