// Müptela Club — ödül paketleri (çoklu kullanım hakkı) ve ödül cüzdanı. Puan ve hak işlemleri YALNIZCA burada (Firestore transaction) yapılır.
//  index.js: Object.assign(exports, require('./oduller')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
//  odulSatinAl { customerId, rewardId, redemptionId? , opId? } : puanı bir kez düşer, rewardPacks/{p_...} paketi açar (kasa onayı)
//  odulKullan  { packId, qty, opId }                           : paketten 1..kalan hak düşer; aynı opId ikinci kez işlenmez
//  odulKatalog { op:'yukle' }                                  : yeni ödül listesini yazar, yaş pasta / VIP pasta ödüllerini yeni kazanıma kapatır (eski kayıtlara dokunmaz)
//  odulRapor   { from, to }                                    : ödül kâr/kullanım raporu (yönetici ve işletme sahibi)
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const ID = /^[A-Za-z0-9_-]{6,80}$/;
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

// Yeni katalog (kullanım hakkı toplamı: totalUses). Maliyet bilinmiyorsa 0 + costVerified:false (rapor "eksik" der).
const CATALOG = [
  { id: 'yk_turk_kahvesi_fincan', title: 'Türk Kahvesi Fincan', pointsCost: 1500, totalUses: 1, unit: 'hak', vipOnly: false, description: '1 kullanım hakkı.' },
  { id: 'yk_filtre_kahve', title: 'Filtre Kahve', pointsCost: 1750, totalUses: 1, unit: 'hak', vipOnly: false, description: '1 kullanım hakkı.' },
  { id: 'yk_big_cup_waffle', title: 'Big Cup Waffle', pointsCost: 2000, totalUses: 1, unit: 'hak', vipOnly: false, description: '1 kullanım hakkı.' },
  { id: 'yk_10_cay', title: '10 Çay Hediye', pointsCost: 2500, totalUses: 10, unit: 'hak', vipOnly: false, description: '10 çay hakkı. Kasada dilediğiniz kadarını (kalan hak kadar) kullanırsınız.' },
  { id: 'yk_dilim_tatli_cay', title: 'Dilim Tatlı + Çay', pointsCost: 3000, totalUses: 1, unit: 'set', vipOnly: false, description: '1 set (dilim tatlı + çay).' },
  { id: 'yk_vip_turk_kahvesi', title: 'VIP Türk Kahvesi', pointsCost: 750, totalUses: 1, unit: 'hak', vipOnly: true, description: '1 kullanım hakkı. Yalnızca aktif VIP üyeler.' },
];

