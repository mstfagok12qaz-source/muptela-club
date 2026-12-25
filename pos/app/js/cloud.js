// Müptela Club bulut senkronu (Aşama 2): hesaplar Club'ın Firestore'una sunucu fonksiyonuyla yazılır,
// diğer cihazlardaki değişiklikler çekilir. Kasa PC'si ve telefon aynı hesapları görür.
// Yalnızca fetch kullanır; hem kurulu programda hem telefon tarayıcısında çalışır.
import { h } from './util.js';
import { S, getData, mutate, subscribe, logAct } from './store.js';
import { setCloudStaff } from './auth.js';
import { PRESETS, normalizePerms } from './perms.js';
import { toast } from './ui.js';
import { GRADIENTS } from './seed.js';
import { codeOf } from './util.js';
import { setDeliv, setLoc } from './delivery.js';
import { ticketTotal } from './store.js';
import { clubOrdersRound } from './clubsip.js';

const ORDER_ROLES = ['admin', 'owner', 'manager', 'cashier', 'waiter', 'kitchen', 'barista', 'cook'];
export const ROLE_LABEL = { owner: 'İşletme Sahibi', admin: 'Üst Düzey Yönetici', manager: 'Yönetici (Müdür)', cashier: 'Kasiyer', waiter: 'Garson', courier: 'Kurye', kitchen: 'Mutfak', barista: 'Barista', cook: 'Mutfakçı' };
export const ROLE_PERMS = { admin: PRESETS.ust.perms, owner: PRESETS.ust.perms, kitchen: PRESETS.mutfak.perms, barista: PRESETS.mutfak.perms, cook: PRESETS.mutfak.perms, manager: PRESETS.yonetici.perms, cashier: PRESETS.kasiyer.perms, waiter: PRESETS.garson.perms };

const C = () => S().cloud;
let tok = { id: '', exp: 0 }; let me = null; let busy = false; let timer = null; let lastSync = '';
export const cloudOn = () => !!me;
export const cloudFn = (n, d) => callFn(n, d);
export const cloudGet = (path) => fsGet(path);
export const cloudState = { on: false, ok: false, error: '', lastAt: 0 };

function ep() {
  const c = C(); const tb = (c.testBase || '').replace(/\/+$/, '');
  const p = encodeURIComponent(c.projectId);
  if (tb) return { id: `${tb}/identity`, sec: `${tb}/secure`, fs: `${tb}/firestore/v1/projects/${p}/databases/(default)/documents`, fn: (n) => `${tb}/fn/${n}` };
  return { id: 'https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword', sec: 'https://securetoken.googleapis.com/v1/token', fs: `https://firestore.googleapis.com/v1/projects/${p}/databases/(default)/documents`, fn: (n) => `https://${c.region || 'us-central1'}-${c.projectId}.cloudfunctions.net/${n}` };
}
const post = async (url, body, headers = {}) => {
  let r;
  try { r = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }); }
  catch (e) { let hst = ''; try { hst = new URL(url).host; } catch { /* yok say */ } throw new Error(`${e.message} (${hst} · ${location.origin})`); }
  let j = null; try { j = await r.json(); } catch { /* boş */ }
  return { ok: r.ok, status: r.status, j };
};

const fsVal = (v) => {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue; if ('integerValue' in v) return Number(v.integerValue); if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue; if ('nullValue' in v) return null; if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fsVal(x)]));
  return null;
};
const fsDoc = (d) => ({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fsVal(v)])) });

async function idToken() {
  if (tok.id && Date.now() < tok.exp - 60000) return tok.id;
  const c = C(); if (!c.refreshToken) throw new Error('Oturum yok.');
  const r = await fetch(`${ep().sec}?key=${encodeURIComponent(c.apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(c.refreshToken)}` });
  const j = await r.json();
  if (!r.ok || !j.id_token) { const e = new Error('Oturum süresi doldu; yeniden giriş yapın.'); e.auth = true; throw e; }
  tok = { id: j.id_token, exp: Date.now() + Number(j.expires_in || 3600) * 1000 };
  if (j.refresh_token && j.refresh_token !== c.refreshToken) mutate((d) => { d.settings.cloud.refreshToken = j.refresh_token; }, { silent: true });
  return tok.id;
}
async function fsGet(path) {
  const r = await fetch(`${ep().fs}/${path}`, { headers: { Authorization: 'Bearer ' + (await idToken()) } });
  if (r.status === 404) return null;
  if (!r.ok) { let m = ''; try { const j = await r.json(); m = (j.error && (j.error.message || j.error.status)) || ''; } catch { /* yok say */ } throw new Error(`Okunamadı (${r.status}) ${path.split('/')[0]} · ${C().projectId}${m ? ' · ' + String(m).slice(0, 140) : ''}`); }
  return fsDoc(await r.json());
}
async function fsList(col) {
  const out = []; let pt = '';
  for (let i = 0; i < 20; i++) {
    const r = await fetch(`${ep().fs}/${col}?pageSize=300${pt ? '&pageToken=' + encodeURIComponent(pt) : ''}`, { headers: { Authorization: 'Bearer ' + (await idToken()) } });
    if (!r.ok) throw new Error(`${col} okunamadı (${r.status}).`);
    const j = await r.json(); (j.documents || []).forEach((d) => out.push(fsDoc(d)));
    if (!j.nextPageToken) break; pt = j.nextPageToken;
  }
  return out;
}
async function callFn(name, data) {
  const r = await post(ep().fn(name), { data }, { Authorization: 'Bearer ' + (await idToken()) });
  if (!r.ok) { const e = new Error((r.j && r.j.error && r.j.error.message) || `Hata ${r.status}`); e.code = r.j && r.j.error && r.j.error.status; throw e; }
  return r.j.result;
}


// Windows kasada Trendyol bilgileri yoksa (yeniden kurulum) buluttan geri yükler.
async function tgoBulutaGeriYukle() {
  try {
    const { tgoGet, tgoSet } = await import('./native.js'); const cur = await tgoGet(); if (!cur || cur.hasKey) return;
    const c = await callFn('tgoAyarGetir', {}); if (!c || !c.exists) return;
    await tgoSet({ supplierId: c.supplierId, storeId: c.storeId, executor: c.executor, env: c.env, apiKey: c.apiKey, apiSecret: c.apiSecret, autoAccept: c.autoAccept, prepMin: c.prepMin, enabled: !!c.enabled });
    toast('Trendyol bağlantı bilgileri buluttan geri yüklendi.');
  } catch (e) { /* yerel çalışmaya devam */ }
}

