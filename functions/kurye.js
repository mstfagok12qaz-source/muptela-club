// Müptela kurye sistemi (Club tabanlı) - Cloud Functions.  SADECE muptela-test'te denenir.
// index.js sonuna:
//   Object.assign(exports, require('./kurye')({ db, onCall, HttpsError, FieldValue, staffOf, bad,
//     onDocumentWritten: require('firebase-functions/v2/firestore').onDocumentWritten, getMessaging }));
// Akış: POS -> kuryeAta -> kuryeSiparis/{id} -> (tetikleyici) kuryenin cihazlarına FCM
//       Kurye uygulaması -> kuryeDurum (yolda/teslim + ödeme) / kuryeKonum -> POS okur.
// Kurallar: kuryeSiparis ve kuryeKonum koleksiyonlarını istemci YAZAMAZ; yalnızca bu fonksiyonlar yazar.
const POS_ROLES = ['admin', 'manager', 'cashier'];
const PAY = ['nakit', 'pos', 'havale'];
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const int = (v, lo, hi, d = 0) => { const x = Math.round(Number(v)); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : d; };
const idOf = (v) => str(v, 40).replace(/[^A-Za-z0-9_-]/g, '');

function cleanAssign(d) {
  const ticketId = idOf(d && d.ticketId); if (!ticketId) throw new Error('Hesap kimliği yok.');
  const courierUid = str(d.courierUid, 60).replace(/\//g, ''); if (!courierUid) throw new Error('Kurye seçilmedi.');
  return {
    ticketId, courierUid, name: str(d.name, 80), phone: str(d.phone, 30), address: str(d.address, 300), note: str(d.note, 300),
    lines: (Array.isArray(d.lines) ? d.lines : []).slice(0, 60).map((x) => str(x, 100)),
    totalKurus: int(d.totalKurus, 0, 100000000), dueKurus: int(d.dueKurus, 0, 100000000),
    lat: Number.isFinite(Number(d.lat)) && d.lat !== '' && d.lat != null ? Number(d.lat) : null,
    lng: Number.isFinite(Number(d.lng)) && d.lng !== '' && d.lng != null ? Number(d.lng) : null,
  };
}
// Durum akışı: atandi -> yolda -> teslim (geri dönüş yok). Tahsilat varsa teslimde ödeme türü şart.
function nextStatus(cur, want, dueKurus, pay) {
  const order = ['atandi', 'yolda', 'teslim'];
  const i = order.indexOf(cur); const j = order.indexOf(want);
  if (i < 0 || j < 0 || j !== i + 1) throw new Error('Bu durum değişikliği geçersiz.');
  if (want === 'teslim' && dueKurus > 0 && !PAY.includes(pay)) throw new Error('Ödeme türü seçilmeli.');
  return { status: want, pay: want === 'teslim' && dueKurus > 0 ? pay : '' };
}
const cleanPos = (d) => {
  const lat = Number(d && d.lat); const lng = Number(d && d.lng);
  if (!(lat >= -90 && lat <= 90) || !(lng >= -180 && lng <= 180) || (lat === 0 && lng === 0)) throw new Error('Konum geçersiz.');
  return { lat, lng, acc: int(d.acc, 0, 100000) };
};

module.exports = (deps) => {
  const { db, onCall, HttpsError, FieldValue, staffOf, bad, onDocumentWritten, getMessaging } = deps;
  const need = async (req, roles) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
    const s = await staffOf(req.auth.uid);
    if (!s || !roles.includes(s.role)) throw new HttpsError('permission-denied', 'Yetkiniz yok.');
    return s;
  };

  const kuryeAta = onCall(async (req) => {
    await need(req, POS_ROLES);
    let c; try { c = cleanAssign(req.data); } catch (e) { throw bad(e.message); }
    const cs = await staffOf(c.courierUid);
    if (!cs || cs.role !== 'courier') throw bad('Seçilen kişi kurye değil ya da pasif.');
    const ref = db.doc(`kuryeSiparis/${c.ticketId}`); const cur = await ref.get();
    if (cur.exists && cur.data().status === 'teslim') throw bad('Bu sipariş zaten teslim edilmiş.');
    const same = cur.exists && cur.data().courierUid === c.courierUid;
    await ref.set({ ...c, courierName: cs.name || '', status: same ? cur.data().status : 'atandi', pay: same ? (cur.data().pay || '') : '',
      assignedAt: same ? cur.data().assignedAt : FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    return { ok: true };
  });

  // Kurye "Yola çıktım" / "Teslim ettim" der; yalnızca KENDİ siparişinde.
  const kuryeDurum = onCall(async (req) => {
    const me = await need(req, ['courier']);
    const id = idOf(req.data && req.data.ticketId); if (!id) throw bad('Sipariş yok.');
    const ref = db.doc(`kuryeSiparis/${id}`);
    await db.runTransaction(async (tx) => {
      const s = await tx.get(ref);
      if (!s.exists || s.data().courierUid !== me.uid) throw new HttpsError('permission-denied', 'Bu sipariş size ait değil.');
      let r; try { r = nextStatus(s.data().status, str(req.data.status, 10), s.data().dueKurus, str(req.data.pay, 10)); } catch (e) { throw bad(e.message); }
      tx.update(ref, { status: r.status, pay: r.pay, [r.status + 'At']: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp() });
    });
    return { ok: true };
  });

  const kuryeKonum = onCall(async (req) => {
    const me = await need(req, ['courier']);
    let p; try { p = cleanPos(req.data); } catch (e) { throw bad(e.message); }
    await db.doc(`kuryeKonum/${me.uid}`).set({ ...p, name: me.name || '', at: FieldValue.serverTimestamp() });
    return { ok: true };
  });

  // Yeni atama (ya da kurye değişimi) olunca kuryenin telefonlarına bildirim.
  const kuryeBildirim = onDocumentWritten('kuryeSiparis/{id}', async (event) => {
    const a = event.data && event.data.after; if (!a || !a.exists) return;
    const nw = a.data(); const old = event.data.before && event.data.before.exists ? event.data.before.data() : null;
    if (nw.status !== 'atandi' || (old && old.courierUid === nw.courierUid)) return;
    const snap = await db.collectionGroup('devices').where('uid', '==', nw.courierUid).get();
    const tokens = snap.docs.map((d) => d.data().token).filter(Boolean);
    if (!tokens.length) return;
    await getMessaging().sendEachForMulticast({
      tokens, notification: { title: 'Yeni paket sipariş', body: `${nw.name || 'Müşteri'} · ${nw.address || ''}`.slice(0, 120) },
      android: { priority: 'high', notification: { channelId: 'default', sound: 'default' } },
      apns: { payload: { aps: { sound: 'default' } } }, data: { type: 'kurye', ticketId: event.params.id },
    });
  });

  return { kuryeAta, kuryeDurum, kuryeKonum, kuryeBildirim };
};
module.exports.cleanAssign = cleanAssign; module.exports.nextStatus = nextStatus; module.exports.cleanPos = cleanPos;
