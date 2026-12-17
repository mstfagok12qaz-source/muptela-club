// Personel yönetimi (POS'tan). index.js: Object.assign(exports, require('./personel')({ db, auth: getAuth(), onCall, HttpsError, FieldValue, staffOf, bad }));
//  personelKaydet : yeni personel (kullanıcı adı + şifre) YA DA mevcut Club üyesine kullanıcı adı verme (linkEmail). Yalnızca müdür/yönetici.
//  kullaniciGiris : kullanıcı adı + şifre ile giriş (giriş yapmamış kişi çağırır). Gerçek e-posta dışarı verilmez; jetonlar döner.
const DOMAIN = 'personel.muptela.local';
const ROLES = ['admin', 'manager', 'cashier', 'waiter', 'kitchen', 'barista', 'cook', 'courier'];
const str = (v, n) => String(v == null ? '' : v).slice(0, n);
const usernameOk = (u) => /^[a-z0-9][a-z0-9._-]{2,23}$/.test(u);
const emailOf = (u) => `${u}@${DOMAIN}`;
function cleanStaff(d) {
  const username = str(d.username, 24).toLowerCase().trim();
  if (!usernameOk(username)) throw new Error('Kullanıcı adı 3-24 karakter; harf, rakam, nokta, tire, alt çizgi.');
  const role = ROLES.includes(d.role) ? d.role : 'waiter';
  const days = (Array.isArray(d.days) ? d.days : []).map(Number).filter((x) => x >= 0 && x <= 6);
  const time = (v) => (/^\d{2}:\d{2}$/.test(v) ? v : '');
  return { username, name: str(d.name, 60).trim(), role, perms: (Array.isArray(d.perms) ? d.perms : []).slice(0, 250).map((p) => str(p, 40)), days: [...new Set(days)], shiftStart: time(d.shiftStart), shiftEnd: time(d.shiftEnd), active: d.active !== false };
}
const MAX_TRY = 8; const WINDOW = 15 * 60 * 1000;
module.exports = (deps) => {
  const { db, auth, onCall, HttpsError, FieldValue, staffOf, bad } = deps;
  const adminOnly = async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
    const s = await staffOf(req.auth.uid);
    if (!s || !['owner', 'admin', 'manager'].includes(s.role)) throw new HttpsError('permission-denied', 'Yalnızca müdür/yönetici personel ekleyebilir.');
    return s;
  };
  const personelKaydet = onCall(async (req) => {
    const me = await adminOnly(req); const d = req.data || {};
    let c; try { c = cleanStaff(d); } catch (e) { throw bad(e.message); }
    if (!c.name) throw bad('Ad gerekli.');
    if (c.role === 'admin' && me.role !== 'admin') throw new HttpsError('permission-denied', 'Yönetici (admin) rolünü yalnızca yönetici verebilir.');
    if (d.uid) { const ex = await db.doc(`staff/${str(d.uid, 60).replace(/\//g, '')}`).get(); if (ex.exists && ex.data().role === 'admin' && me.role !== 'admin') throw new HttpsError('permission-denied', 'Yönetici hesabını yalnızca yönetici değiştirebilir.'); }
    const pass = str(d.password, 100);
    let uid = str(d.uid, 60).replace(/\//g, ''); let email = ''; let kind = 'username';
    const dup = await db.collection('staff').where('username', '==', c.username).limit(2).get();
    if (dup.docs.some((x) => x.id !== uid)) {
      // yeni kayıtta ya da başka uid'de aynı kullanıcı adı varsa; bağlama (linkEmail) ile aynı kişiye ait olabilir, aşağıda kontrol edilir
      if (!d.linkEmail) throw new HttpsError('already-exists', 'Bu kullanıcı adı kullanılıyor.');
    }
    if (!uid && d.linkEmail) {
      // Mevcut Club üyesi: kendi e-posta/Google girişi bozulmaz; ek olarak bu kullanıcı adıyla da girer.
      let u; try { u = await auth.getUserByEmail(str(d.linkEmail, 120).trim().toLowerCase()); } catch { throw new HttpsError('not-found', 'Bu e-postayla kayıtlı üye bulunamadı.'); }
      uid = u.uid; email = u.email; kind = 'linked';
      if (dup.docs.some((x) => x.id !== uid)) throw new HttpsError('already-exists', 'Bu kullanıcı adı kullanılıyor.');
      const patch = { disabled: !c.active }; if (pass) { if (pass.length < 6) throw bad('Şifre en az 6 karakter olmalı.'); patch.password = pass; }
      const ne = str(d.newEmail, 120).trim().toLowerCase();
      if (ne && ne !== String(email).toLowerCase()) {
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(ne)) throw bad('Geçerli bir e-posta yazın.');
        patch.email = ne; email = ne; if (kind === 'username') kind = 'linked';
      }
      try { await auth.updateUser(uid, patch); } catch (e) { if (e && /email-already/.test(e.code || '')) throw new HttpsError('already-exists', 'Bu e-posta başka bir hesapta kayıtlı.'); throw e; }
    } else if (!uid) {
      if (pass.length < 6) throw bad('Şifre en az 6 karakter olmalı.');
      email = emailOf(c.username);
      try { uid = (await auth.createUser({ email, password: pass, displayName: c.name, disabled: !c.active })).uid; }
      catch (e) { throw new HttpsError('already-exists', 'Bu kullanıcı adı kullanılıyor.'); }
    } else {
      const cur = await db.doc(`staff/${uid}`).get(); const old = cur.exists ? cur.data() : {};
      kind = old.kind || 'username'; email = old.email || '';
      const patch = { disabled: !c.active }; if (kind === 'username') patch.displayName = c.name;
      if (pass) { if (pass.length < 6) throw bad('Şifre en az 6 karakter olmalı.'); patch.password = pass; }
      if (!email) { // eski Club personeli: gerçek e-postasını auth'tan al
        const u = await auth.getUser(uid); email = u.email || '';
      }
      await auth.updateUser(uid, patch);
    }
    if (uid === me.uid && !c.active) throw bad('Kendi hesabınızı pasif yapamazsınız.');
    await db.doc(`staff/${uid}`).set({ ...c, email, kind, createdBy: me.uid, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    await db.collection('auditLogs').add({ action: 'personel_kaydet', detail: `${c.username} (${c.role})`, staffId: me.uid, staffName: me.name || '', createdAt: FieldValue.serverTimestamp() });
    return { uid };
  });

  const kullaniciGiris = onCall(async (req) => {
    const d = req.data || {}; const username = str(d.username, 24).toLowerCase().trim(); const pass = str(d.password, 100); const apiKey = str(d.apiKey, 80);
    if (!usernameOk(username) || !pass || !/^[A-Za-z0-9_-]{20,60}$/.test(apiKey)) throw new HttpsError('invalid-argument', 'Kullanıcı adı veya şifre hatalı.');
    const tRef = db.doc(`loginTries/${username}`); const t = await tRef.get(); const now = Date.now();
    const td = t.exists ? t.data() : { n: 0, at: now };
    if (td.n >= MAX_TRY && now - td.at < WINDOW) throw new HttpsError('resource-exhausted', 'Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.');
    const q = await db.collection('staff').where('username', '==', username).limit(1).get();
    const st = q.empty ? null : q.docs[0].data();
    let out = null;
    if (st && st.active === true && st.email) {
      const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${apiKey}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: st.email, password: pass, returnSecureToken: true }) });
      if (r.ok) { const j = await r.json(); out = { idToken: j.idToken, refreshToken: j.refreshToken, localId: j.localId, expiresIn: j.expiresIn, email: st.email }; }
    }
    if (!out) {
      console.warn('kullaniciGiris reddedildi:', username, !st ? 'staff kaydı yok' : st.active !== true ? 'pasif' : !st.email ? 'e-posta alanı yok' : 'şifre/anahtar hatası');
      const fresh = now - td.at >= WINDOW;
      await tRef.set({ n: fresh ? 1 : td.n + 1, at: fresh ? now : td.at });
      throw new HttpsError('permission-denied', 'Kullanıcı adı veya şifre hatalı.');
    }
    if (t.exists) await tRef.delete();
    return out;
  });
  // Kullanıcının kendi adını / şifresini değiştirmesi (POS > Hesap Ayarları). Yetki, rol ve kullanıcı adı buradan değişmez.
  const hesapGuncelle = onCall(async (req) => {
    if (!req.auth) throw new HttpsError('unauthenticated', 'Giriş gerekli.');
    const me = await staffOf(req.auth.uid);
    if (!me) throw new HttpsError('permission-denied', 'Personel kaydınız bulunamadı.');
    const d = req.data || {}; const name = str(d.name, 60).trim(); const pass = str(d.password, 100);
    if (!name && !pass) throw bad('Değiştirilecek bir şey yok.');
    if (pass && pass.length < 6) throw bad('Şifre en az 6 karakter olmalı.');
    const patch = {}; if (pass) patch.password = pass; if (name) patch.displayName = name;
    await auth.updateUser(req.auth.uid, patch);
    if (name) await db.doc(`staff/${req.auth.uid}`).set({ name, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    await db.collection('auditLogs').add({ action: 'hesap_guncelle', detail: `${name ? 'ad ' : ''}${pass ? 'şifre' : ''}`.trim(), staffId: req.auth.uid, staffName: name || me.name || '', createdAt: FieldValue.serverTimestamp() });
    return { ok: true };
  });
  // Personeli siler (müdür/yönetici). Kendini silemez; yönetici (admin) hesabını yalnızca admin silebilir.
  // Kullanıcı adıyla açılmış hesabın girişi de silinir; mevcut Club üyesine bağlanmış (linked) kişinin yalnızca personel kaydı kalkar.
  const personelSil = onCall(async (req) => {
    const me = await adminOnly(req); const uid = str((req.data || {}).uid, 60).replace(/\//g, '');
    if (!uid) throw bad('Kimin silineceği belli değil.');
    if (uid === me.uid) throw bad('Kendi hesabınızı silemezsiniz.');
    const ref = db.doc(`staff/${uid}`); const snap = await ref.get();
    if (!snap.exists) throw new HttpsError('not-found', 'Personel bulunamadı.');
    const t = snap.data();
    if ((t.role === 'admin' || t.role === 'owner') && me.role !== 'admin') throw new HttpsError('permission-denied', 'Üst düzey yönetici hesabını yalnızca yönetici silebilir.');
    const own = t.kind === 'username' || String(t.email || '').endsWith('@' + DOMAIN);
    await ref.delete();
    if (own) { try { await auth.deleteUser(uid); } catch (e) { if (!(e && e.code === 'auth/user-not-found')) throw e; } }
    await db.collection('auditLogs').add({ action: 'personel_sil', detail: `${t.username || t.email || uid} (${t.role})`, staffId: me.uid, staffName: me.name || '', createdAt: FieldValue.serverTimestamp() });
    return { ok: true, authDeleted: own };
  });
  return { personelKaydet, kullaniciGiris, hesapGuncelle, personelSil };
};
module.exports.cleanStaff = cleanStaff;
module.exports.emailOf = emailOf;