async function loadStaff(uid) {
  const s = await fsGet(`staff/${uid}`);
  if (!s || s.active !== true) throw new Error('Bu hesap personel olarak tanımlı değil veya pasif.');
  if (s.role === 'courier' && typeof location !== 'undefined' && /^https?:$/.test(location.protocol) && location.hostname !== 'localhost') { location.replace('/'); throw new Error('Kurye ekranına yönlendiriliyor…'); }
  if (s.role === 'courier') { // Windows kasa/PC: kurye yalnızca kendine atanan paket siparişlerini görür
    const cid = 'c_' + uid;
    mutate((d) => { if (!d.staff.some((x) => x.id === cid)) d.staff.push({ id: cid, name: s.name || s.username || 'Kurye', username: s.username || '', role: 'kurye', pinHash: '', passHash: '', active: true, perms: [...PRESETS.kurye.perms], days: [1, 2, 3, 4, 5, 6, 0], shiftStart: '', shiftEnd: '', shared: false, cloudUid: uid }); }, { silent: true });
    me = { id: cid, uid, name: s.name || s.email || 'Kurye', role: 'kurye', perms: [...PRESETS.kurye.perms], active: true, cloud: true };
    setCloudStaff(me);
    return me;
  }
  if (!ORDER_ROLES.includes(s.role)) throw new Error('Kurye hesabı POS\'a değil, Müptela Club uygulamasına (kurye ekranı) giriş yapar.');
  me = { id: 'cloud:' + uid, uid, name: s.name || s.email || 'Personel', role: s.role, perms: Array.isArray(s.perms) && s.perms.length ? normalizePerms(s.perms) : ROLE_PERMS[s.role], active: true, cloud: true };
  if (s.role === 'admin' && !me.perms.includes('ust_yonetici')) me.perms = [...me.perms, 'ust_yonetici']; // Club yöneticisi (admin) POS'ta her zaman Üst Düzey Yönetici
  setCloudStaff(me);
  return me;
}
export async function cloudLogin(email, password, remember = true) {
  email = String(email || '').trim();
  const c = C(); if (!c.apiKey || !c.projectId) return { ok: false, error: 'Firebase bilgileri eksik (Ayarlar › Club Bağlantısı).' };
  let r;
  if (email && !email.includes('@')) { // kullanıcı adı: sunucu fonksiyonu gerçek hesabı bulur (üyenin e-postası da olabilir)
    const f = await post(ep().fn('kullaniciGiris'), { data: { username: email.toLowerCase(), password, apiKey: c.apiKey } });
    if (!f.ok || !f.j || !f.j.result || !f.j.result.idToken) return { ok: false, error: (f.j && f.j.error && f.j.error.message) || 'Giriş yapılamadı: kullanıcı adı veya şifre hatalı.' };
    r = { ok: true, j: f.j.result };
  } else {
    r = await post(`${ep().id}?key=${encodeURIComponent(c.apiKey)}`, { email, password, returnSecureToken: true });
  }
  if (!r.ok || !r.j || !r.j.idToken) return { ok: false, error: 'Giriş yapılamadı: e-posta veya şifre hatalı.' };
  tok = { id: r.j.idToken, exp: Date.now() + Number(r.j.expiresIn || 3600) * 1000 };
  mutate((d) => { d.settings.cloud.refreshToken = r.j.refreshToken; d.settings.cloud.email = email; d.settings.cloud.remember = remember !== false; }, { silent: true });
  try { if (remember === false) sessionStorage.setItem('posSess', '1'); else sessionStorage.removeItem('posSess'); } catch (e) { /* yok say */ }
  try { await loadStaff(r.j.localId); } catch (e) { cloudLogout(); return { ok: false, error: e.message }; }
  try { startSync(); tgoBulutaGeriYukle(); logAct('Club hesabıyla giriş', me.name); } catch (e) { toast('Eşitleme başlatılamadı: ' + e.message, 'err'); }
  return { ok: true, staff: me };
}
export async function cloudResume() {
  try { if (C().remember === false && !sessionStorage.getItem('posSess') && C().refreshToken) mutate((d) => { d.settings.cloud.refreshToken = ''; }, { silent: true }); } catch (e) { /* yok say */ } // "Beni hatırla" kapalıysa yeni oturumda yeniden giriş istenir
  if (!C().refreshToken) return false;
  try { const t = await idToken(); const uid = JSON.parse(atob(t.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).user_id; await loadStaff(uid); startSync(); return true; } catch { return false; }
}
// Club oturumunu da kapatır (yoksa POS yeniden otomatik giriş yapar / Club ekranı geri POS'a atar).
export const clubSignOut = () => new Promise((resolve) => {
  try {
    const key = `firebase:authUser:${C().apiKey}:[DEFAULT]`; const rq = indexedDB.open('firebaseLocalStorageDb');
    rq.onerror = () => resolve(); rq.onsuccess = () => { try { const db = rq.result; if (!db.objectStoreNames.contains('firebaseLocalStorage')) { db.close(); return resolve(); } const tx = db.transaction('firebaseLocalStorage', 'readwrite'); tx.objectStore('firebaseLocalStorage').delete(key); tx.oncomplete = () => { db.close(); resolve(); }; tx.onerror = () => { db.close(); resolve(); }; } catch { resolve(); } };
    setTimeout(resolve, 1500);
  } catch { resolve(); }
});
// Kullanıcının kendi adı / şifresi (Hesap Ayarları)
export async function cloudUpdateAccount({ name, password }) {
  await callFn('hesapGuncelle', { name: name || '', password: password || '' });
  if (name && me) { me = { ...me, name }; setCloudStaff(me); }
}
// E-posta değiştir: mevcut şifreyle doğrula, yeni adrese onay bağlantısı gönder (onaylanınca değişir)
export async function cloudChangeEmail(newEmail, curPassword) {
  if (!me || !me.email || /@personel\.muptela\.local$/i.test(me.email)) throw new Error('Bu hesap kullanıcı adıyla giriş yapıyor; e-postayı yöneticiniz değiştirir.');
  const key = encodeURIComponent(C().apiKey);
  const r1 = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: me.email, password: curPassword, returnSecureToken: true }) });
  const j1 = await r1.json().catch(() => ({})); if (!r1.ok) throw new Error('Mevcut şifre yanlış.');
  const r2 = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${key}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestType: 'VERIFY_AND_CHANGE_EMAIL', idToken: j1.idToken, newEmail }) });
  if (!r2.ok) { const j = await r2.json().catch(() => ({})); throw new Error((j.error && j.error.message) || 'Gönderilemedi.'); }
}
// Şifremi unuttum: gerçek e-postalı hesaplara sıfırlama bağlantısı gönderir (kullanıcı adlı personel için yöneticiye yönlendirir)
export async function cloudForgot(idOrMail) {
  const v = String(idOrMail || '').trim();
  if (!C().apiKey) return { ok: false, error: 'Club bağlantısı yapılmamış.' };
  if (!v.includes('@') || /@personel\.muptela\.local$/i.test(v)) return { ok: true, info: 'Kullanıcı adıyla giriş yapan personelin e-postası olmadığı için şifreyi yöneticiniz belirler: POS › Personel Yönetimi › personeli seçip yeni şifre yazın.' };
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(C().apiKey)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ requestType: 'PASSWORD_RESET', email: v }) });
    if (!r.ok) { const j = await r.json().catch(() => ({})); const m = (j.error && j.error.message) || ''; if (/EMAIL_NOT_FOUND/.test(m)) return { ok: true, info: 'Bu e-posta kayıtlıysa sıfırlama bağlantısı gönderildi. Spam klasörüne de bakın.' }; return { ok: false, error: 'Gönderilemedi: ' + (m || r.status) }; }
    return { ok: true, info: 'Sıfırlama bağlantısı e-postanıza gönderildi. Spam klasörüne de bakın.' };
  } catch { return { ok: false, error: 'İnternet bağlantısı yok.' }; }
}

