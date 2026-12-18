// Müptela POS -> Club muhasebe (toptancı, mal girişi, gün sonu gelir-gider).
// POS, Club'ın aynı koleksiyonlarını (acctSuppliers, acctProducts, acctLedger, acctBalances, acctLedgerDays, acctDays) kullanır.
// Yazma işlemleri firestore.rules ile aynı kuralları sunucuda uygular. Defter kayıtları silinmez/değiştirilmez.
//  index.js: Object.assign(exports, require('./muhasebe')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
//  muhOku  : { from, to }  -> toptancılar, ürünler, bakiyeler, defter, günlük toplamlar, gün sonu kayıtları
//  muhYaz  : { op: 'tedarikci' | 'urun' | 'defter' | 'gun' | 'gunSil', ... }
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const KINDS = ['toptanci', 'vadeli', 'cari', 'acilis', 'iptal_vadeli', 'iptal_cari', 'iptal_toptanci'];
const DAY_KEYS = ['kasaNakit', 'sistemNakit', 'pos', 'sistemKredi', 'kasaMasraf', 'havale', 'kappKurye', 'trendyol', 'kappGelir', 'alisveris', 'fatura', 'personel', 'ikram', 'birakilan'];
const MAXK = 5000000000;

function delta(kind, a) {
  const z = { balance: 0, toptanci: 0, vadeli: 0, cari: 0 };
  switch (kind) {
    case 'toptanci': return { ...z, toptanci: a };
    case 'vadeli': return { ...z, balance: a, vadeli: a };
    case 'cari': return { ...z, balance: -a, cari: a };
    case 'acilis': return { ...z, balance: a };
    case 'iptal_vadeli': return { ...z, balance: -a, vadeli: -a };
    case 'iptal_cari': return { ...z, balance: a, cari: -a };
    case 'iptal_toptanci': return { ...z, toptanci: -a };
    default: return z;
  }
}
// Türkiye saatiyle bugünün tarihi (YYYY-MM-DD)
const tooOld = (date) => date < new Date(Date.now() + 3 * 3600000 - 92 * 86400000).toISOString().slice(0, 10); // 92 günden eski
function todayTR() {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  return p;
}
function prevMonthStart(d) {
  let y = Number(d.slice(0, 4)); let m = Number(d.slice(5, 7)) - 1;
  if (m < 1) { m = 12; y -= 1; }
  return `${y}-${String(m).padStart(2, '0')}-01`;
}
const kurus = (v, name) => {
  const x = Number(v);
  if (!Number.isFinite(x) || Math.round(x) !== x || x < 0 || x > MAXK) throw new Error(`${name} geçersiz.`);
  return x;
};

