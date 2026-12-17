// Müptela Club - sunucu kodu (Firebase Cloud Functions).
// 3) siparisVer / siparisDurum / tahsilat : Gel-Al ve Paket servis siparişleri (fiyat ve puan hesabı SUNUCUDA yapılır).
// 4) siparisBildirimi : sipariş durumu değişince müşteriye bildirim.
// 1) gonderBildirim : Yönetim panelinden "Bildirimi gönder"e basılınca çalışır.
// 2) islemBildirimi : Puan eklenince / ödül onaylanınca müşteriye otomatik bildirim gönderir.
const { onDocumentCreated, onDocumentUpdated, onDocumentDeleted } = require('firebase-functions/v2/firestore');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const { setGlobalOptions } = require('firebase-functions/v2');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');

// Mahalle eşleştirme (yazım hatasına toleranslı): büyük/küçük harf, Türkçe karakter (ı/i, ş/s, ğ/g, ü/u, ö/o, ç/c),
// "Mahallesi / Mah." eki, çift harf, ünlü eksikliği ve 1-2 harflik yazım hatası kabul edilir.
const fold = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[âàá]/g, 'a').replace(/[îí]/g, 'i').replace(/[ûú]/g, 'u')
  .replace(/\b(mahallesi|mahalle|mahalesi|mah|mh)\b\.?/g, ' ').replace(/[^a-z0-9]/g, '').replace(/(.)\1+/g, '$1');
const skel = (t) => t.slice(0, 1) + t.slice(1).replace(/[aeiou]/g, '');
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
// Girilen mahalleye en yakın hizmet bölgesinin kayıtlı adını döndürür; yoksa null.
function matchZone(zones, input) {
  const t = fold(input);
  if (t.length < 2) return null;
  let best = null; let bestD = 99;
  for (const z of zones || []) {
    const zt = fold(z);
    if (!zt) continue;
    if (zt === t) return z;
    const d = lev(t, zt);
    const lim = zt.length >= 9 ? 2 : zt.length >= 5 ? 1 : 0;
    const near = d <= lim || skel(t) === skel(zt);
    if (near && d < bestD) { best = z; bestD = d; }
  }
  return best;
}

initializeApp();
// Firestore konumunuz nam5 (ABD) olduğu için us-central1 uygundur. Avrupa seçtiyseniz europe-west1 yazın.
setGlobalOptions({ region: 'us-central1', maxInstances: 3 });
const db = getFirestore();

const LINK = `https://${process.env.GCLOUD_PROJECT}.web.app/`;
const BAD = new Set([
  'messaging/registration-token-not-registered',
  'messaging/invalid-registration-token',
  'messaging/invalid-argument',
]);

async function sendToDevices(devs, title, body) {
  let ok = 0; let fail = 0;
  for (let i = 0; i < devs.length; i += 500) {
    const chunk = devs.slice(i, i + 500);
    const res = await getMessaging().sendEachForMulticast({
      tokens: chunk.map((d) => d.token),
      notification: { title, body },
      webpush: {
        fcmOptions: { link: LINK },
        notification: { icon: '/icons/icon-192.png', badge: '/icons/icon-192.png' },
      },
    });
    ok += res.successCount; fail += res.failureCount;
    // Artık geçersiz olan cihaz kayıtlarını temizle
    await Promise.all(res.responses.map((r, j) =>
      (!r.success && BAD.has(r.error && r.error.code)) ? chunk[j].ref.delete().catch(() => {}) : null));
  }
  return { ok, fail };
}

// Kampanya bildirimleri yalnızca "kampanya iletisi izni" veren üyelere gider.
async function campaignTargets(q) {
  const devSnap = await db.collectionGroup('devices').get();
  let allowed;
  if (q.target === 'uye') {
    const c = await db.doc(`customers/${q.targetUid}`).get();
    allowed = new Set(c.exists && c.data().marketingConsent === true ? [c.id] : []);
  } else {
    const cs = await db.collection('customers').where('marketingConsent', '==', true).get();
    const now = Date.now();
    allowed = new Set(cs.docs.filter((d) => {
      if (q.target !== 'vip') return true;
      const u = d.data().membership && d.data().membership.until;
      return !!u && u.toMillis() > now;
    }).map((d) => d.id));
  }
  const devs = devSnap.docs.filter((d) => allowed.has(d.data().uid)).map((d) => ({ ref: d.ref, token: d.data().token }));
  return { devs, members: allowed.size };
}

exports.gonderBildirim = onDocumentCreated('pushQueue/{id}', async (event) => {
  const snap = event.data;
  if (!snap) return;
  const q = snap.data();
  if (q.status !== 'bekliyor') return;
  try {
    const { devs, members } = await campaignTargets(q);
    const r = devs.length ? await sendToDevices(devs, q.title, q.body) : { ok: 0, fail: 0 };
    await snap.ref.update({
      status: 'gonderildi', hedefUye: members, cihaz: devs.length, basarili: r.ok, hatali: r.fail,
      sentAt: FieldValue.serverTimestamp(),
    });
  } catch (e) {
    await snap.ref.update({ status: 'hata', hata: String((e && e.message) || e).slice(0, 200) });
  }
});


// Bildirim bonusu: üye bildirimleri açınca (cihaz kaydı varsa) bir kereye mahsus puan kazanır.
// Sunucuda, tek işlemde (atomik) verilir: üye başına bir kez ve cihaz başına bir kez (başka hesapla tekrar alınamaz).
exports.bildirimBonus = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
  const uid = req.auth.uid;
  const cRef = db.doc(`customers/${uid}`);
  const ss = await db.doc('settings/main').get();
  const pts = ss.exists && ss.data().notifBonusPoints !== undefined ? Math.floor(Number(ss.data().notifBonusPoints)) : 100;
  if (!(pts > 0) || pts > 5000) return { granted: false, reason: 'kapali' };
  const dev = await db.collection(`customers/${uid}/devices`).limit(5).get();
  if (dev.empty) return { granted: false, reason: 'cihaz-yok' };
  const sha = (v) => require('crypto').createHash('sha256').update(v).digest('hex');
  const hashes = dev.docs.map((d) => sha(String(d.data().token || d.id)));
  return db.runTransaction(async (tx) => {
    const cs = await tx.get(cRef);
    if (!cs.exists) throw new HttpsError('not-found', 'Üyelik bulunamadı.');
    if (cs.data().notifBonusAt) return { granted: false, reason: 'zaten' };
    // Hesap silinse bile kalan izler: cihaz + e-posta + telefon (yalnızca özet/hash saklanır, açık veri değil).
    const keys = [...hashes];
    const mail = String(cs.data().email || (req.auth.token && req.auth.token.email) || '').trim().toLowerCase();
    if (mail) keys.push(sha('e:' + mail));
    const phone = String(cs.data().phone || '').replace(/\D/g, '').slice(-10);
    if (phone.length === 10) keys.push(sha('p:' + phone));
    const claims = await Promise.all(keys.map((h) => tx.get(db.doc(`notifBonusClaims/${h}`))));
    if (claims.some((c) => c.exists && c.data().uid !== uid)) return { granted: false, reason: 'cihaz-kullanildi' };
    keys.forEach((h) => tx.set(db.doc(`notifBonusClaims/${h}`), { uid, createdAt: FieldValue.serverTimestamp() }));
    tx.set(db.doc(`transactions/notif_${uid}`), { type: 'bonus', customerId: uid, customerName: cs.data().name || '', staffId: 'sistem', staffName: 'Sistem', createdAt: FieldValue.serverTimestamp(), receiptKey: `notif_${uid}`, amountKurus: 0, points: pts, note: 'Bildirim bonusu' });
    tx.update(cRef, { points: FieldValue.increment(pts), notifBonusAt: FieldValue.serverTimestamp() });
    tx.set(db.collection('auditLogs').doc(), { action: 'bildirim_bonus', detail: `${cs.data().name || uid}: +${pts} puan (bildirim bonusu)`, targetId: uid, staffId: 'sistem', staffName: 'Sistem', createdAt: FieldValue.serverTimestamp() });
    return { granted: true, points: pts };
  });
});