export function cloudLogout() {
  stopSync(); tok = { id: '', exp: 0 }; me = null; setCloudStaff(null);
  mutate((d) => { d.settings.cloud.refreshToken = ''; }, { silent: true });
}

// Buluttan gelen yerel kalıntıları siler (hesaplar, menü, masalar); her şey yeniden çekilir.
function wipeCloudLocal(pid, keepDirty) {
  lastSync = '1970-01-01T00:00:00.000Z'; lastMenuPull = 0;
  mutate((d) => {
    const meta = d.cloudMeta || {}; d.tickets = d.tickets.filter((t) => !meta[t.id] || (keepDirty && meta[t.id].hash && strip(t) !== meta[t.id].hash));
    d.cloudMeta = {}; d.cloudMenu = {}; d.cloudMenuKinds = { c: [] }; d.cloudCour = {}; d.cloudLastSync = lastSync; d.cloudMenuStamp = '';
    d.categories = []; d.items = []; d.tables = []; d.settings.areas = [];
    if (pid) d.settings.cloud.projectId = pid; d.settings.cloud.refreshToken = '';
  }, { silent: true });
}
export function resetCloudCache() { cloudLogout(); wipeCloudLocal(); mutate(() => {}); }
// Başka Firebase projesine geçiş (ör. test → canlı): önceki projenin hesap/menü kalıntıları silinir, böylece yanlış projeye karışmaz.
export const LIVE_CLOUD = { projectId: 'muptela-clup', apiKey: 'AIzaSyC2uBlv76PA6AX4NvaYSElfD1p7OpfU7lw' };
export function switchCloudProject(pid, force = false) {
  pid = String(pid || '').trim(); if (!force && pid !== LIVE_CLOUD.projectId) { toast('Bağlantı canlı Club projesine kilitli (muptela-clup).', 'err'); return false; } const cur = getData().settings.cloud.projectId;
  if (!pid || pid === cur) return false;
  cloudLogout();
  wipeCloudLocal(pid);
  mutate(() => {});
  return true;
}

// ---------- Menü / masa eşitleme (Club tek kaynak; POS'a özel alanlar korunur) ----------
export async function syncMenu() {
  const [cats, items, tabs] = await Promise.all([fsList('menuCategories'), fsList('menuItems'), fsList('tables')]);
  mutate((d) => {
    if (!d.items.some((i) => i.clubOnly)) { d.categories = []; d.items = []; d.tables = []; d.settings.areas = []; d.tickets.forEach((t) => { if (t.status === 'open' && t.tableId) t.tableId = null; }); } // ilk eşitleme: örnek (demo) menü/masalar Club'unkilerle değişir
    const ids = new Set(cats.map((k) => k.id));
    cats.forEach((k, i) => {
      const cur = d.categories.find((x) => x.id === k.id); const g = GRADIENTS[i % GRADIENTS.length];
      const base = { name: String(k.name || k.title || 'Kategori'), order: Number(k.order ?? i + 1), active: k.active !== false };
      const kimg = typeof k.imageUrl === 'string' && /^(https:|data:image\/)/.test(k.imageUrl) ? k.imageUrl : '';
      if (cur) { if (!pend(cur, catPayload)) { Object.assign(cur, base); if (kimg) cur.image = kimg; } } else d.categories.push({ id: k.id, code: codeOf(base.name), c1: g[0], c2: g[1], image: kimg, printerId: '', ...base });
    });
    d.categories.forEach((x) => { if (x.fromClub !== false && !ids.has(x.id) && x.clubOnly) x.active = false; });
    cats.forEach((k) => { const x = d.categories.find((q) => q.id === k.id); if (x) x.clubOnly = true; });
    const iids = new Set(items.map((k) => k.id));
    items.forEach((k) => {
      const cur = d.items.find((x) => x.id === k.id); const img = typeof k.imageUrl === 'string' ? k.imageUrl : (typeof k.image === 'string' && /^https:/.test(k.image) ? k.image : '');
      const base = { name: String(k.name || 'Ürün'), categoryId: k.categoryId || '', priceKurus: Number.isFinite(k.priceKurus) ? k.priceKurus : 0, active: k.active !== false, available: k.available !== false, clubOnly: true };
      if (cur) { if (!pend(cur, itemPayload)) { Object.assign(cur, base); if (img && (!cur.image || /^https:/.test(cur.image))) cur.image = img; } } else d.items.push({ id: k.id, image: img, vat: 10, costKurus: 0, options: [], order: Number(k.order ?? 999), ...base });
    });
    d.items.forEach((x) => { if (x.clubOnly && !iids.has(x.id)) x.active = false; });
    tabs.forEach((k, i) => {
      const cur = d.tables.find((x) => x.id === k.id); const base = { name: String(k.name || 'Masa'), area: String(k.area || 'Salon'), order: Number(k.order ?? i + 1), active: k.active !== false };
      if (cur) Object.assign(cur, base); else d.tables.push({ id: k.id, ...base });
    });
    const areas = new Set(d.settings.areas); tabs.forEach((k) => { if (k.area) areas.add(String(k.area)); }); d.settings.areas = [...areas];
  }, { silent: true });
  mutate(() => {});
  return { cats: cats.length, items: items.length, tables: tabs.length };
}



