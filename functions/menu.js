// POS'tan menü yazma (Club tek kaynak). index.js sonuna:
//   Object.assign(exports, require('./menu')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
// Yalnızca admin/manager çağırır. Alanlar beyaz listeyle temizlenir; resim https veya küçük data:image olmalı.
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const int = (v, lo, hi, d = 0) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const idOf = (v) => str(v, 40).replace(/[^A-Za-z0-9_-]/g, '');
const img = (v) => { const s = String(v || ''); return (/^https:\/\//.test(s) && s.length <= 1000) || (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= 200000) ? s : ''; };

function cleanCat(d) {
  const name = str(d.name, 40).trim(); if (!name) throw new Error('Kategori adı gerekli.');
  return { name, order: int(d.order, 0, 9999, 999), active: d.active !== false, station: ['barista', 'asci'].includes(d.station) ? d.station : '', imageUrl: img(d.imageUrl) };
}
function cleanItem(d) {
  const name = str(d.name, 80).trim(); if (!name) throw new Error('Ürün adı gerekli.');
  const categoryId = idOf(d.categoryId); if (!categoryId) throw new Error('Kategori gerekli.');
  let options = []; try { const j = JSON.stringify(Array.isArray(d.options) ? d.options.slice(0, 30) : []); if (j.length <= 20000) options = JSON.parse(j); } catch { options = []; }
  return { name, description: str(d.description, 120), categoryId, priceKurus: int(d.priceKurus, 0, 5000000), costKurus: int(d.costKurus, 0, 5000000), vat: int(d.vat, 0, 100, 10),
    order: int(d.order, 0, 99999, 999), active: d.active !== false, available: d.available !== false, imageUrl: img(d.imageUrl), options };
}
module.exports = (deps) => {
  const { db, onCall, HttpsError, FieldValue, staffOf, bad } = deps;
  const menuYaz = onCall(async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
    const st = await staffOf(req.auth.uid);
    if (!st || !['admin', 'manager'].includes(st.role)) throw new HttpsError('permission-denied', 'Menüyü yalnızca yönetici değiştirebilir.');
    const d = req.data || {}; const id = idOf(d.id); if (!id) throw bad('Kimlik yok.');
    const kind = d.kind === 'category' ? 'menuCategories' : d.kind === 'item' ? 'menuItems' : null; if (!kind) throw bad('Tür geçersiz.');
    if (d.remove === true) { // POS'ta silinen kategori/ürün Club'tan da silinir (Club ekranındaki silmeyle aynı)
      const ref = db.doc(`${kind}/${id}`); const sn = await ref.get(); const nm = sn.exists ? String(sn.data().name || id) : id;
      if (sn.exists) await ref.delete();
      await db.collection('auditLogs').add({ action: 'menu_sil', detail: `${kind === 'menuItems' ? 'Ürün' : 'Kategori'} silindi (POS): ${nm}`, staffId: st.uid, staffName: st.name || '', createdAt: FieldValue.serverTimestamp() });
      return { ok: true, removed: sn.exists };
    }
    let c; try { c = kind === 'menuCategories' ? cleanCat(d.data || {}) : cleanItem(d.data || {}); } catch (e) { throw bad(e.message); }
    await db.doc(`${kind}/${id}`).set({ ...c, updatedAt: FieldValue.serverTimestamp(), updatedBy: st.uid }, { merge: true });
    await db.collection('auditLogs').add({ action: 'menu_yaz', detail: `${kind === 'menuItems' ? 'Ürün' : 'Kategori'}: ${c.name}`, staffId: st.uid, staffName: st.name || '', createdAt: FieldValue.serverTimestamp() });
    return { ok: true };
  });
  return { menuYaz };
};
module.exports.cleanCat = cleanCat; module.exports.cleanItem = cleanItem;
