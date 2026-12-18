// Trendyol Go – bulut tarafı sipariş çekme. Kasa kapalı olsa bile siparişleri alır, otomatik kabul eder ve personele bildirim gönderir.
// Siparişler `tgoOrders/{paketId}` belgesine yazılır; kasa (POS) açıkken bunları alıp yalnızca yazıcıya gönderir.
//  tgoBulut { op:'test' }   : bulutun Trendyol'a erişip erişemediğini dener (IP kısıtı varsa burada anlaşılır)
//  tgoBulut { op:'ac' }     : testi geçerse bulut çekmeyi açar (kasadaki yerel çekme kapanır)
//  tgoBulut { op:'kapat' }  : bulut çekmeyi kapatır (kasadaki yerel çekme devreye girer)
//  tgoBulut { op:'durum' }  : { aktif, son, hata }
const { onSchedule } = require('firebase-functions/v2/scheduler');

const HOSTS = { prod: 'api.tgoapis.com', stage: 'stageapi.tgoapis.com' };
const DEF_ROUTES = { siparis_onay: ['barista', 'cook', 'kitchen'], paket_yeni: ['cashier', 'courier'], paket_iptal: ['owner', 'admin', 'manager', 'cashier', 'courier', 'barista', 'cook', 'kitchen'] };