// Üye hesabını silince alt koleksiyonlarını (cihazlar, kişiye özel teklifler) de temizle.
// (İstemci de cihazları siler; bu, yarım kalan silmelere karşı güvence.)
exports.uyeSilindi = onDocumentDeleted('customers/{uid}', async (event) => {
  try { await db.recursiveDelete(event.data.ref); } catch (e) { console.error('uyeSilindi', e && e.message); }
});

// Personel bildirimi: POS (veya sunucu) "staffNotifs" belgesi yazar; bu fonksiyon o rollerdeki AKTİF personelin
// kayıtlı telefon/tarayıcı cihazlarına (uygulama açık ya da kapalı) anında push gönderir. Olayı yapan kişiye gönderilmez.
exports.personelBildirimi = onDocumentCreated('staffNotifs/{id}', async (event) => {
  const snap = event.data; if (!snap) return;
  const n = snap.data(); const roles = Array.isArray(n.roles) ? n.roles : [];
  if (!roles.length) return;
  const st = await db.collection('staff').where('active', '==', true).get();
  const uids = st.docs.filter((d) => roles.includes(d.data().role) && d.id !== n.staffId).map((d) => d.id);
  const devs = [];
  for (const uid of uids) {
    const ts = await db.collection(`staff/${uid}/pushTokens`).get();
    ts.docs.forEach((t) => { if (t.data().token) devs.push({ ref: t.ref, token: t.data().token }); });
  }
  if (!devs.length) { await snap.ref.update({ pushSent: 0, pushFail: 0 }).catch(() => {}); return; }
  const r = await sendToDevices(devs, String(n.title || 'Müptela'), String(n.body || ''));
  await snap.ref.update({ pushSent: r.ok, pushFail: r.fail }).catch(() => {});
});

exports.islemBildirimi = onDocumentCreated('transactions/{id}', async (event) => {
  const t = event.data && event.data.data();
  if (!t || !t.customerId) return;
  const c = await db.doc(`customers/${t.customerId}`).get();
  const bal = c.exists ? c.data().points : null;
  const balText = bal === null ? '' : ` Güncel bakiyeniz: ${bal} puan.`;
  let title; let body;
  if (t.type === 'earn') { title = 'Puanınız eklendi'; body = `+${t.points} puan kazandınız.${balText}`; }
  else if (t.type === 'redeem') { title = 'Ödülünüz onaylandı'; body = `${t.note || 'Ödülünüz'} kullanıldı. Afiyet olsun!${balText}`; }
  else if (t.type === 'bonus') { title = 'Bonus puanınız eklendi'; body = `+${t.points} puan kazandınız (${t.note || 'bonus'}).${balText}`; }
  else if (t.type === 'gift') { title = 'Hediyeniz onaylandı'; body = `${t.note || 'Hediyeniz'} için afiyet olsun!`; }
  else if (t.type === 'adjust') { title = 'Puan bakiyeniz güncellendi'; body = balText.trim() || 'Bakiyeniz güncellendi.'; }
  else return;
  const ds = await db.collection(`customers/${t.customerId}/devices`).get();
  if (ds.empty) return;
  await sendToDevices(ds.docs.map((d) => ({ ref: d.ref, token: d.data().token })), title, body);
});

// ======================= GEL-AL ve PAKET SERVİS SİPARİŞLERİ =======================
const TZ = 'Europe/Istanbul';
function istNow(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[g('weekday')];
  const hh = g('hour') === '24' ? '00' : g('hour');
  return { day: `${g('year')}-${g('month')}-${g('day')}`, wd, min: parseInt(hh, 10) * 60 + parseInt(g('minute'), 10) };
}
const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
function win(d) {
  if (!d || d.closed) return null;
  const o = toMin(d.open); const c = toMin(d.close);
  return o === null || c === null ? null : { o, c };
}
// Aynı mantık istemcide de var (src/hours.js). Gece yarısını geçen saatler desteklenir.
function openState(hours, channel, now) {
  const ch = hours && hours[channel];
  if (!ch) return { open: false, reason: 'ayar' };
  if (ch.tempClosed) return { open: false, reason: 'gecici' };
  if ((hours.closedDates || []).includes(now.day)) return { open: false, reason: 'kapaligun' };
  const days = ch.days || {};
  const t = win(days[String(now.wd)]);
  if (t) {
    if (t.c > t.o ? (now.min >= t.o && now.min < t.c) : now.min >= t.o) return { open: true };
  }
  const y = win(days[String((now.wd + 6) % 7)]);
  if (y && y.c <= y.o && now.min < y.c) return { open: true };
  return { open: false, reason: 'saat' };
}

async function staffOf(uid) {
  const s = await db.doc(`staff/${uid}`).get();
  return s.exists && s.data().active === true ? { uid, ...s.data() } : null;
}
const bad = (msg) => new HttpsError('invalid-argument', msg);
// Menü kategorisinin hazırlayıcısı: 'barista' | 'asci' | '' (boş = ikisi de görür). Barista/Aşçı yalnızca kendi ürünlerini görür.
async function stationMap() {
  const sn = await db.collection('menuCategories').get();
  const m = new Map();
  sn.forEach((d) => { const v = d.data().station; m.set(d.id, v === 'barista' || v === 'asci' ? v : ''); });
  return m;
}

const trim = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const CH_NAME = { gelal: 'Gel-Al', paket: 'Paket servis' };