module.exports = (deps) => {
  const { db, onCall, HttpsError, FieldValue, staffOf, bad } = deps;
  const who = async (req, write) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
    const s = await staffOf(req.auth.uid);
    const ok = s && (write ? ['owner', 'admin', 'manager'] : ['owner', 'admin', 'manager']).includes(s.role);
    if (!ok) throw new HttpsError('permission-denied', write ? 'Muhasebe kaydını yalnızca müdür/yönetici girer.' : 'Muhasebeyi yalnızca müdür, yönetici ve işletme sahibi görür.');
    return s;
  };
  const audit = (b, s, detail, targetId) => b.set(db.collection('auditLogs').doc(), { action: 'muhasebe', detail: str(detail, 300), targetId: str(targetId, 80), staffId: s.uid, staffName: str(s.name, 60), createdAt: FieldValue.serverTimestamp() });
  const rows = (sn) => sn.docs.map((d) => ({ id: d.id, ...d.data() }));
  const plain = (o) => JSON.parse(JSON.stringify(o, (k, v) => (v && typeof v === 'object' && typeof v.toMillis === 'function' ? v.toMillis() : v)));

  const muhOku = onCall(async (req) => {
    const s = await who(req, false); const d = req.data || {};
    let from = str(d.from, 10); let to = str(d.to, 10);
    if (!DATE.test(from) || !DATE.test(to) || from > to) throw bad('Tarih aralığı geçersiz.');
    // Müdür yalnızca bu ay ve önceki ayı görür (güvenlik kurallarıyla aynı).
    if (s.role !== 'owner') { const lim = prevMonthStart(todayTR()); if (from < lim) from = lim; if (to < from) to = from; }
    const [sups, prods, bals, led, ledDays, days, sales, staffDays] = await Promise.all([
      db.collection('acctSuppliers').get(), db.collection('acctProducts').get(), db.collection('acctBalances').get(),
      db.collection('acctLedger').where('date', '>=', from).where('date', '<=', to).get(),
      db.collection('acctLedgerDays').where('date', '>=', from).where('date', '<=', to).get(),
      db.collection('acctDays').where('date', '>=', from).where('date', '<=', to).get(),
      db.collection('acctSales').where('date', '>=', from).where('date', '<=', to).get(),
      db.collection('acctStaffDays').where('date', '>=', from).where('date', '<=', to).get(),
    ]);
    return plain({ from, to, role: s.role, canWrite: ['owner', 'admin', 'manager'].includes(s.role), suppliers: rows(sups), products: rows(prods), balances: rows(bals), ledger: rows(led), ledgerDays: rows(ledDays), days: rows(days), cafe: rows(sales).map((x) => ({ date: x.date, amountKurus: x.amountKurus || 0 })), staffDays: rows(staffDays).map((x) => ({ date: x.date, avans: x.avans || 0, maas: x.maas || 0 })) });
  });

  const muhYaz = onCall(async (req) => {
    const s = await who(req, true); const d = req.data || {}; const op = str(d.op, 20);
    try {
      if (op === 'tedarikci') {
        const name = str(d.name, 60).trim();
        const data = { category: str(d.category, 30).trim(), contactName: str(d.contactName, 60).trim(), phone: str(d.phone, 25).trim(), address: str(d.address, 200).trim(), note: str(d.note, 200).trim(), updatedAt: FieldValue.serverTimestamp() };
        const id = str(d.id, 60).replace(/\//g, '');
        const b = db.batch();
        if (id) {
          const ref = db.doc(`acctSuppliers/${id}`); const ex = await ref.get();
          if (!ex.exists) throw new Error('Toptancı bulunamadı.');
          b.update(ref, data); audit(b, s, `Toptancı kartı güncellendi: ${ex.data().name}`, id);
          await b.commit(); return { ok: true, id };
        }
        if (name.length < 2) throw new Error('Toptancı adını yazın.');
        const all = await db.collection('acctSuppliers').get();
        if (all.docs.some((x) => String(x.data().name || '').toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) throw new Error('Bu isimde toptancı zaten var.');
        const ref = db.collection('acctSuppliers').doc();
        b.set(ref, { name, ...data, createdBy: s.uid, createdAt: FieldValue.serverTimestamp() });
        audit(b, s, `Toptancı kartı eklendi: ${name}`, ref.id);
        await b.commit(); return { ok: true, id: ref.id };
      }
      if (op === 'urun') {
        const name = str(d.name, 80).trim(); const unit = str(d.unit, 12).trim();
        if (name.length < 2) throw new Error('Ürün adını yazın.');
        if (!unit) throw new Error('Birim yazın (kg, adet…).');
        const kdv = Number(d.kdvPct); if (![0, 1, 10, 20].includes(kdv)) throw new Error('KDV %0, 1, 10 veya 20 olmalı.');
        const price = kurus(d.lastPriceKurus || 0, 'Fiyat');
        const id = str(d.id, 60).replace(/\//g, '');
        if (id) {
          const ref = db.doc(`acctProducts/${id}`); const ex = await ref.get(); if (!ex.exists) throw new Error('Ürün bulunamadı.');
          const o = ex.data();
          const b = db.batch();
          b.set(ref, { supplierId: o.supplierId, supplierName: o.supplierName, name: o.name, unit: o.unit, kdvPct: d.kdvPct == null ? o.kdvPct : kdv, lastPriceKurus: d.lastPriceKurus == null ? o.lastPriceKurus : price, lastDate: o.lastDate || '', active: d.active === undefined ? o.active !== false : !!d.active, createdBy: o.createdBy || s.uid, createdAt: o.createdAt || FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
          audit(b, s, `Ürün güncellendi: ${o.name}`, id); await b.commit(); return { ok: true, id };
        }
        const sid = str(d.supplierId, 60).replace(/\//g, '');
        const sup = sid ? await db.doc(`acctSuppliers/${sid}`).get() : null;
        if (!sup || !sup.exists) throw new Error('Toptancı seçin.');
        const dup = await db.collection('acctProducts').where('supplierId', '==', sid).get();
        if (dup.docs.some((x) => String(x.data().name || '').toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) throw new Error('Bu toptancıda aynı isimde ürün var.');
        const ref = db.collection('acctProducts').doc(); const b = db.batch();
        b.set(ref, { supplierId: sid, supplierName: sup.data().name, name, unit, kdvPct: kdv, lastPriceKurus: price, lastDate: '', active: true, createdBy: s.uid, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
        audit(b, s, `Ürün eklendi: ${name} (${sup.data().name})`, ref.id); await b.commit(); return { ok: true, id: ref.id };
      }
      if (op === 'defter') {
        const date = str(d.date, 10); const kind = str(d.kind, 20);
        if (!DATE.test(date)) throw new Error('Tarih geçersiz.');
        if (date > todayTR()) throw new Error('Gelecek tarih olmaz.');
        if (tooOld(date) && !['owner', 'admin'].includes(s.role)) throw new Error('3 aydan eski tarihe yalnızca yönetici kayıt girebilir.');
        if (!KINDS.includes(kind)) throw new Error('Hareket türü geçersiz.');
        const amount = kurus(d.amountKurus, 'Tutar'); if (amount <= 0) throw new Error('Tutar sıfırdan büyük olmalı.');
        const sid = str(d.supplierId, 60).replace(/\//g, '');
        const sup = sid ? await db.doc(`acctSuppliers/${sid}`).get() : null;
        if (!sup || !sup.exists) throw new Error('Toptancıyı seçin.');
        const sname = sup.data().name;
        const entry = { date, supplierId: sid, supplier: sname, kind, amountKurus: amount, note: str(d.note, 200).trim(), createdBy: s.uid, createdByName: str(s.name, 60), createdAt: FieldValue.serverTimestamp() };
        const b = db.batch();
        if (d.productId && (kind === 'vadeli' || kind === 'toptanci')) {
          const pid = str(d.productId, 60).replace(/\//g, '');
          const pr = await db.doc(`acctProducts/${pid}`).get();
          if (!pr.exists || pr.data().supplierId !== sid) throw new Error('Ürün bu toptancıya ait değil.');
          const qm = Math.round(Number(d.quantityMilli)); if (!Number.isFinite(qm) || qm <= 0 || qm > 1e10) throw new Error('Miktar geçersiz.');
          const up = kurus(d.unitPriceKurus, 'Birim fiyat');
          Object.assign(entry, { productId: pid, productName: pr.data().name, unit: pr.data().unit, quantityMilli: qm, unitPriceKurus: up });
          b.update(db.doc(`acctProducts/${pid}`), { lastPriceKurus: up, lastDate: date, updatedAt: FieldValue.serverTimestamp() });
        }
        const dl = delta(kind, amount);
        const ref = db.collection('acctLedger').doc();
        b.set(ref, entry);
        b.set(db.doc(`acctBalances/${sid}`), { supplierName: sname, balanceKurus: FieldValue.increment(dl.balance), updatedBy: s.uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        if (kind !== 'acilis') b.set(db.doc(`acctLedgerDays/${date}`), { date, toptanci: FieldValue.increment(dl.toptanci), vadeli: FieldValue.increment(dl.vadeli), cari: FieldValue.increment(dl.cari), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
        audit(b, s, `Toptancı: ${sname} · ${kind} ${(amount / 100).toFixed(2)} TL (${date})`, sid);
        await b.commit(); return { ok: true, id: ref.id };
      }
      if (op === 'gun') {
        const date = str(d.date, 10);
        if (!DATE.test(date)) throw new Error('Tarih geçersiz.');
        if (date > todayTR()) throw new Error('Gelecek bir güne kayıt girilemez.');
        if (tooOld(date) && !['owner', 'admin'].includes(s.role)) throw new Error('3 aydan eski güne yalnızca yönetici kayıt girebilir.');
        const v = d.values || {}; const rec = { date };
        DAY_KEYS.forEach((k) => { rec[k] = kurus(v[k] || 0, k); });
        const tk = Math.round(Number(d.tickets || 0)); if (!Number.isFinite(tk) || tk < 0 || tk > 100000) throw new Error('Adisyon sayısı geçersiz.');
        rec.tickets = tk; rec.note = str(d.note, 300).trim(); rec.updatedBy = s.uid; rec.updatedByName = str(s.name, 60); rec.updatedAt = FieldValue.serverTimestamp();
        const b = db.batch(); b.set(db.doc(`acctDays/${date}`), rec); audit(b, s, `Gün sonu ${date} (POS)`, date);
        await b.commit(); return { ok: true };
      }
      if (op === 'gunSil') {
        const date = str(d.date, 10); if (!DATE.test(date)) throw new Error('Tarih geçersiz.');
        const b = db.batch(); b.delete(db.doc(`acctDays/${date}`)); audit(b, s, `Gün sonu kaydı silindi ${date} (POS)`, date);
        await b.commit(); return { ok: true };
      }
    } catch (e) {
      if (e instanceof HttpsError) throw e;
      throw bad(e.message || 'Kayıt yapılamadı.');
    }
    throw bad('İşlem geçersiz.');
  });
  return { muhOku, muhYaz };
};