// ---------- Personel (Club tek kaynak; POS Personel ekranı buraya yazar) ----------
const ROLE_FROM_CLUB = { admin: 'ust', owner: 'ust', barista: 'mutfak', cook: 'mutfak', manager: 'yonetici', cashier: 'kasiyer', waiter: 'garson', kitchen: 'mutfak', courier: 'kurye' };
const ROLE_TO_CLUB = (x) => (x.role === 'ust' ? 'admin' : x.role === 'yonetici' ? 'manager' : x.role === 'kasiyer' ? 'cashier' : x.role === 'garson' ? 'waiter' : x.role === 'mutfak' ? 'kitchen' : x.role === 'kurye' ? 'courier' : ((x.perms || []).includes('calisan_duzenle') ? 'manager' : 'cashier'));
export async function cloudStaffList() {
  const l = await fsList('staff');
  return l.filter((s) => s.role !== 'owner').map((s) => {
    const preset = ROLE_FROM_CLUB[s.role] || 'ozel'; const pp = (PRESETS[preset] || {}).perms || [];
    const perms = Array.isArray(s.perms) && s.perms.length ? normalizePerms(s.perms) : [...pp];
    const eq = (a, b) => a.length === b.length && a.every((k) => b.includes(k));
    const same = eq(perms, pp);
    const hit = same ? preset : (['ust', 'yonetici', 'garson', 'kasiyer', 'mutfak', 'kurye'].find((k) => eq(perms, PRESETS[k].perms)) || 'ozel');
    return { id: s.id, cloud: true, name: s.name || s.email || '', username: s.username || '', email: s.email || '', role: hit, perms, active: s.active !== false, days: Array.isArray(s.days) && s.days.length ? s.days : [1, 2, 3, 4, 5, 6, 0], shiftStart: s.shiftStart || '', shiftEnd: s.shiftEnd || '', kind: s.kind || '', clubRole: s.role };
  });
}
// Kayıttan sonra: bu kullanıcı adı + şifre gerçekten giriş yapabiliyor mu? (oturumu değiştirmez)
export async function cloudCheckLogin(username, password) {
  const c = C(); const u = String(username || '').trim().toLowerCase();
  try {
    const f = await post(ep().fn('kullaniciGiris'), { data: { username: u, password, apiKey: c.apiKey } });
    if (f.ok && f.j && f.j.result && f.j.result.idToken) return { ok: true };
    const st = f.j && f.j.error && f.j.error.status; const msg = (f.j && f.j.error && f.j.error.message) || '';
    if (st === 'NOT_FOUND' || /not.?found/i.test(msg)) return { ok: false, error: 'Sunucuda "kullaniciGiris" fonksiyonu yok: npm run test-yayinla çalıştırılmalı.' };
    return { ok: false, error: msg || 'Giriş doğrulanamadı.' };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
}
export async function cloudDeleteStaff(uid) { const r = await callFn('personelSil', { uid }); mirrorCouriers().catch(() => {}); return r; }
export async function cloudSaveStaff(x, password, linkEmail, newEmail) {
  const r = await callFn('personelKaydet', { uid: x.cloud ? x.id : '', username: x.username, name: x.name, role: ROLE_TO_CLUB(x), perms: x.perms, days: x.days, shiftStart: x.shiftStart, shiftEnd: x.shiftEnd, active: x.active !== false, password: password || '', linkEmail: linkEmail || '', newEmail: newEmail || '' });
  mirrorCouriers().catch(() => {}); return r; // yeni/değişen kurye hemen POS'ta kurye listesine girsin
}
// Club'ta "Kurye" rollü personel POS'ta otomatik kurye olur (elle eşleştirme gerekmez).
async function mirrorCouriers() {
  const cs = await loadClubCouriers();
  mutate((d) => {
    cs.forEach((k) => {
      let q = d.staff.find((x) => x.cloudUid === k.uid);
      if (!q) { q = { id: 'c_' + k.uid, name: k.name, username: k.username, role: 'kurye', pinHash: '', passHash: '', active: true, perms: [...PRESETS.kurye.perms], days: [1, 2, 3, 4, 5, 6, 0], shiftStart: '', shiftEnd: '', shared: false, cloudUid: k.uid }; d.staff.push(q); }
      else { q.name = k.name; q.active = true; }
    });
    d.staff.forEach((q) => { if (q.cloudUid && !cs.some((k) => k.uid === q.cloudUid)) q.active = false; });
  }, { silent: true });
}

// ---------- Menü yazma (POS düzenlemesi Club'a gider) ----------
const catPayload = (c) => ({ name: c.name, order: c.order, active: c.active !== false, imageUrl: c.image || '' });
const itemPayload = (i) => ({ name: i.name, categoryId: i.categoryId, priceKurus: i.priceKurus, costKurus: i.costKurus || 0, vat: i.vat ?? 10, order: i.order ?? 999, active: i.active !== false, available: i.available !== false, imageUrl: i.image || '', options: i.options || [] });
const mh = (o) => JSON.stringify(o);
const pend = (obj, fn) => { const m = getData().cloudMenu; return !!(m && m[obj.id] !== undefined && m[obj.id] !== mh(fn(obj))); }; // gönderilmemiş yerel düzenleme var
function seedMenuMeta() { mutate((d) => { d.cloudMenu = {}; d.cloudMenuKinds = { c: d.categories.map((c) => c.id) }; d.categories.forEach((c) => { d.cloudMenu[c.id] = mh(catPayload(c)); }); d.items.forEach((i) => { d.cloudMenu[i.id] = mh(itemPayload(i)); }); }, { silent: true }); }
async function pushMenu() {
  const d = getData(); if (!d.cloudMenu) return; // ilk çekme bitmeden gönderme
  const jobs = [];
  d.categories.forEach((c) => { const p = catPayload(c); if (d.cloudMenu[c.id] !== mh(p)) jobs.push(['category', c.id, p]); });
  d.items.forEach((i) => { if (!i.categoryId) return; const p = itemPayload(i); if (d.cloudMenu[i.id] !== mh(p)) jobs.push(['item', i.id, p]); });
  let failed = 0;
  for (const [kind, id, p] of jobs) {
    try { await callFn('menuYaz', { kind, id, data: p }); mutate((x) => { (x.cloudMenu ||= {})[id] = mh(p); if (kind === 'category') { const k = (x.cloudMenuKinds ||= { c: [] }); if (!k.c.includes(id)) k.c.push(id); } }, { silent: true }); }
    catch (e) { if (e.auth) throw e; if (/yönetici|yetki/i.test(e.message)) { mutate((x) => { x.cloudMenu[id] = mh(p); }, { silent: true }); } }
  }
  // POS'ta silinenler (daha önce Club ile eşitlenmiş ama artık yerelde olmayanlar) Club'tan da silinir
  const have = new Set([...d.categories.map((c) => c.id), ...d.items.map((i) => i.id)]);
  const catIds = new Set((d.cloudMenuKinds && d.cloudMenuKinds.c) || []);
  for (const id of Object.keys(d.cloudMenu)) {
    if (have.has(id)) continue;
    const kind = catIds.has(id) ? 'category' : 'item';
    try { await callFn('menuYaz', { kind, id, remove: true }); mutate((x) => { delete x.cloudMenu[id]; }, { silent: true }); }
    catch (e) { if (e.auth) throw e; if (/yönetici|yetki/i.test(e.message)) { mutate((x) => { delete x.cloudMenu[id]; }, { silent: true }); } else failed++; }
  }
  return failed;
}
let lastMenuPull = 0; let lastStampChk = 0; let lastMenuErr = 0;
// Menü: POS'ta yapılan değişiklik hemen gönderilir. Club'ta (veya başka cihazda) menü değişince sunucu "settings/posMenuStamp" belgesini günceller;
// POS bu tek belgeye ~5 sn'de bir bakar, değişmişse menüyü hemen çeker. İşaret yoksa (tetikleyici kurulu değilse) eski yöntem: 60 sn'de bir tam çekim.
async function menuRound() {
  if ((await pushMenu()) > 0) return; /* silme gönderilemediyse eski menüyü geri çekme */
  const now = Date.now(); if (now - lastStampChk < 5000) return; lastStampChk = now;
  let st = null; try { const doc = await fsGet('settings/posMenuStamp'); st = doc ? String(doc.at || doc.rev || '1') : null; } catch (e) { if (e.auth) throw e; st = null; }
  const known = getData().cloudMenuStamp || '';
  const due = st === null ? now - lastMenuPull >= 60000 : (st !== known || now - lastMenuPull >= 600000);
  if (!due) return;
  lastMenuPull = now; await syncMenu(); seedMenuMeta(); if (st !== null) mutate((x) => { x.cloudMenuStamp = st; }, { silent: true });
  try { await mirrorCouriers(); } catch { /* yetki yoksa yok say */ }
}

// ---------- Hesap eşitleme ----------
const strip = (t) => JSON.stringify({ n: t.name, k: t.kind, tb: t.tableId, nt: t.note, d: t.discountKurus || 0, s: t.status, l: t.lines.map((l) => [l.lid, l.itemId, l.name, l.qty, l.priceKurus, l.extraKurus || 0, l.note || '', l.sentQty || 0, l.doneQty || 0, l.deliveredQty || 0, (l.options || []).map((o) => o.group + ':' + o.choice)]), p: t.payments.map((p) => [p.id, p.amountKurus, p.methodId]) });
const lsigOf = (t) => Object.fromEntries(t.lines.map((l) => [l.lid, JSON.stringify([l.itemId, l.name, l.qty, l.priceKurus, l.extraKurus || 0, l.note || '', (l.options || []).map((o) => o.group + ':' + o.choice)])]));
const metaOf = (d, id) => ((d.cloudMeta ||= {})[id] ||= { rev: 0, hash: '', lids: [], pids: [] });

async function restoreFromServer(id) {
  let s = null; try { s = await fsGet(`posTickets/${id}`); } catch { return; } // ağ yoksa dokunma
  mutate((x) => {
    const i = x.tickets.findIndex((q) => q.id === id);
    if (!s || s.status === 'deleted') { if (i >= 0) x.tickets.splice(i, 1); delete x.cloudMeta[id]; return; }
    const t = { id: s.id, no: s.no, tableId: s.tableId || null, name: s.name, kind: s.kind, staff: s.staff, openedAt: s.openedAt, closedAt: s.closedAt || null, discountKurus: s.discountKurus || 0, note: s.note || '', status: s.status, lines: s.lines || [], payments: s.payments || [] };
    if (i >= 0) x.tickets[i] = t; else x.tickets.push(t);
    x.cloudMeta[id] = { rev: s.rev, hash: strip(t), ls: lsigOf(t), lids: t.lines.map((l) => l.lid), pids: t.payments.map((p) => p.id) };
  });
}

async function pushDirty() {
  const d = getData(); d.cloudMeta ||= {};
  const local = new Map(d.tickets.map((t) => [t.id, t]));
  // silinenler
  for (const id of Object.keys(d.cloudMeta)) {
    if (local.has(id) || d.cloudMeta[id].deleted) continue;
    try { await callFn('posKaydet', { ticket: { id, status: 'deleted', lines: [], payments: [], cancelReason: d.cloudMeta[id].cancelReason || '' }, removed: d.cloudMeta[id].lids, removedPayments: d.cloudMeta[id].pids }); } catch (e) { if (e.auth) throw e; toast('Hesap silinemedi: ' + e.message, 'err'); }
    mutate((x) => { delete x.cloudMeta[id]; }, { silent: true });
  }
  for (const t of d.tickets) {
    const m = d.cloudMeta[t.id];
    if (!m && !t.lines.length && t.status === 'open') continue;
    const h0 = strip(t);
    if (m && m.hash === h0) continue;
    const lids = t.lines.map((l) => l.lid); const pids = t.payments.map((p) => p.id);
    const removed = m ? m.lids.filter((x) => !lids.includes(x)) : []; const removedPayments = m ? m.pids.filter((x) => !pids.includes(x)) : [];
    let res;
    const sigs = lsigOf(t); const changed = m && m.ls ? lids.filter((x) => m.ls[x] !== sigs[x]) : undefined; // bu cihazın gerçekten değiştirdiği satırlar
    // Yetkilendirme ve ağ yanıtı beklenirken adisyon değişebilir. Gönderilen sürümü sabit tut.
    const outbound = JSON.parse(JSON.stringify(t));
    try { res = await callFn('posKaydet', { ticket: outbound, removed, removedPayments, changed, expectedRev: m && m.rev ? m.rev : undefined }); } catch (e) {
      if (e.auth) throw e;
      toast('Buluta yazılamadı: ' + e.message, 'err');
      if (/yetki|kapatılmış|silinmiş|silinemez|tamamlanmadan|Boş hesap/i.test(e.message)) await restoreFromServer(t.id); // izin verilmeyen değişiklik geri alınır; aynı hata tekrarlanmaz
      continue;
    }
    const sv = res.ticket;
    if (res.conflicts && res.conflicts.length) toast('Bu hesap başka cihazda da değiştirilmişti: ' + res.conflicts.map((c) => (sv.lines.find((l) => l.lid === c) || {}).name || '').filter(Boolean).slice(0, 3).join(', ') + ' — son değişiklik geçerli oldu.', 'err');
    mutate((x) => {
      const cur = x.tickets.find((q) => q.id === t.id); const mm = (x.cloudMeta[t.id] ||= {});
      mm.rev = sv.rev; mm.ls = lsigOf(sv); mm.lids = sv.lines.map((l) => l.lid); mm.pids = sv.payments.map((p) => p.id);
      if (cur && strip(cur) === h0) { Object.assign(cur, { no: sv.no, lines: sv.lines, payments: sv.payments, discountKurus: sv.discountKurus, status: sv.status, closedAt: sv.closedAt, name: sv.name, note: sv.note }); mm.hash = strip(cur); } else { mm.hash = h0; mm.ls = sigs; } // kullanıcı bu sırada değiştirdiyse üstüne yazma
    }, { silent: strip(t) === strip(sv) });
  }
}

async function pullChanges() {
  const d = getData(); d.cloudMeta ||= {};
  if (!lastSync) lastSync = d.cloudLastSync || new Date(Date.now() - 3 * 86400000).toISOString();
  const r = await post(`${ep().fs.replace(/\/documents$/, '')}/documents:runQuery`, { structuredQuery: { from: [{ collectionId: 'posTickets' }], where: { fieldFilter: { field: { fieldPath: 'updatedAt' }, op: 'GREATER_THAN', value: { timestampValue: lastSync } } }, orderBy: [{ field: { fieldPath: 'updatedAt' }, direction: 'ASCENDING' }], limit: 300 } }, { Authorization: 'Bearer ' + (await idToken()) });
  if (!r.ok) throw new Error(`Hesaplar okunamadı (${r.status}).`);
  const docs = (r.j || []).filter((x) => x.document).map((x) => fsDoc(x.document)); if (!docs.length) return;
  mutate((x) => {
    for (const s of docs) {
      const m = (x.cloudMeta[s.id] ||= { rev: 0, hash: '', lids: [], pids: [] });
      lastSync = s.updatedAt > lastSync ? s.updatedAt : lastSync;
      if ((m.rev || 0) >= s.rev) continue;
      const i = x.tickets.findIndex((q) => q.id === s.id); const cur = i >= 0 ? x.tickets[i] : null;
      if (s.status === 'deleted') { if (i >= 0) x.tickets.splice(i, 1); delete x.cloudMeta[s.id]; continue; }
      if (cur && m.hash && strip(cur) !== m.hash) continue; // yerelde gönderilmemiş değişiklik var; sıradaki gönderimde sunucu birleştirir
      const t = { id: s.id, no: s.no, tableId: s.tableId || null, name: s.name, kind: s.kind, staff: s.staff, openedAt: s.openedAt, closedAt: s.closedAt || null, discountKurus: s.discountKurus || 0, note: s.note || '', status: s.status, lines: s.lines || [], payments: s.payments || [] };
      if (cur) for (const k of ['club', 'deliv', 'delivAt', 'courierId', 'customer', 'tgo']) if (cur[k] !== undefined) t[k] = cur[k];
      if (cur) x.tickets[i] = t; else x.tickets.push(t);
      m.rev = s.rev; m.hash = strip(t); m.ls = lsigOf(t); m.lids = t.lines.map((l) => l.lid); m.pids = t.payments.map((p) => p.id);
    }
    x.cloudLastSync = lastSync;
  });
}



// ---------- Club veri katmanı (muhasebe/stok): Club'ın istemci yazımıyla aynı kurallarla REST üzerinden ----------
const fsEnc = (v) => {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === 'string') return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(fsEnc) } };
  if (v instanceof Date) return { timestampValue: v.toISOString() };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, fsEnc(x)])) } };
};
export const fsEncode = fsEnc;
export const newDocId = () => Array.from(crypto.getRandomValues(new Uint8Array(15)), (b) => 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[b % 62]).join('');
// ops: { type:'set'|'update'|'delete', path:'koleksiyon/belge', data:{}, time:['createdAt'], inc:{alan:sayı}, merge:true }
export function buildCommit(ops, root) {
  return { writes: ops.map((o) => {
    const name = `${root}/${o.path}`;
    if (o.type === 'delete') return { delete: name };
    const data = Object.fromEntries(Object.entries(o.data || {}).filter(([, x]) => x !== undefined));
    const w = { update: { name, fields: Object.fromEntries(Object.entries(data).map(([k, x]) => [k, fsEnc(x)])) } };
    const tr = [...(o.time || []).map((f) => ({ fieldPath: f, setToServerValue: 'REQUEST_TIME' })), ...Object.entries(o.inc || {}).map(([f, n]) => ({ fieldPath: f, increment: { integerValue: String(n) } }))];
    if (tr.length) w.updateTransforms = tr;
    if (o.type === 'update') { w.updateMask = { fieldPaths: Object.keys(data) }; w.currentDocument = { exists: true }; }
    else if (o.merge) w.updateMask = { fieldPaths: Object.keys(data) };
    return w;
  }) };
}
export async function cloudCommit(ops) {
  const base = ep().fs; const root = base.slice(base.indexOf('projects/'), -'/documents'.length) + '/documents';
  const r = await post(`${base.replace(/\/documents$/, '')}/documents:commit`, buildCommit(ops, root), { Authorization: 'Bearer ' + (await idToken()) });
  if (!r.ok) { const m = (r.j && r.j.error && (r.j.error.message || r.j.error.status)) || `Hata ${r.status}`; throw new Error(/PERMISSION_DENIED|permission/i.test(m) ? 'Bu işlem için yetkiniz yok (yalnızca müdür/yönetici yazar).' : m); }
  return r.j;
}
export const cloudList = (col) => fsList(col);
export async function cloudQuery(col, filters = []) { // filters: [[alan, 'GREATER_THAN_OR_EQUAL'|'LESS_THAN_OR_EQUAL'|'EQUAL', değer]]
  const where = filters.length ? { compositeFilter: { op: 'AND', filters: filters.map(([f, op, v]) => ({ fieldFilter: { field: { fieldPath: f }, op, value: fsEnc(v) } })) } } : undefined;
  const r = await post(`${ep().fs.replace(/\/documents$/, '')}/documents:runQuery`, { structuredQuery: { from: [{ collectionId: col }], ...(where ? { where } : {}) } }, { Authorization: 'Bearer ' + (await idToken()) });
  if (!r.ok) throw new Error(`${col} okunamadı (${r.status}).`);
  return (r.j || []).filter((x) => x.document).map((x) => fsDoc(x.document));
}
export const cloudStaffInfo = () => me;