module.exports = ({ db, onCall, HttpsError, FieldValue, staffOf, bad }) => {
  const need = async (req, roles) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş yapmanız gerekiyor.');
    const st = await staffOf(req.auth.uid);
    if (!st || !roles.includes(st.role)) throw new HttpsError('permission-denied', 'Bu işlem için yetkiniz yok.');
    return st;
  };
  const cfgRef = db.doc('secrets/trendyolGo');
  const ready = (c) => c && c.supplierId && c.apiKey && c.apiSecret && c.executor;

  async function call(c, method, pathname, query, body) {
    const host = HOSTS[c.env === 'stage' ? 'stage' : 'prod'];
    const qs = query ? '?' + Object.entries(query).filter(([, v]) => v !== '' && v != null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&') : '';
    try {
      const res = await fetch(`https://${host}/integrator/order/meal/suppliers/${encodeURIComponent(c.supplierId)}${pathname}${qs}`, {
        method, signal: AbortSignal.timeout(12000), body: body ? JSON.stringify(body) : undefined,
        headers: { Authorization: 'Basic ' + Buffer.from(c.apiKey + ':' + c.apiSecret).toString('base64'), 'User-Agent': c.supplierId + ' - SelfIntegration', 'x-agentname': 'SelfIntegration', 'x-executor-user': c.executor, Accept: 'application/json', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      });
      let j = null; let text = ''; try { text = await res.text(); j = text ? JSON.parse(text) : null; } catch { /* json değil */ }
      return { ok: res.ok, status: res.status, json: j, text: j ? '' : text.slice(0, 200) };
    } catch (e) { return { ok: false, status: 0, error: String((e && e.message) || e) }; }
  }
  const errText = (r) => r.error || (r.status === 401 ? '401: Satıcı ID / API Key / API Secret hatalı' : r.status === 403 ? '403: Trendyol bu sunucuya izin vermiyor (IP kısıtı olabilir) ya da paket bu satıcıya ait değil' : r.status === 429 ? '429: çok sık istek' : 'HTTP ' + r.status + ' ' + ((r.json && (r.json.message || r.json.exception)) || r.text || ''));

  async function routes() {
    try { const d = await db.doc('notifConfig/main').get(); const r = (d.exists && d.data().routes) || {}; return { ...DEF_ROUTES, ...Object.fromEntries(Object.entries(r).filter(([, v]) => Array.isArray(v))) }; } catch { return DEF_ROUTES; }
  }
  async function bildir(kind, title, body) {
    const r = (await routes())[kind] || []; if (!r.length) return;
    await db.collection('staffNotifs').add({ kind, title: String(title).slice(0, 80), body: String(body).slice(0, 240), roles: r, staffId: '', staffName: 'Trendyol', createdAt: FieldValue.serverTimestamp(), kaynak: 'bulut' });
  }
  const tl = (n) => (Number(n) || 0).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });

  // Tek tur: yeni siparişleri kabul et + kaydet + bildir; iptalleri kaydet + bildir.
  async function poll(c) {
    const r = await call(c, 'GET', '/packages', { storeId: c.storeId, packageStatuses: 'Created,Cancelled', packageModificationStartDate: Date.now() - 24 * 3600 * 1000, page: 0, size: 50 });
    if (!r.ok || !r.json || !Array.isArray(r.json.content)) return { ok: false, error: r.ok ? 'Beklenmeyen yanıt' : errText(r) };
    let yeni = 0; let iptal = 0;
    for (const p of r.json.content) {
      if (!p || !p.id) continue; const ref = db.doc('tgoOrders/' + String(p.id).replace(/[\/\s]/g, '_'));
      const ex = await ref.get();
      const kod = p.orderCode || p.orderNumber || String(p.id).slice(0, 6); const a = p.address || {}; const cu = p.customer || {};
      const ad = [cu.firstName || a.firstName, cu.lastName || a.lastName].filter(Boolean).join(' ').trim() || 'Trendyol müşterisi';
      if (p.packageStatus === 'Cancelled') {
        if (ex.exists && !ex.data().cancelled) { await ref.update({ cancelled: true, cancelHandled: false, cancelAt: FieldValue.serverTimestamp() }); await bildir('paket_iptal', 'Trendyol siparişi iptal edildi', `${kod} · ${ad} · ${tl(p.totalPrice)}`); iptal++; }
        continue;
      }
      if (p.packageStatus !== 'Created' || ex.exists) continue;
      let accepted = false; let acceptError = '';
      if (c.autoAccept !== false) {
        for (let k = 0; k < 3 && !accepted; k++) { // geçici hata olursa 3 kez dene (1,5 sn arayla)
          const x = await call(c, 'PUT', '/packages/picked', null, { packageId: p.id, preparationTime: Math.max(1, +c.prepMin || 20) });
          accepted = x.ok; if (!x.ok) { acceptError = errText(x); if (x.status >= 400 && x.status < 500 && x.status !== 429) break; await new Promise((res) => setTimeout(res, 1500)); }
        }
      }
      try { await ref.create({ pkg: p, accepted, acceptError, handled: false, cancelled: false, cancelHandled: true, createdAt: FieldValue.serverTimestamp() }); } catch { continue; }
      await bildir('paket_yeni', 'Yeni Trendyol siparişi', `${kod} · ${ad} · ${tl(p.totalPrice)}${accepted ? '' : ' · KABUL EDİLEMEDİ'}`);
      if (accepted) await bildir('siparis_onay', `Yeni sipariş: Trendyol ${kod}`, (p.lines || []).map((l) => `${(l.items || []).filter((i) => !i.isCancelled).length}x ${l.name}`).join(', '));
      yeni++;
    }
    return { ok: true, yeni, iptal };
  }

  const tgoTara = onSchedule({ schedule: 'every 1 minutes', timeoutSeconds: 70, memory: '256MiB', maxInstances: 1 }, async () => {
    const s = await cfgRef.get(); if (!s.exists) return; const c = s.data();
    if (!c.bulutAktif || !c.enabled || !ready(c)) return;
    let son = null;
    for (let i = 0; i < 3; i++) {
      son = await poll(c).catch((e) => ({ ok: false, error: String((e && e.message) || e) }));
      if (i < 2) await new Promise((res) => setTimeout(res, 20000));
    }
    await cfgRef.set({ bulutSon: { ok: !!son.ok, error: son.ok ? '' : String(son.error || '').slice(0, 200), at: FieldValue.serverTimestamp() } }, { merge: true });
    // Eski kayıtları temizle (işlenmiş ve 7 günden eski)
    try { const eski = await db.collection('tgoOrders').where('createdAt', '<', new Date(Date.now() - 7 * 864e5)).limit(100).get(); if (!eski.empty) { const b = db.batch(); eski.docs.forEach((d) => b.delete(d.ref)); await b.commit(); } } catch { /* yok say */ }
  });

  const tgoBulut = onCall(async (req) => {
    const st = await need(req, ['owner', 'admin', 'manager']);
    const op = String((req.data && req.data.op) || '');
    const s = await cfgRef.get(); const c = s.exists ? s.data() : {};
    if (op === 'durum') return { aktif: !!c.bulutAktif, son: c.bulutSon ? { ok: !!c.bulutSon.ok, error: c.bulutSon.error || '', at: c.bulutSon.at && c.bulutSon.at.toMillis ? c.bulutSon.at.toMillis() : 0 } : null, hazir: !!ready(c) };
    if (op === 'kapat') { await cfgRef.set({ bulutAktif: false }, { merge: true }); return { aktif: false }; }
    if (op !== 'test' && op !== 'ac') throw bad('Geçersiz istek.');
    if (!ready(c)) throw bad('Önce kasadan Trendyol bilgilerini (Satıcı ID, API Key, API Secret, e-posta) girip Kaydet\'e basın.');
    const r = await call(c, 'GET', '/packages', { storeId: c.storeId, page: 0, size: 1 });
    if (!r.ok) return { ok: false, error: errText(r) };
    if (op === 'ac') { await cfgRef.set({ bulutAktif: true, enabled: true, bulutAcan: st.uid }, { merge: true }); }
    return { ok: true, aktif: op === 'ac' };
  });

  return { tgoTara, tgoBulut };
};