module.exports = ({ db, onCall, HttpsError, FieldValue, staffOf, bad }) => {
  const needStaff = async (req, roles) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
    const st = await staffOf(req.auth.uid);
    if (!st || !roles.includes(st.role)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
    return st;
  };
  const audit = (tx, st, action, detail, targetId) => tx.set(db.collection('auditLogs').doc(), { action, detail: str(detail, 300), targetId: targetId || '', staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
  const isVipNow = (c) => { const u = c && c.membership && c.membership.until; return !!u && u.toMillis() > Date.now(); };

  const odulSatinAl = onCall(async (req) => {
    const st = await needStaff(req, ['owner', 'admin', 'manager', 'cashier']);
    const d = req.data || {}; const customerId = str(d.customerId, 128); const rewardId = str(d.rewardId, 128);
    const redemptionId = d.redemptionId ? str(d.redemptionId, 128) : ''; const opId = d.opId ? str(d.opId, 80) : '';
    if (!customerId || customerId.includes('/') || !rewardId || rewardId.includes('/') || redemptionId.includes('/')) throw bad('Geçersiz istek.');
    if (!redemptionId && !ID.test(opId)) throw bad('İşlem kimliği gerekli.');
    const packId = 'p_' + (redemptionId || opId);
    return db.runTransaction(async (tx) => {
      const packRef = db.doc(`rewardPacks/${packId}`); const cRef = db.doc(`customers/${customerId}`); const rwRef = db.doc(`rewards/${rewardId}`);
      const rdRef = redemptionId ? db.doc(`redemptions/${redemptionId}`) : null;
      const [ps, cs, rs, rd] = await Promise.all([tx.get(packRef), tx.get(cRef), tx.get(rwRef), rdRef ? tx.get(rdRef) : Promise.resolve(null)]);
      if (ps.exists) throw new HttpsError('already-exists', 'Bu ödül zaten işlendi.');
      if (!cs.exists) throw new HttpsError('not-found', 'Üye bulunamadı.');
      if (!rs.exists) throw new HttpsError('not-found', 'Ödül bulunamadı.');
      const c = cs.data(); const r = rs.data();
      if (r.pack !== true) throw new HttpsError('failed-precondition', 'Bu ödül paket sistemine bağlı değil.');
      if (r.active !== true) throw new HttpsError('failed-precondition', 'Bu ödül şu an kapalı.');
      if (r.expiresAt && String(r.expiresAt) < today()) throw new HttpsError('failed-precondition', 'Bu ödülün son tarihi geçmiş.');
      if (r.vipOnly === true && !isVipNow(c)) throw new HttpsError('failed-precondition', 'Bu ödül yalnızca aktif VIP üyeler içindir.');
      const cost = Number(r.pointsCost); const total = Number(r.totalUses || 1);
      if (!Number.isInteger(cost) || cost < 0 || !Number.isInteger(total) || total < 1 || total > 1000) throw new HttpsError('failed-precondition', 'Ödül tanımı hatalı.');
      if ((c.points || 0) < cost) throw new HttpsError('failed-precondition', 'Müşterinin puanı yetersiz.');
      if (rd) {
        if (!rd.exists) throw new HttpsError('not-found', 'Ödül talebi bulunamadı.');
        const q = rd.data();
        if (q.status !== 'bekliyor') throw new HttpsError('failed-precondition', 'Bu talep zaten işlenmiş.');
        if (q.customerId !== customerId || q.rewardId !== rewardId) throw new HttpsError('failed-precondition', 'Talep bu üye / ödülle eşleşmiyor.');
        if (q.pointsCost !== cost) throw new HttpsError('failed-precondition', 'Ödülün puanı talepten sonra değişmiş; yeni talep oluşturulmalı.');
      }
      const txId = 'pk_' + packId;
      tx.set(packRef, { customerId, customerName: str(c.name, 80), rewardId, title: r.title, pointsCost: cost, totalUses: total, remaining: total, usedCount: 0, unit: r.unit || 'hak', status: 'aktif',
        costKurus: Number(r.costKurus) || 0, costVerified: r.costVerified === true, vipOnly: r.vipOnly === true, terms: str(r.terms, 300), expiresAt: r.expiresAt || null,
        redemptionId: redemptionId || null, staffId: st.uid, staffName: st.name || '', createdAt: FieldValue.serverTimestamp() });
      tx.set(db.doc(`transactions/${txId}`), { type: 'redeem', customerId, customerName: str(c.name, 80), staffId: st.uid, staffName: st.name || '', createdAt: FieldValue.serverTimestamp(), amountKurus: 0, points: cost > 0 ? -cost : 0, note: r.title, packId, redemptionId: redemptionId || null });
      tx.update(cRef, { points: FieldValue.increment(-cost), lastVisit: FieldValue.serverTimestamp(), lastTxId: txId });
      if (rdRef) tx.update(rdRef, { status: 'onaylandi', approvedBy: st.uid, approvedByName: st.name || '', approvedAt: FieldValue.serverTimestamp(), packId });
      audit(tx, st, 'odul_satin_al', `${c.memberNo || customerId} · ${r.title} · -${cost} puan · ${total} hak`, customerId);
      return { ok: true, packId, remaining: total, points: (c.points || 0) - cost };
    });
  });

  const odulKullan = onCall(async (req) => {
    const st = await needStaff(req, ['owner', 'admin', 'manager', 'cashier']);
    const d = req.data || {}; const packId = str(d.packId, 128); const opId = str(d.opId, 80); const qty = Number(d.qty);
    if (!packId || packId.includes('/') || !ID.test(opId)) throw bad('Geçersiz istek.');
    if (!Number.isInteger(qty) || qty < 1 || qty > 1000) throw bad('Kullanım adedi 1 veya daha büyük tam sayı olmalı.');
    return db.runTransaction(async (tx) => {
      const pRef = db.doc(`rewardPacks/${packId}`); const uRef = pRef.collection('uses').doc(opId);
      const [ps, us] = await Promise.all([tx.get(pRef), tx.get(uRef)]);
      if (!ps.exists) throw new HttpsError('not-found', 'Ödül paketi bulunamadı.');
      const p = ps.data();
      if (us.exists) return { ok: true, duplicate: true, remaining: p.remaining, status: p.status };
      if (p.status !== 'aktif') throw new HttpsError('failed-precondition', p.status === 'tamamlandi' ? 'Bu ödülün tüm hakları kullanılmış.' : 'Bu ödül artık kullanılamaz.');
      if (p.expiresAt && String(p.expiresAt) < today()) throw new HttpsError('failed-precondition', 'Bu ödülün son kullanım tarihi geçmiş.');
      if (qty > p.remaining) throw new HttpsError('failed-precondition', `Kalan hak yetersiz (kalan: ${p.remaining}).`);
      const remaining = p.remaining - qty; const status = remaining === 0 ? 'tamamlandi' : 'aktif';
      tx.update(pRef, { remaining, usedCount: FieldValue.increment(qty), status, lastUsedAt: FieldValue.serverTimestamp(), ...(status === 'tamamlandi' ? { completedAt: FieldValue.serverTimestamp() } : {}) });
      tx.set(uRef, { qty, remainingAfter: remaining, date: today(), staffId: st.uid, staffName: st.name || '', customerId: p.customerId, createdAt: FieldValue.serverTimestamp() });
      tx.set(db.doc(`transactions/pu_${packId}_${opId}`), { type: 'gift', customerId: p.customerId, customerName: p.customerName || '', staffId: st.uid, staffName: st.name || '', createdAt: FieldValue.serverTimestamp(), amountKurus: 0, points: 0, note: `${p.title} · ${qty} kullanım (kalan ${remaining})`, packId });
      audit(tx, st, 'odul_kullan', `${p.customerName || p.customerId} · ${p.title} · ${qty} kullanım · kalan ${remaining}`, p.customerId);
      return { ok: true, remaining, status };
    });
  });

  const odulKatalog = onCall(async (req) => {
    const st = await needStaff(req, ['admin', 'manager']);
    if (!req.data || req.data.op !== 'yukle') throw bad('Geçersiz istek.');
    const ids = new Set(CATALOG.map((x) => x.id)); const out = { eklendi: [], kapatildi: [] };
    const all = await db.collection('rewards').get();
    const batch = db.batch();
    for (const x of CATALOG) {
      const ex = all.docs.find((y) => y.id === x.id);
      const { id, ...f } = x;
      if (ex) batch.set(ex.ref, { pack: true, updatedAt: FieldValue.serverTimestamp() }, { merge: true }); // mevcut tanıma (puan/maliyet düzenlemesi) dokunma
      else batch.set(db.doc(`rewards/${id}`), { ...f, pack: true, active: true, costKurus: 0, costVerified: false, terms: '', expiresAt: null, createdAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
      out.eklendi.push(x.title);
    }
    all.docs.forEach((y) => { const t = String(y.data().title || '').toLocaleLowerCase('tr'); if (!ids.has(y.id) && /pasta/.test(t) && y.data().active !== false) { batch.update(y.ref, { active: false, retiredAt: FieldValue.serverTimestamp(), retiredReason: 'Yüksek maliyetli ödül: yeni kazanıma kapatıldı' }); out.kapatildi.push(y.data().title); } });
    const al = db.collection('auditLogs').doc();
    batch.set(al, { action: 'odul_katalog', detail: str(`Yeni katalog yüklendi; kapatılan: ${out.kapatildi.join(', ') || '-'}`, 300), targetId: '', staffId: st.uid, staffName: st.name || '', createdAt: FieldValue.serverTimestamp() });
    await batch.commit();
    return out;
  });

  const odulRapor = onCall(async (req) => {
    const st = await needStaff(req, ['owner', 'admin', 'manager']);
    const d = req.data || {}; const from = new Date(String(d.from || '2000-01-01') + 'T00:00:00+03:00'); const to = new Date(String(d.to || '2100-01-01') + 'T23:59:59+03:00');
    if (isNaN(from) || isNaN(to)) throw bad('Tarih geçersiz.');
    const ps = await db.collection('rewardPacks').where('createdAt', '>=', from).where('createdAt', '<=', to).get();
    const packs = ps.docs.map((x) => ({ id: x.id, ...x.data() }));
    const by = {}; const firstBuy = {};
    for (const p of packs) {
      const r = by[p.rewardId] ||= { rewardId: p.rewardId, title: p.title, kazanilan: 0, kullanilanHak: 0, toplamHak: 0, tamamlanan: 0, maliyetDogrulanmis: 0, maliyetTahmini: 0, maliyetEksik: 0, musteri: new Set() };
      r.kazanilan += 1; r.kullanilanHak += p.usedCount || 0; r.toplamHak += p.totalUses || 0; if (p.status === 'tamamlandi') r.tamamlanan += 1; r.musteri.add(p.customerId);
      const c = Number(p.costKurus) || 0; const used = c * ((p.usedCount || 0) / (p.totalUses || 1));
      if (!c) r.maliyetEksik += 1; else if (p.costVerified) r.maliyetDogrulanmis += Math.round(used); else r.maliyetTahmini += Math.round(used);
      const t = p.createdAt && p.createdAt.toMillis ? p.createdAt.toMillis() : 0; const k = p.customerId;
      if (!firstBuy[k] || t < firstBuy[k].t) firstBuy[k] = { t, rewardId: p.rewardId };
    }
    // Ödül kazandıktan sonra tekrar alışveriş yapan müşteriler (ödül başına)
    const custs = Object.keys(firstBuy).slice(0, 200); const back = {};
    await Promise.all(custs.map(async (cid) => { const q = await db.collection('transactions').where('customerId', '==', cid).where('type', '==', 'earn').where('createdAt', '>', new Date(firstBuy[cid].t)).limit(1).get(); if (!q.empty) back[firstBuy[cid].rewardId] = (back[firstBuy[cid].rewardId] || 0) + 1; }));
    const rows = Object.values(by).map((r) => ({ ...r, musteri: r.musteri.size, tekrarAlisveris: back[r.rewardId] || 0 })).sort((a, b) => b.kazanilan - a.kazanilan);
    return { rows, toplam: { kazanilan: packs.length, kullanilanHak: rows.reduce((a, r) => a + r.kullanilanHak, 0), maliyetDogrulanmis: rows.reduce((a, r) => a + r.maliyetDogrulanmis, 0), maliyetTahmini: rows.reduce((a, r) => a + r.maliyetTahmini, 0), maliyetEksikPaket: rows.reduce((a, r) => a + r.maliyetEksik, 0) }, enCokSecilen: rows[0] ? rows[0].title : '' };
  });

  return { odulSatinAl, odulKullan, odulKatalog, odulRapor };
};