// ---------- Kurye (Club uygulaması) ----------
// POS'ta kurye personeline "cloudUid" (Club kurye hesabı) eşlenirse atanan paket siparişi Club'a gider;
// kuryenin "Yola çıktım / Teslim ettim" + ödeme türü ve konumu buradan POS'a geri gelir.
let clubCouriers = [];
export const clubCourierList = () => clubCouriers;
export async function loadClubCouriers() {
  const l = await fsList('staff');
  clubCouriers = l.filter((s) => s.role === 'courier' && s.active !== false).map((s) => ({ uid: s.id, name: s.name || s.username || s.id, username: s.username || '' }));
  return clubCouriers;
}
async function pushCouriers() {
  const d = getData(); d.cloudCour ||= {};
  for (const t of d.tickets) {
    if (t.kind !== 'paket' || t.status !== 'open') continue;
    const c = (d.staff || []).find((s) => s.id === t.courierId); if (!c || !c.cloudUid) continue;
    const due = Math.max(0, ticketTotal(t) - t.payments.reduce((a, p) => a + p.amountKurus, 0)); const cu = t.customer || {};
    const key = [c.cloudUid, due, cu.address || '', cu.phone || '', t.note || '', t.lines.length].join('|');
    if (d.cloudCour[t.id] === key) continue;
    try {
      await callFn('kuryeAta', { ticketId: t.id, courierUid: c.cloudUid, name: cu.name || t.name, phone: cu.phone || '', address: cu.address || '', note: t.note || '', lines: t.lines.map((l) => `${l.qty}x ${l.name}`), totalKurus: ticketTotal(t), dueKurus: due });
      mutate((x) => { (x.cloudCour ||= {})[t.id] = key; }, { silent: true });
    } catch (e) { if (e.auth) throw e; if (Date.now() - (pushCouriers.warnAt || 0) > 600000) { pushCouriers.warnAt = Date.now(); toast('Kuryeye sipariş gönderilemedi: ' + (/not.?found/i.test(e.message || '') ? 'sunucu güncel değil.' : e.message), 'err'); } }
  }
}
async function pullCouriers() {
  const d = getData(); const cs = (d.staff || []).filter((s) => s.cloudUid); if (!cs.length) return;
  const since = new Date(Date.now() - 36 * 3600000).toISOString();
  const r = await post(`${ep().fs.replace(/\/documents$/, '')}/documents:runQuery`, { structuredQuery: { from: [{ collectionId: 'kuryeSiparis' }], where: { fieldFilter: { field: { fieldPath: 'updatedAt' }, op: 'GREATER_THAN', value: { timestampValue: since } } }, limit: 200 } }, { Authorization: 'Bearer ' + (await idToken()) });
  const locs = await fsList('kuryeKonum');
  for (const l of locs) { const c = cs.find((s) => s.cloudUid === l.id); if (c && l.lat != null) setLoc(c.id, l.lat, l.lng, l.acc || 0, Date.parse(l.at) || Date.now()); }
  if (!r.ok) return;
  for (const x of (r.j || []).filter((y) => y.document)) {
    const o = fsDoc(x.document); const t = getData().tickets.find((q) => q.id === o.id);
    if (!t || t.status !== 'open') continue;
    const c = cs.find((s) => s.cloudUid === o.courierUid); if (!c || t.courierId !== c.id) continue;
    if (o.status === 'yolda' && t.deliv !== 'yolda' && t.deliv !== 'teslim') setDeliv(t.id, 'yolda', c.name);
    else if (o.status === 'teslim' && t.deliv !== 'teslim') { setDeliv(t.id, 'teslim', c.name, o.pay || 'nakit'); toast(`${c.name}: ${t.name} teslim edildi.`); }
  }
}