exports.siparisVer = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
  const uid = req.auth.uid;
  const d = req.data || {};
  const channel = d.channel === 'paket' ? 'paket' : 'gelal';
  const key = String(d.clientKey || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  if (key.length < 8) throw bad('Geçersiz istek.');
  const note = trim(d.note, 200);
  const raw = Array.isArray(d.items) ? d.items.slice(0, 40) : [];
  if (!raw.length) throw bad('Sepetiniz boş.');
  const qtys = new Map();
  for (const it of raw) {
    const id = String((it && it.id) || ''); const q = Math.floor(Number(it && it.qty));
    if (!id || id.includes('/') || !(q >= 1 && q <= 20)) throw bad('Sepet bilgisi geçersiz.');
    qtys.set(id, (qtys.get(id) || 0) + q);
  }
  if (qtys.size > 25 || [...qtys.values()].some((q) => q > 20)) throw bad('Sepet çok büyük.');

  const [hSnap, cSnap, dSnap] = await Promise.all([
    db.doc('settings/hours').get(), db.doc(`customers/${uid}`).get(),
    channel === 'paket' ? db.doc('settings/delivery').get() : Promise.resolve(null),
  ]);
  if (!cSnap.exists) throw new HttpsError('failed-precondition', 'Üyelik kaydınız bulunamadı.');
  const now = istNow();
  if (!openState(hSnap.exists ? hSnap.data() : null, channel, now).open) {
    throw new HttpsError('failed-precondition', `Şu an ${CH_NAME[channel]} siparişi alınmıyor. Çalışma saatlerini kontrol edin.`);
  }
  const c = cSnap.data();

  // Paket servis: ücret, minimum tutar ve adres SUNUCUDA, müşterinin kayıtlı bilgisinden alınır (istemciye güvenilmez).
  let fee = 0; let minOrder = 0; let address = null;
  if (channel === 'paket') {
    const dv = dSnap && dSnap.exists ? dSnap.data() : null;
    if (!dv || dv.enabled !== true) throw new HttpsError('failed-precondition', 'Paket servis şu an kapalı.');
    fee = Number.isInteger(dv.feeKurus) && dv.feeKurus >= 0 && dv.feeKurus <= 50000 ? dv.feeKurus : 5000;
    minOrder = Number.isInteger(dv.minOrderKurus) && dv.minOrderKurus > 0 ? dv.minOrderKurus : 0;
    const a = c.address || {};
    address = { neighborhood: trim(a.neighborhood, 60), street: trim(a.street, 100), detail: trim(a.detail, 80), note: trim(a.note, 120) };
    if (!address.neighborhood || !address.street || !address.detail) throw new HttpsError('failed-precondition', 'Paket servis için Profil sekmesinden adresinizi (mahalle, sokak, bina/daire no) kaydedin.');
    const zones = Array.isArray(dv.zones) ? dv.zones : [];
    if (zones.length) {
      const zm = matchZone(zones, address.neighborhood);
      if (!zm) throw new HttpsError('failed-precondition', 'Adresiniz paket servis bölgemizin dışında.');
      address.neighborhood = zm;
    }
    if (!/^05\d{9}$/.test(String(c.phone || '').replace(/[\s()-]/g, ''))) throw new HttpsError('failed-precondition', 'Kuryenin ulaşabilmesi için Profil sekmesinde geçerli bir telefon numarası olmalı.');
  }

  const ids = [...qtys.keys()];
  const [snaps, stations] = await Promise.all([db.getAll(...ids.map((id) => db.doc(`menuItems/${id}`))), stationMap()]);
  const lines = []; let items = 0;
  for (const sn of snaps) {
    const m = sn.exists ? sn.data() : null;
    if (!m || m.active !== true || m.available === false || !Number.isInteger(m.priceKurus) || m.priceKurus <= 0) {
      throw new HttpsError('failed-precondition', `"${(m && m.name) || 'Bir ürün'}" şu an satışta değil. Sepetinizi güncelleyin.`);
    }
    const qty = qtys.get(sn.id);
    lines.push({ id: sn.id, name: String(m.name).slice(0, 80), qty, priceKurus: m.priceKurus, station: stations.get(m.categoryId) || '' });
    items += qty * m.priceKurus;
  }
  if (items <= 0 || items > 5000000) throw bad('Sipariş tutarı geçersiz.');
  if (items < minOrder) throw new HttpsError('failed-precondition', `Paket servis için en az ${(minOrder / 100).toLocaleString('tr-TR')} TL sipariş gerekir.`);
  const total = items + fee;

  const orderRef = db.doc(`orders/${uid}_${key}`);
  let noText = '';
  await db.runTransaction(async (tx) => {
    const ex = await tx.get(orderRef);
    if (ex.exists) { noText = ex.data().noText || String(ex.data().no); return; } // aynı istek tekrar gelirse yeni sipariş açılmaz
    const open = await tx.get(db.collection('orders').where('customerId', '==', uid).where('open', '==', true).limit(4));
    if (open.size >= 3) throw new HttpsError('resource-exhausted', 'En fazla 3 açık siparişiniz olabilir. Önceki siparişlerin tamamlanmasını bekleyin.');
    const cRef = db.doc(`counters/orders_${now.day}_${channel}`);
    const cs = await tx.get(cRef);
    const no = (cs.exists ? cs.data().n : 0) + 1;
    noText = (channel === 'paket' ? 'P' : 'G') + no;
    tx.set(cRef, { n: no });
    tx.set(orderRef, {
      no, noText, day: now.day, channel, status: 'yeni', open: true, payment: 'bekliyor',
      customerId: uid, customerName: trim(c.name, 80), customerPhone: trim(c.phone, 20),
      items: lines, itemsKurus: items, deliveryFeeKurus: fee, totalKurus: total, note,
      ...(address ? { address } : {}), createdAt: FieldValue.serverTimestamp(),
    });
  });
  return { id: orderRef.id, no: noText, totalKurus: total };
});

// Garson / kasiyer / müdür: masa için sipariş. Sipariş doğrudan "onaylandı" açılır (onay beklenmez).
exports.masaSiparis = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
  const st = await staffOf(req.auth.uid);
  if (!st || !['owner', 'admin', 'manager', 'cashier', 'waiter'].includes(st.role)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
  const d = req.data || {};
  const key = String(d.clientKey || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);
  if (key.length < 8) throw bad('Geçersiz istek.');
  const tableId = String(d.tableId || '');
  if (!tableId || tableId.includes('/')) throw bad('Masa seçin.');
  const note = trim(d.note, 200);
  const raw = Array.isArray(d.items) ? d.items.slice(0, 60) : [];
  if (!raw.length) throw bad('Sipariş boş.');
  const qtys = new Map();
  for (const it of raw) {
    const id = String((it && it.id) || ''); const q = Math.floor(Number(it && it.qty));
    if (!id || id.includes('/') || !(q >= 1 && q <= 50)) throw bad('Sipariş bilgisi geçersiz.');
    qtys.set(id, (qtys.get(id) || 0) + q);
  }
  if (qtys.size > 40) throw bad('Sipariş çok büyük.');
  const [tSnap, stations] = await Promise.all([db.doc(`tables/${tableId}`).get(), stationMap()]);
  if (!tSnap.exists || tSnap.data().active === false) throw new HttpsError('failed-precondition', 'Masa bulunamadı veya kapalı.');
  const t = tSnap.data();
  const snaps = await db.getAll(...[...qtys.keys()].map((id) => db.doc(`menuItems/${id}`)));
  const lines = []; let items = 0;
  for (const sn of snaps) {
    const m = sn.exists ? sn.data() : null;
    if (!m || m.active !== true || m.available === false || !Number.isInteger(m.priceKurus) || m.priceKurus <= 0) {
      throw new HttpsError('failed-precondition', `"${(m && m.name) || 'Bir ürün'}" şu an satışta değil.`);
    }
    const qty = qtys.get(sn.id);
    lines.push({ id: sn.id, name: String(m.name).slice(0, 80), qty, priceKurus: m.priceKurus, station: stations.get(m.categoryId) || '' });
    items += qty * m.priceKurus;
  }
  if (items <= 0 || items > 5000000) throw bad('Sipariş tutarı geçersiz.');
  const now = istNow();
  const orderRef = db.doc(`orders/masa_${st.uid}_${key}`);
  let noText = '';
  await db.runTransaction(async (tx) => {
    const ex = await tx.get(orderRef);
    if (ex.exists) { noText = ex.data().noText; return; } // aynı istek tekrar gelirse yeni sipariş açılmaz
    const cRef = db.doc(`counters/orders_${now.day}_masa`);
    const cs = await tx.get(cRef);
    const no = (cs.exists ? cs.data().n : 0) + 1;
    noText = 'M' + no;
    tx.set(cRef, { n: no });
    tx.set(orderRef, {
      no, noText, day: now.day, channel: 'masa', status: 'onaylandi', open: true, payment: 'bekliyor',
      customerId: null, customerName: trim(t.name, 60), customerPhone: '',
      tableId, tableName: trim(t.name, 60), tableArea: trim(t.area, 40), waiterId: st.uid, waiterName: trim(st.name || st.email, 60),
      items: lines, itemsKurus: items, deliveryFeeKurus: 0, totalKurus: items, note,
      createdAt: FieldValue.serverTimestamp(), onaylandiAt: FieldValue.serverTimestamp(),
    });
  });
  return { id: orderRef.id, no: noText, totalKurus: items };
});

