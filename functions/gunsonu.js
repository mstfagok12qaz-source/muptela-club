// POS gün sonu formu -> Club acctDays (Kapp alanları sıfır). index.js: Object.assign(exports, require('./gunsonu')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
const int = (v, hi = 5e9) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(0, x)) : 0; };
const FIELDS = ['kasaNakit', 'sistemNakit', 'pos', 'sistemKredi', 'kasaMasraf', 'havale', 'trendyol', 'odeal', 'fatura', 'personel', 'birakilan'];
function cleanDay(d) {
  const date = String((d && d.date) || ''); if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Tarih geçersiz.');
  const o = { date, kappKurye: 0, kappGelir: 0, alisveris: 0, ikram: 0 };
  FIELDS.forEach((k) => { o[k] = int(d[k]); });
  o.tickets = int(d.tickets, 100000); o.note = String(d.note || '').slice(0, 300); return o;
}
module.exports = (deps) => {
  const { db, onCall, HttpsError, FieldValue, staffOf, bad } = deps;
  const gunSonuKaydet = onCall(async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
    const st = await staffOf(req.auth.uid);
    if (!st || !['owner', 'admin', 'manager', 'cashier'].includes(st.role)) throw new HttpsError('permission-denied', 'Yetkiniz yok.');
    let c; try { c = cleanDay(req.data); } catch (e) { throw bad(e.message); }
    const ref = db.doc(`acctDays/${c.date}`); const ex = await ref.get();
    // Club panelinden girilen Kapp / ikram / alışveriş alanları POS kaydıyla sıfırlanmaz (çakışma olmasın).
    if (ex.exists) { delete c.kappKurye; delete c.kappGelir; delete c.alisveris; delete c.ikram; }
    await ref.set({ ...c, updatedBy: st.uid, updatedByName: st.name || '', updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    await db.collection('auditLogs').add({ action: 'muhasebe', detail: `Gün sonu ${c.date} (POS)`, staffId: st.uid, staffName: st.name || '', createdAt: FieldValue.serverTimestamp() });
    return { ok: true };
  });
  return { gunSonuKaydet };
};
module.exports.cleanDay = cleanDay;