let ordT = 0;
async function clubOrders() {
  if (Date.now() - ordT < 5000) return; ordT = Date.now();
  const query = async () => {
    const r = await post(`${ep().fs.replace(/\/documents$/, '')}/documents:runQuery`, { structuredQuery: { from: [{ collectionId: 'orders' }], where: { fieldFilter: { field: { fieldPath: 'open' }, op: 'EQUAL', value: { booleanValue: true } } }, limit: 60 } }, { Authorization: 'Bearer ' + (await idToken()) });
    if (!r.ok) throw new Error(`Siparişler okunamadı (${r.status}).`);
    return (r.j || []).filter((y) => y.document).map((y) => fsDoc(y.document));
  };
  await clubOrdersRound({ query, call: callFn });
}

let lastMirror = Date.now(); let again = false;
export async function syncOnce() {
  if (!me) return; if (busy) { again = true; return; } busy = true; // tur sürerken gelen değişiklik bitince hemen gönderilir
  try { await pushDirty(); await pullChanges(); import('./print.js').then((m) => m.printRemote()).catch(() => {}); import('./tgobulut.js').then((m) => m.tgoBulutTick()).catch(() => {}); import('./bildirim.js').then((m) => m.pollNotifs()).catch(() => {}); try { if (Date.now() - lastMirror > 120000) { lastMirror = Date.now(); try { await mirrorCouriers(); } catch { /* yok say */ } } await pushCouriers(); await pullCouriers(); } catch (e) { if (e.auth) throw e; } try { await clubOrders(); } catch (e) { if (e.auth) throw e; } try { await menuRound(); } catch (e) { if (e.auth) throw e; if (Date.now() - lastMenuErr > 60000) { lastMenuErr = Date.now(); toast('Menü eşitlenemedi: ' + (e.message || e), 'err'); } } cloudState.ok = true; cloudState.error = ''; cloudState.lastAt = Date.now(); }
  catch (e) { cloudState.ok = false; cloudState.error = e.message || String(e); if (e.auth) { stopSync(); } }
  finally { busy = false; if (again) { again = false; setTimeout(syncOnce, 50); } }
}
let unsub = null;
// Deneme (demo) hesapları buluta gönderilmesin: ilk kurulumdaki örnek masalar temizlenir.
const DEMO_NAMES = ['Çim Bahçe 1', 'Çim Bahçe 6', 'Çim Bahçe 8', 'Salon 2', 'PAKET'];
function dropDemoTickets() {
  const d = getData(); const meta = d.cloudMeta || {};
  const isDemo = (t) => !meta[t.id] && (t.demo || (DEMO_NAMES.includes(t.name) && ['Zeynep', 'Mehmet', 'Kasa'].includes(t.staff) && t.no <= 5 && !t.payments.length && t.lines.every((l) => l.sentQty === l.qty)));
  if (d.tickets.some(isDemo)) mutate((x) => { x.tickets = x.tickets.filter((t) => !isDemo(t)); }, { silent: true });
}
function startSync() {
  // 0.9.22: bir kerelik — proje (test→canlı) elle değiştirilmişse yerelde kalan eski proje verisi temizlenir.
  { const g = getData(); if (!g.cloudMig22) { const had = Object.keys(g.cloudMeta || {}).length > 0; if (had) { const rt = g.settings.cloud.refreshToken; wipeCloudLocal('', true); mutate((x) => { x.settings.cloud.refreshToken = rt; }, { silent: true }); } mutate((x) => { x.cloudMig22 = true; }, { silent: true }); } }
  dropDemoTickets();
  cloudState.on = true; stopSync(); cloudState.on = true;
  timer = setInterval(syncOnce, 3000); let deb = null; unsub = subscribe(() => { clearTimeout(deb); deb = setTimeout(syncOnce, 250); });
  syncOnce(); syncMenu().then(() => { if (!Object.keys(getData().cloudMenu || {}).length) seedMenuMeta(); }).catch((e) => toast('Menü alınamadı: ' + e.message, 'err'));
}
function stopSync() { clearInterval(timer); timer = null; if (unsub) unsub(); unsub = null; cloudState.on = false; }