const NEXT_GELAL = { yeni: ['onaylandi', 'iptal'], onaylandi: ['hazirlaniyor', 'iptal'], hazirlaniyor: ['hazir', 'iptal'], hazir: ['teslim', 'iptal'] };
const NEXT_PAKET = { ...NEXT_GELAL, hazir: ['yolda', 'iptal'], yolda: ['teslim', 'iptal'] };
const ACTION = { onayla: 'onaylandi', hazirlaniyor: 'hazirlaniyor', hazir: 'hazir', yolda: 'yolda', teslim: 'teslim', iptal: 'iptal' };
const label = (o) => o.noText || String(o.no);
const auditLog = (tx, st, action, detail, targetId) =>
  tx.set(db.collection('auditLogs').doc(), { action, detail, targetId, staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });

exports.siparisDurum = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
  const uid = req.auth.uid;
  const orderId = String((req.data && req.data.orderId) || '');
  const target = ACTION[req.data && req.data.action];
  if (!orderId || orderId.includes('/') || !target) throw bad('Geçersiz istek.');
  const st = await staffOf(uid);
  const role = st && st.role;
  await db.runTransaction(async (tx) => {
    const ref = db.doc(`orders/${orderId}`);
    const sn = await tx.get(ref);
    if (!sn.exists) throw new HttpsError('not-found', 'Sipariş bulunamadı.');
    const o = sn.data();
    const mine = o.customerId === uid;
    // Yetki: müşteri yalnızca kendi "yeni" siparişini iptal eder; mutfak yalnızca hazırlama adımlarını; kasiyer/yönetici hepsini.
    if (st && (role === 'owner' || role === 'admin' || role === 'manager' || role === 'cashier')) { /* tam yetki */ }
    else if (st && role === 'waiter') { if (!['hazirlaniyor', 'hazir', 'teslim'].includes(target) && !(target === 'iptal' && (o.status === 'yeni' || o.channel === 'masa'))) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.'); }
    else if (st && role === 'kitchen') { if (!['hazirlaniyor', 'hazir'].includes(target)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.'); }
    else if (mine && target === 'iptal' && o.status === 'yeni') { /* müşteri iptali */ }
    else throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
    const next = (o.channel === 'paket' ? NEXT_PAKET : NEXT_GELAL)[o.status] || [];
    if (!next.includes(target)) throw new HttpsError('failed-precondition', 'Bu sipariş artık bu adıma geçemez. Ekranı yenileyin.');
    if (target === 'iptal' && o.payment === 'tahsil') throw new HttpsError('failed-precondition', 'Tahsil edilmiş sipariş iptal edilemez. Yönetici puan düzeltmesi yapmalı.');
    const upd = { status: target, [`${target}At`]: FieldValue.serverTimestamp(), updatedBy: uid };
    if (target === 'iptal') { upd.open = false; upd.cancelledBy = mine && !st ? 'musteri' : 'personel'; }
    if (target === 'teslim' && o.payment === 'tahsil') upd.open = false;
    tx.update(ref, upd);
    if (st) auditLog(tx, st, 'siparis_durum', `#${label(o)} ${o.status} → ${target}`, orderId);
  });
  return { ok: true };
});

exports.tahsilat = onCall(async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
  const st = await staffOf(req.auth.uid);
  if (!st || !['owner', 'admin', 'manager', 'cashier'].includes(st.role)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
  const orderId = String((req.data && req.data.orderId) || '');
  const method = req.data && req.data.method;
  if (!orderId || orderId.includes('/') || !['nakit', 'pos'].includes(method)) throw bad('Geçersiz istek.');
  const out = await db.runTransaction(async (tx) => {
    const ref = db.doc(`orders/${orderId}`);
    const sn = await tx.get(ref);
    if (!sn.exists) throw new HttpsError('not-found', 'Sipariş bulunamadı.');
    const o = sn.data();
    if (o.payment === 'tahsil') throw new HttpsError('already-exists', 'Bu siparişin ödemesi zaten alınmış.');
    if (!['onaylandi', 'hazirlaniyor', 'hazir', 'yolda', 'teslim'].includes(o.status)) throw new HttpsError('failed-precondition', 'Ödeme, sipariş onaylandıktan sonra alınır.');
    const cRef = db.doc(`customers/${o.customerId || '_masa'}`); // masa siparişinde müşteri yoktur (puan verilmez)
    const [cs, ss] = await Promise.all([tx.get(cRef), tx.get(db.doc('settings/main'))]);
    const per = (ss.exists && Number(ss.data().pointsPerTL)) || 1;
    const c = cs.exists ? cs.data() : null;
    const until = c && c.membership && c.membership.until;
    const mult = until && until.toMillis() > Date.now() ? Number(c.membership.multiplier) || 1 : 1;
    // Puan yalnızca ürün tutarından hesaplanır; paket ücretine puan verilmez.
    const base = Number.isInteger(o.itemsKurus) ? o.itemsKurus : o.totalKurus;
    const points = c ? Math.floor((base * per * mult) / 100 + 1e-9) : 0;
    const key = `${o.day.replace(/-/g, '')}_SIP${label(o)}`;
    if (c) {
      tx.set(db.doc(`transactions/${key}`), {
        type: 'earn', customerId: o.customerId, customerName: o.customerName, staffId: st.uid, staffName: st.name || '',
        createdAt: FieldValue.serverTimestamp(), receiptKey: key, receiptNo: `SIP${label(o)}`, amountKurus: o.totalKurus, points,
        multiplier: mult, orderId, method, deliveryFeeKurus: o.deliveryFeeKurus || 0,
      });
      tx.update(cRef, { points: FieldValue.increment(points), totalSpentKurus: FieldValue.increment(o.totalKurus), lastVisit: FieldValue.serverTimestamp(), lastTxId: key });
    }
    tx.update(ref, { payment: 'tahsil', paymentMethod: method, paidAt: FieldValue.serverTimestamp(), paidBy: st.uid, pointsAwarded: points, open: o.status === 'teslim' ? false : true });
    auditLog(tx, st, 'tahsilat', `#${label(o)} · ${(o.totalKurus / 100).toFixed(2)} TL · ${method} · +${points} puan`, orderId);
    return { points };
  });
  return out;
});

const STATUS_PUSH = {
  onaylandi: ['Siparişiniz onaylandı', 'Siparişiniz alındı, hazırlanmaya başlanacak.'],
  hazirlaniyor: ['Siparişiniz hazırlanıyor', 'Biraz sonra hazır olacak.'],
  hazir: ['Siparişiniz hazır!', 'Gel-Al siparişinizi kasadan alabilirsiniz.'],
  yolda: ['Siparişiniz yola çıktı', 'Kuryemiz adresinize doğru yolda.'],
  iptal: ['Siparişiniz iptal edildi', 'Detay için işletmeyle iletişime geçebilirsiniz.'],
};
exports.siparisBildirimi = onDocumentUpdated('orders/{id}', async (event) => {
  const b = event.data.before.data(); const a = event.data.after.data();
  if (!b || !a || b.status === a.status) return;
  if (!a.customerId) return; // masa siparişi: bildirim gidecek müşteri yok
  if (a.status === 'iptal' && a.cancelledBy === 'musteri') return;
  let m = STATUS_PUSH[a.status];
  if (!m) return;
  if (a.status === 'hazir' && a.channel === 'paket') m = ['Siparişiniz hazır', 'Kurye siparişinizi teslim almak üzere.'];
  const ds = await db.collection(`customers/${a.customerId}/devices`).get();
  if (ds.empty) return;
  await sendToDevices(ds.docs.map((d) => ({ ref: d.ref, token: d.data().token })), `${m[0]} (#${label(a)})`, m[1]);
});

// ───────────────────────────────────────────────────────────────────────────
// 5) YAZICI KUYRUĞU (Sürüm 2)
// Sunucu fişi hazırlar ve "printJobs" kuyruğuna yazar. Kasa bilgisayarındaki küçük "yazıcı köprüsü"
// (print-bridge klasörü) kuyruğu dinler ve yerel ağdaki yazıcılara (9100 portu) basar.
// Yazıcıya internetten doğrudan erişilmez; köprü yalnızca kafe içi ağda çalışır.
// Mali belge DEĞİLDİR; operasyon (bilgi) fişidir.
// ───────────────────────────────────────────────────────────────────────────
const BIZ = 'MÜPTELA CONSEPT CAFE';
const PRINTERS = ['kasa', 'mutfak'];
const trTl = (k) => `${(k / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} TL`;
const istText = (ts) => {
  const d = ts && ts.toDate ? ts.toDate() : new Date();
  return new Intl.DateTimeFormat('tr-TR', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).format(d);
};

function wrapText(s, w) {
  const out = []; let cur = '';
  for (const word of String(s).split(/\s+/)) {
    if (!word) continue;
    let wd = word;
    while (wd.length > w) { if (cur) { out.push(cur); cur = ''; } out.push(wd.slice(0, w)); wd = wd.slice(w); }
    if (!cur) cur = wd;
    else if ((cur + ' ' + wd).length <= w) cur += ' ' + wd;
    else { out.push(cur); cur = wd; }
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}
function leftRight(l, r, cols) {
  const rows = wrapText(l, Math.max(8, cols - r.length - 1));
  const last = rows.pop();
  const pad = Math.max(1, cols - last.length - r.length);
  return [...rows, last + ' '.repeat(pad) + r];
}
const L = (t, o = {}) => ({ t: String(t), ...o });

// kind: fis | tekrar | iptal | test
function buildTicket(o, printer, kind, cols) {
  const lines = [];
  const rule = L('-'.repeat(cols));
  const push = (...x) => lines.push(...x);
  if (kind === 'test') {
    push(L('YAZICI TESTİ', { c: 1, big: 1, b: 1 }), L(printer === 'kasa' ? 'KASA YAZICISI' : 'MUTFAK YAZICISI', { c: 1, b: 1 }), rule,
      L('Türkçe karakter testi:'), L('ç Ç ğ Ğ ı İ ö Ö ş Ş ü Ü'), L('ÇAĞRI ÖĞÜŞ İŞ ÜZÜM IĞDIR'), rule,
      L(`Tarih: ${istText()}`), L('Karakterler bozuksa yazıcı kod sayfasını', { c: 1 }), L('ayarlardan değiştirin.', { c: 1 }));
    return lines;
  }
  const paket = o.channel === 'paket';
  const masa = o.channel === 'masa';
  const chName = paket ? 'PAKET SERVİS' : masa ? `MASA ${o.tableName || ''}` : 'GEL-AL';
  const no = o.noText || String(o.no);
  if (printer === 'kasa') push(L(BIZ, { c: 1, b: 1 }));
  else push(L('MUTFAK', { c: 1, b: 1, big: 1 }));
  if (kind === 'tekrar') push(L('*** TEKRAR BASKI ***', { c: 1, b: 1 }));
  if (kind === 'iptal') push(L('*** İPTAL EDİLDİ ***', { c: 1, b: 1, big: 1 }));
  if (kind === 'odeme') push(L('*** ÖDEME ALINDI ***', { c: 1, b: 1 }));
  push(L(`${chName} #${no}`, { c: 1, b: 1, big: 1 }), L(istText(o.createdAt), { c: 1 }), rule);
  if (printer === 'kasa') {
    push(L(masa ? `Garson: ${o.waiterName || ''}` : `Müşteri: ${o.customerName || ''}`));
    if (o.customerPhone) push(L(`Tel: ${o.customerPhone}`));
    if (paket && o.address) {
      const a = o.address;
      for (const t of wrapText(`Adres: ${[a.neighborhood, a.street, a.detail].filter(Boolean).join(', ')}`, cols)) push(L(t, { b: 1 }));
      if (a.note) for (const t of wrapText(`Tarif: ${a.note}`, cols)) push(L(t));
    }
    push(rule);
  }
  for (const x of (o.items || [])) {
    if (printer === 'kasa') {
      for (const t of leftRight(`${x.qty} x ${x.name}`, trTl(x.qty * x.priceKurus), cols)) push(L(t));
    } else {
      for (const t of wrapText(`${x.qty} x ${x.name}`, Math.floor(cols / 2))) push(L(t, { big: 1, b: 1 }));
    }
  }
  if (o.note) {
    push(rule);
    for (const t of wrapText(`NOT: ${o.note}`, printer === 'kasa' ? cols : Math.floor(cols / 2))) push(L(t, { b: 1, big: printer === 'mutfak' ? 1 : 0 }));
  }
  if (printer === 'kasa' && kind !== 'iptal') {
    push(rule);
    if (paket) for (const t of leftRight('Ürünler', trTl(o.itemsKurus || 0), cols)) push(L(t));
    if (paket) for (const t of leftRight('Paket ücreti', trTl(o.deliveryFeeKurus || 0), cols)) push(L(t));
    for (const t of leftRight('TOPLAM', trTl(o.totalKurus || 0), cols)) push(L(t, { b: 1 }));
    const pay = o.payment === 'tahsil' ? `${o.paymentMethod === 'pos' ? 'POS' : 'Nakit'} alındı` : (paket ? 'Kapıda ödenecek' : 'Kasada ödenecek');
    push(L(`Ödeme: ${pay}`), rule, L('Mali değeri yoktur (bilgi fişi)', { c: 1 }));
  }
  return lines;
}

async function printCfg() {
  const [c, s] = await Promise.all([db.doc('settings/printing').get(), db.doc('settings/printerStatus').get()]);
  const cfg = c.exists ? c.data() : {};
  const st = s.exists ? s.data() : {};
  const pr = cfg.printers || {};
  const verified = PRINTERS.every((p) => st.printers && st.printers[p] && st.printers[p].testOkAt);
  let mode = ['manuel', 'onay', 'gelir'].includes(cfg.mode) ? cfg.mode : 'onay';
  if (mode === 'gelir' && !verified) mode = 'onay'; // bağlantı doğrulanmadan sipariş-anında otomatik baskı yapılmaz
  return {
    mode, verified, stationId: cfg.stationId || '',
    printers: Object.fromEntries(PRINTERS.map((p) => [p, { enabled: !pr[p] || pr[p].enabled !== false, cols: Number(pr[p] && pr[p].cols) || 42 }])),
  };
}

// Aynı iş iki kez oluşmasın diye kimlik sabittir; create() zaten varsa sessizce geçilir.
async function enqueue(orderId, o, printers, kind, cfg, unique) {
  for (const p of printers) {
    if (!cfg.printers[p].enabled) continue;
    const id = `${orderId}__${p}__${kind}${unique ? `__${unique}` : ''}`;
    try {
      await db.doc(`printJobs/${id}`).create({
        orderId, orderNo: o ? (o.noText || String(o.no)) : '', printer: p, kind, status: 'bekliyor', tries: 0,
        lines: buildTicket(o, p, kind, cfg.printers[p].cols), cols: cfg.printers[p].cols,
        createdAt: FieldValue.serverTimestamp(),
      });
    } catch (e) { if (!(e && (e.code === 6 || /ALREADY_EXISTS/.test(String(e.message))))) throw e; }
  }
}

exports.yaziciSiparisGeldi = onDocumentCreated('orders/{id}', async (event) => {
  const o = event.data.data(); const cfg = await printCfg();
  // Garson (masa) siparişi, yazıcı modundan bağımsız olarak doğrudan MUTFAK yazıcısına basılır (fiyatsız mutfak fişi).
  // Kasa fişi masa siparişinde ödeme alınınca çıkar.
  if (o.channel === 'masa' && o.status === 'onaylandi') { await enqueue(event.params.id, o, ['mutfak'], 'fis', cfg); return; }
  if (cfg.mode !== 'gelir') return;
  await enqueue(event.params.id, o, PRINTERS, 'fis', cfg);
});

exports.yaziciSiparisDurum = onDocumentUpdated('orders/{id}', async (event) => {
  const b = event.data.before.data(); const a = event.data.after.data();
  if (!b || !a || b.status === a.status) return;
  const cfg = await printCfg();
  if (a.status === 'onaylandi' && (cfg.mode === 'onay' || cfg.mode === 'gelir')) {
    await enqueue(event.params.id, a, PRINTERS, 'fis', cfg);
  } else if (a.status === 'iptal') {
    // Daha önce basılmış (yazıcıya gönderilmiş) siparişin iptal fişi çıkar.
    const js = await db.collection('printJobs').where('orderId', '==', event.params.id).get();
    const sent = new Set(js.docs.map((d) => d.data()).filter((j) => j.kind !== 'iptal' && j.status === 'gonderildi').map((j) => j.printer));
    if (sent.size) await enqueue(event.params.id, a, [...sent], 'iptal', cfg);
  }
});

// Ödeme alınınca kasa yazıcısından fiş çıkar (tüm kanallar). Mod ne olursa olsun otomatiktir.
exports.yaziciOdeme = onDocumentUpdated('orders/{id}', async (event) => {
  const b = event.data.before.data(); const a = event.data.after.data();
  if (!b || !a || b.payment === 'tahsil' || a.payment !== 'tahsil') return;
  const cfg = await printCfg();
  await enqueue(event.params.id, a, ['kasa'], 'odeme', cfg);
});

// Garson / kasiyer / müdür: masanın açık siparişlerini başka masaya taşır (birleştirme de olur). Mutfağa bilgi fişi gider.
exports.masaTasi = onCall(async (req) => {
  const st = await requireStaff(req, ['owner', 'admin', 'manager', 'cashier', 'waiter']);
  const fromId = String((req.data && req.data.fromId) || ''); const toId = String((req.data && req.data.toId) || '');
  if (!fromId || !toId || fromId.includes('/') || toId.includes('/') || fromId === toId) throw bad('Taşınacak ve hedef masayı seçin.');
  const [fs, ts] = await Promise.all([db.doc(`tables/${fromId}`).get(), db.doc(`tables/${toId}`).get()]);
  if (!fs.exists) throw new HttpsError('not-found', 'Masa bulunamadı.');
  if (!ts.exists || ts.data().active === false) throw new HttpsError('failed-precondition', 'Hedef masa bulunamadı veya kapalı.');
  const to = ts.data(); const from = fs.data();
  const qs = await db.collection('orders').where('channel', '==', 'masa').where('tableId', '==', fromId).where('open', '==', true).limit(60).get();
  if (qs.empty) throw new HttpsError('failed-precondition', 'Bu masada taşınacak açık sipariş yok.');
  const batch = db.batch();
  let kitchen = false; const nos = [];
  qs.docs.forEach((d) => {
    const o = d.data(); nos.push(label(o));
    if (['onaylandi', 'hazirlaniyor', 'hazir'].includes(o.status)) kitchen = true;
    batch.update(d.ref, { tableId: toId, tableName: trim(to.name, 60), tableArea: trim(to.area, 40), customerName: trim(to.name, 60), movedAt: FieldValue.serverTimestamp(), movedBy: st.uid });
  });
  batch.set(db.collection('auditLogs').doc(), { action: 'masa_tasi', detail: `${from.name} → ${to.name} (${nos.map((n) => '#' + n).join(', ')})`, targetId: fromId, staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
  await batch.commit();
  if (kitchen) {
    try {
      const cfg = await printCfg();
      if (cfg.printers.mutfak.enabled) {
        const cols = cfg.printers.mutfak.cols; const rule = L('-'.repeat(cols));
        const lines = [L('MUTFAK', { c: 1, b: 1, big: 1 }), L('*** MASA DEĞİŞTİ ***', { c: 1, b: 1, big: 1 }), L(istText(), { c: 1 }), rule,
          ...wrapText(`${from.name} -> ${to.name}`, Math.floor(cols / 2)).map((t) => L(t, { big: 1, b: 1 })), rule,
          ...wrapText(`Siparişler: ${nos.map((n) => '#' + n).join(', ')}`, cols).map((t) => L(t))];
        await db.doc(`printJobs/tasi_${Date.now()}_${fromId.slice(0, 6)}`).create({ orderId: qs.docs[0].id, orderNo: nos[0], printer: 'mutfak', kind: 'tasi', status: 'bekliyor', tries: 0, lines, cols, createdAt: FieldValue.serverTimestamp() });
      }
    } catch (e) { console.error('masaTasi yazdır', e); }
  }
  return { moved: qs.size, to: to.name };
});

async function requireStaff(req, roles) {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
  const st = await staffOf(req.auth.uid);
  if (!st || !roles.includes(st.role)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
  return st;
}


// Trendyol Go bağlantı bilgileri (API Key/Secret dahil) yalnızca sunucuda tutulur: secrets/* istemciye kapalıdır.
const TGO_KEYS = ['supplierId', 'storeId', 'executor', 'env'];
exports.tgoAyarKaydet = onCall(async (req) => {
  const st = await requireStaff(req, ['owner', 'admin', 'manager']);
  const d = req.data || {}; const o = { updatedBy: st.uid, updatedAt: FieldValue.serverTimestamp() };
  for (const k of TGO_KEYS) if (typeof d[k] === 'string') o[k] = d[k].trim().slice(0, 200);
  if (typeof d.apiKey === 'string' && d.apiKey.trim()) o.apiKey = d.apiKey.trim().slice(0, 300);
  if (typeof d.apiSecret === 'string' && d.apiSecret.trim()) o.apiSecret = d.apiSecret.trim().slice(0, 300);
  if (typeof d.enabled === 'boolean') o.enabled = d.enabled;
  if (typeof d.autoAccept === 'boolean') o.autoAccept = d.autoAccept;
  if (d.prepMin != null) o.prepMin = Math.min(120, Math.max(1, parseInt(d.prepMin, 10) || 20));
  await db.doc('secrets/trendyolGo').set(o, { merge: true });
  return { ok: true };
});
exports.tgoAyarGetir = onCall(async (req) => {
  await requireStaff(req, ['owner', 'admin', 'manager', 'cashier']);
  const s = await db.doc('secrets/trendyolGo').get();
  if (!s.exists) return { exists: false };
  const { updatedAt, updatedBy, bulutSon, bulutAcan, ...rest } = s.data();
  return { exists: true, ...rest, bulutOk: !!(bulutSon && bulutSon.ok), bulutAt: bulutSon && bulutSon.at && bulutSon.at.toMillis ? bulutSon.at.toMillis() : 0 };
});

// Elle "Fiş yazdır" / "Tekrar bas"
exports.fisYazdir = onCall(async (req) => {
  const st = await requireStaff(req, ['owner', 'admin', 'manager', 'cashier']);
  const orderId = String((req.data && req.data.orderId) || '');
  const which = req.data && req.data.printer;
  if (!orderId || orderId.includes('/')) throw bad('Geçersiz istek.');
  const printers = which === 'kasa' || which === 'mutfak' ? [which] : PRINTERS;
  const sn = await db.doc(`orders/${orderId}`).get();
  if (!sn.exists) throw new HttpsError('not-found', 'Sipariş bulunamadı.');
  const o = sn.data(); const cfg = await printCfg();
  const prev = await db.collection('printJobs').where('orderId', '==', orderId).get();
  for (const p of printers) {
    const was = prev.docs.some((d) => d.data().printer === p && d.data().kind !== 'iptal' && d.data().status === 'gonderildi');
    await enqueue(orderId, o, [p], was ? 'tekrar' : 'fis', cfg, was ? String(Date.now()) : `m${Date.now()}`);
  }
  await db.collection('auditLogs').add({ action: 'fis_yazdir', detail: `#${label(o)} ${printers.join('+')}`, targetId: orderId, staffId: req.auth.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

exports.yaziciTest = onCall(async (req) => {
  await requireStaff(req, ['owner', 'admin', 'manager']);
  const which = req.data && req.data.printer;
  const cfg = await printCfg();
  await enqueue(`test${Date.now()}`, null, which === 'kasa' || which === 'mutfak' ? [which] : PRINTERS, 'test', cfg);
  return { ok: true };
});

// Hata veren işi yeniden dener.
exports.yaziciIsTekrar = onCall(async (req) => {
  await requireStaff(req, ['owner', 'admin', 'manager', 'cashier']);
  const id = String((req.data && req.data.jobId) || '');
  if (!id || id.includes('/')) throw bad('Geçersiz istek.');
  const ref = db.doc(`printJobs/${id}`);
  await db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists) throw new HttpsError('not-found', 'İş bulunamadı.');
    if (!['hata', 'suresi-doldu'].includes(s.data().status)) throw new HttpsError('failed-precondition', 'Bu iş yeniden denenemez.');
    tx.update(ref, { status: 'bekliyor', tries: 0, lastError: FieldValue.delete(), retryAt: FieldValue.serverTimestamp() });
  });
  return { ok: true };
});

// ───────────────────────────────────────────────────────────────────────────
// 6) VERİLERİ SIFIRLAMA (iki kişi onayı şart)
// İşletme sahibi talep eder; farklı bir kişi (müdür veya başka bir işletme sahibi) onaylayınca sıfırlama çalışır.
// Her iki taraf da "SIFIRLA" yazmak zorundadır. Talep 24 saat geçerlidir. Personel yetkileri, menü, ayarlar, masalar,
// toptancı/çalışan/stok kalemi tanımları, reçeteler ve denetim kayıtları HİÇBİR ZAMAN silinmez.
// ───────────────────────────────────────────────────────────────────────────
const RESET_SCOPES = {
  muhasebe: { label: 'Muhasebe (gün sonu, giderler, toptancı hareketleri ve bakiyeler, avans/maaş, cafe satışı)', cols: ['acctDays', 'acctExpenses', 'acctSales', 'acctLedger', 'acctLedgerDays', 'acctStaffDays', 'acctAdvances', 'acctBalances'] },
  stok: { label: 'Stok (hareketler silinir, stok miktarları 0 olur)', cols: ['stockMoves'] },
  siparis: { label: 'Siparişler ve yazdırma kuyruğu', cols: ['orders', 'printJobs', 'counters'] },
  musteri: { label: 'Müşteri puanları ve işlem geçmişi (üyelikler kalır, puanlar 0 olur)', cols: ['transactions', 'redemptions'] },
};
const isResetter = (st) => st && ['owner', 'manager', 'admin'].includes(st.role);
const RESET_WORD = 'SIFIRLA';
const sameWord = (v) => String(v || '').trim().toLocaleUpperCase('tr-TR').replace(/İ/g, 'I') === RESET_WORD;

exports.sifirlaIstek = onCall(async (req) => {
  const st = req.auth ? await staffOf(req.auth.uid) : null;
  if (!st || st.role !== 'owner') throw new HttpsError('permission-denied', 'Sıfırlama talebini yalnızca işletme sahibi oluşturur.');
  const d = req.data || {};
  if (!sameWord(d.word)) throw bad('Onay için SIFIRLA yazın.');
  const scopes = (Array.isArray(d.scopes) ? d.scopes : []).filter((k) => RESET_SCOPES[k]);
  if (!scopes.length) throw bad('Sıfırlanacak en az bir bölüm seçin.');
  const open = await db.collection('resetRequests').where('status', '==', 'bekliyor').get();
  const live = open.docs.filter((x) => x.data().expiresAt.toMillis() > Date.now());
  if (live.length) throw new HttpsError('failed-precondition', 'Onay bekleyen bir sıfırlama talebi zaten var. Önce onu iptal edin veya onaylayın.');
  const ref = db.collection('resetRequests').doc();
  await ref.set({
    scopes, status: 'bekliyor', requestedBy: st.uid, requestedByName: st.name || st.email || '',
    createdAt: FieldValue.serverTimestamp(), expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
  });
  await db.collection('auditLogs').add({ action: 'sifirla_talep', detail: `Veri sıfırlama talebi: ${scopes.join(', ')}`, targetId: ref.id, staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
  return { id: ref.id };
});

exports.sifirlaIptal = onCall(async (req) => {
  const st = req.auth ? await staffOf(req.auth.uid) : null;
  if (!isResetter(st)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
  const id = String((req.data && req.data.id) || '');
  if (!id || id.includes('/')) throw bad('Geçersiz istek.');
  const ref = db.doc(`resetRequests/${id}`);
  await db.runTransaction(async (tx) => {
    const sn = await tx.get(ref);
    if (!sn.exists || sn.data().status !== 'bekliyor') throw new HttpsError('failed-precondition', 'Talep artık iptal edilemez.');
    tx.update(ref, { status: 'iptal', cancelledBy: st.uid, cancelledByName: st.name || st.email || '', finishedAt: FieldValue.serverTimestamp() });
  });
  await db.collection('auditLogs').add({ action: 'sifirla_iptal', detail: 'Veri sıfırlama talebi iptal edildi', targetId: id, staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
  return { ok: true };
});

exports.sifirlaOnay = onCall({ timeoutSeconds: 540, memory: '1GiB' }, async (req) => {
  const st = req.auth ? await staffOf(req.auth.uid) : null;
  if (!st || !['owner', 'manager', 'admin'].includes(st.role)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
  const d = req.data || {};
  const id = String(d.id || '');
  if (!id || id.includes('/')) throw bad('Geçersiz istek.');
  if (!sameWord(d.word)) throw bad('Onay için SIFIRLA yazın.');
  const ref = db.doc(`resetRequests/${id}`);
  let scopes = [];
  await db.runTransaction(async (tx) => {
    const sn = await tx.get(ref);
    if (!sn.exists || sn.data().status !== 'bekliyor') throw new HttpsError('failed-precondition', 'Bu talep artık onaylanamaz.');
    const r = sn.data();
    if (r.expiresAt.toMillis() < Date.now()) { tx.update(ref, { status: 'suresi_doldu', finishedAt: FieldValue.serverTimestamp() }); throw new HttpsError('failed-precondition', 'Talebin süresi dolmuş. Yeni talep oluşturulmalı.'); }
    if (r.requestedBy === st.uid) throw new HttpsError('permission-denied', 'Talebi oluşturan kişi kendi talebini onaylayamaz. İkinci bir kişinin onayı gerekir.');
    scopes = r.scopes;
    tx.update(ref, { status: 'calisiyor', approvedBy: st.uid, approvedByName: st.name || st.email || '', approvedAt: FieldValue.serverTimestamp() });
  });
  const done = {};
  try {
    for (const k of scopes) {
      for (const c of RESET_SCOPES[k].cols) { await db.recursiveDelete(db.collection(c)); done[c] = 'silindi'; }
      if (k === 'stok') {
        const items = await db.collection('stockItems').get();
        for (let i = 0; i < items.docs.length; i += 400) {
          const b = db.batch();
          items.docs.slice(i, i + 400).forEach((x) => b.update(x.ref, { qtyMilli: 0, depotQty: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() }));
          await b.commit();
        }
        done.stockItems = 'miktarlar 0';
      }
      if (k === 'musteri') {
        const cs = await db.collection('customers').get();
        for (let i = 0; i < cs.docs.length; i += 400) {
          const b = db.batch();
          cs.docs.slice(i, i + 400).forEach((x) => b.update(x.ref, { points: 0, totalSpentKurus: 0, lastTxId: FieldValue.delete() }));
          await b.commit();
        }
        done.customers = 'puanlar 0';
      }
    }
    await ref.update({ status: 'tamam', result: done, finishedAt: FieldValue.serverTimestamp() });
    await db.collection('auditLogs').add({ action: 'sifirla_tamam', detail: `Veriler sıfırlandı: ${scopes.join(', ')}`, targetId: id, staffId: st.uid, staffName: st.name || st.email || '', createdAt: FieldValue.serverTimestamp() });
  } catch (e) {
    await ref.update({ status: 'hata', result: done, error: String(e && e.message).slice(0, 300), finishedAt: FieldValue.serverTimestamp() });
    throw new HttpsError('internal', 'Sıfırlama sırasında hata oluştu; bazı bölümler silinmiş olabilir. Talep kaydına bakın.');
  }
  return { ok: true };
});

// ---- POS + KURYE + MENÜ (club-asama2) ----
const { onDocumentWritten } = require('firebase-functions/v2/firestore');
const { getAuth } = require('firebase-admin/auth');
Object.assign(exports, require('./pos')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
Object.assign(exports, require('./personel')({ db, auth: getAuth(), onCall, HttpsError, FieldValue, staffOf, bad }));
Object.assign(exports, require('./menu')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
Object.assign(exports, require('./tgobulut')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
// POS eşitleme işareti: menü/masa herhangi bir yerden (Club, POS, başka cihaz) değişince POS cihazları bunu ~5 sn içinde görür ve menüyü anında çeker.
const posMenuIsaret = async () => { await db.doc('settings/posMenuStamp').set({ at: FieldValue.serverTimestamp() }, { merge: true }); };
exports.menuIsaretUrun = onDocumentWritten('menuItems/{id}', posMenuIsaret);
exports.menuIsaretKategori = onDocumentWritten('menuCategories/{id}', posMenuIsaret);
exports.menuIsaretMasa = onDocumentWritten('tables/{id}', posMenuIsaret);
Object.assign(exports, require('./kurye')({ db, onCall, HttpsError, FieldValue, staffOf, bad, onDocumentWritten, getMessaging }));
Object.assign(exports, require('./gunsonu')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
Object.assign(exports, require('./muhasebe')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
Object.assign(exports, require('./oduller')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