// ---------- Club oturumunu devral (aynı adreste /pos/ çalışırken tekrar giriş istemez) ----------
// Club (Firebase SDK) oturumu aynı sitenin IndexedDB/localStorage alanında durur; yenileme anahtarı POS'a aktarılır.
const idbRead = (apiKey) => new Promise((resolve) => {
  try {
    const rq = indexedDB.open('firebaseLocalStorageDb');
    rq.onerror = () => resolve(null);
    rq.onsuccess = () => {
      try {
        const db = rq.result; if (!db.objectStoreNames.contains('firebaseLocalStorage')) { db.close(); return resolve(null); }
        const g = db.transaction('firebaseLocalStorage', 'readonly').objectStore('firebaseLocalStorage').get(`firebase:authUser:${apiKey}:[DEFAULT]`);
        g.onsuccess = () => { db.close(); resolve(g.result ? g.result.value : null); }; g.onerror = () => { db.close(); resolve(null); };
      } catch { resolve(null); }
    };
  } catch { resolve(null); }
});
export async function clubSession(apiKey) {
  let v = await idbRead(apiKey);
  if (!v) { try { v = JSON.parse(localStorage.getItem(`firebase:authUser:${apiKey}:[DEFAULT]`) || 'null'); } catch { v = null; } }
  const rt = v && v.stsTokenManager && v.stsTokenManager.refreshToken;
  return rt ? { uid: v.uid, refreshToken: rt, email: v.email || '' } : null;
}

// Telefon web sürümü: cloud-config.json içindeki herkese açık Firebase bilgileri otomatik uygulanır.
export async function initCloud() {
  try {
    const r = await fetch('cloud-config.json', { cache: 'no-store' });
    if (r.ok) { const j = await r.json(); if (j.apiKey && j.projectId) mutate((d) => { Object.assign(d.settings.cloud, { apiKey: j.apiKey, projectId: j.projectId, region: j.region || 'us-central1' }); if (j.forceCloud) d.settings.cloudSync = true; }, { silent: true }); }
  } catch { /* yok say */ }
  // Bağlantı CANLIYA KİLİTLİ: her açılışta canlı Club projesi ve anahtarı zorlanır (test/yanlış kimlik kalıcı olmaz).
  try {
    const c0 = C();
    if (c0.projectId !== LIVE_CLOUD.projectId) switchCloudProject(LIVE_CLOUD.projectId, true);
    if (C().apiKey !== LIVE_CLOUD.apiKey || C().projectId !== LIVE_CLOUD.projectId || C().testBase) mutate((d) => { d.settings.cloud.projectId = LIVE_CLOUD.projectId; d.settings.cloud.apiKey = LIVE_CLOUD.apiKey; d.settings.cloud.testBase = ''; }, { silent: true });
  } catch { /* yok say */ }
  if (S().cloudSync) {
    // Club'a giriş yapılmışsa o oturum kullanılır (hesap değişmişse POS da değişir).
    try {
      const cs = await clubSession(C().apiKey);
      if (cs && cs.refreshToken && cs.refreshToken !== C().refreshToken) { tok = { id: '', exp: 0 }; mutate((d) => { d.settings.cloud.refreshToken = cs.refreshToken; if (cs.email) d.settings.cloud.email = cs.email; }, { silent: true }); }
    } catch { /* yok say */ }
    await cloudResume();
  }
}

// Giriş ekranı (bulut modunda)
export function renderCloudLogin(onOk) {
  const err = h('div', { class: 'login-err' }); const em = h('input', { class: 'inp', type: 'text', autocapitalize: 'none', autocomplete: 'username', placeholder: 'Kullanıcı adı', value: C().email || '' });
  const pw = h('input', { class: 'inp', type: 'password', autocomplete: 'current-password', placeholder: 'Şifre' }); const btn = h('button', { class: 'btn primary', style: { width: '100%' } }, 'Giriş yap');
  const go = async () => { btn.disabled = true; err.textContent = ''; let r; try { r = await cloudLogin(em.value.trim(), pw.value, rem.checked); } catch (e) { r = { ok: false, error: 'Giriş hatası: ' + (e && e.message || e) }; } btn.disabled = false; pw.value = ''; if (r.ok) { try { onOk(); } catch (e) { err.textContent = 'Ekran açılamadı: ' + (e && e.message || e); } } else err.textContent = r.error || 'Giriş yapılamadı.'; };
  const rem = h('input', { type: 'checkbox', checked: C().remember !== false, style: { width: '18px', height: '18px' } }); const remRow = h('label', { style: { display: 'flex', alignItems: 'center', gap: '8px', margin: '4px 0 10px', fontWeight: 600, cursor: 'pointer' } }, rem, 'Beni hatırla');
  const fg = h('button', { class: 'btn ghost', type: 'button', style: { width: '100%', marginTop: '8px' }, onclick: async () => { const r = await cloudForgot(em.value); err.style.color = r.ok ? 'var(--green, #2e7d32)' : ''; err.textContent = r.ok ? r.info : r.error; if (!em.value.trim()) { err.style.color = ''; err.textContent = 'Önce e-posta veya kullanıcı adınızı yazın.'; } } }, 'Şifremi unuttum');
  btn.onclick = go; pw.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  // Bağlantı ayarı: giriş yapmadan proje kimliği / API anahtarı düzeltilebilsin (ör. test → canlı).
  const k0 = C().apiKey || ''; const pj = h('input', { class: 'inp', type: 'text', autocapitalize: 'none', placeholder: 'Proje kimliği', value: C().projectId || '' });
  const ak = h('input', { class: 'inp', type: 'text', autocapitalize: 'none', autocomplete: 'off', placeholder: 'Firebase Web API anahtarı (AIza…)', value: '' }); const cinfo = h('div', { class: 'hint', style: { margin: '2px 0 6px' } }, `Şu an: ${C().projectId || '—'} · anahtar ${k0 ? k0.slice(0, 8) + '…' + k0.slice(-4) : 'yok'}`);
  const sv = h('button', { class: 'btn', type: 'button', style: { width: '100%' }, onclick: () => {
    // Bağlantı canlıya kilitli: yazılan değer ne olursa olsun canlı Club kimliği uygulanır.
    if (C().projectId !== LIVE_CLOUD.projectId) switchCloudProject(LIVE_CLOUD.projectId, true);
    mutate((d) => { d.settings.cloud.projectId = LIVE_CLOUD.projectId; d.settings.cloud.apiKey = LIVE_CLOUD.apiKey; d.settings.cloud.testBase = ''; }, { silent: true });
    pj.value = LIVE_CLOUD.projectId; ak.value = '';
    err.style.color = 'var(--green, #2e7d32)'; err.textContent = 'Bağlantı canlı Club projesine ayarlandı (kilitli). Şimdi giriş yapın.';
  } }, 'Bağlantı ayarını kaydet');
  const rs = h('button', { class: 'btn ghost', type: 'button', style: { width: '100%', marginTop: '6px' }, onclick: () => { resetCloudCache(); err.style.color = 'var(--green, #2e7d32)'; err.textContent = 'Yerel bulut verisi temizlendi. Giriş yapınca menü ve masalar yeniden çekilir.'; } }, 'Yerel bulut verisini temizle');
  const adv = h('details', { style: { marginTop: '10px', textAlign: 'left' } }, h('summary', { style: { cursor: 'pointer', fontSize: '.85em', opacity: .7 } }, 'Bağlantı ayarı'), cinfo, pj, ak, sv, rs);
  return h('div', { class: 'login' }, h('div', { class: 'login-card' }, h('img', { src: 'assets/logo.png', alt: '', style: { width: '72px', borderRadius: '14px' } }), h('h2', null, 'Müptela POS'), h('p', { class: 'lead' }, 'Club personel hesabınızla giriş yapın.'), em, pw, remRow, err, btn, fg, adv));
}
