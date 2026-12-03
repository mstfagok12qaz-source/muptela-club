// Müptela yazıcı köprüsü — kasa bilgisayarında çalışır.
// Görevi: Firestore'daki "printJobs" kuyruğunu dinlemek, sıradaki fişleri yerel ağdaki termal yazıcılara
// (IP:9100, ESC/POS) göndermek ve sonucu panele yazmak. RestoMenu'nün yazdırmasına dokunmaz.
'use strict';
const fs = require('fs');
const net = require('net');
const path = require('path');

// ── .env oku (ek paket gerekmesin diye elle) ──
const envPath = path.join(__dirname, '.env');
const env = {};
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && !line.trim().startsWith('#')) env[m[1]] = m[2];
  }
}
const STATION_ID = env.STATION_ID || 'kasa-pc';
const SA_FILE = path.resolve(__dirname, env.SERVICE_ACCOUNT || 'serviceAccount.json');
const CODEPAGE = Number(env.CODEPAGE || 13);
const ASCII = (env.CHARSET || 'cp857').toLowerCase() === 'ascii';
const MAX_MS = Number(env.JOB_MAX_HOURS || 6) * 3600 * 1000;
const MAX_TRIES = 5;

if (!fs.existsSync(SA_FILE)) {
  console.error(`HATA: "${SA_FILE}" bulunamadı.\nFirebase Konsolu → Proje ayarları → Hizmet hesapları → "Yeni özel anahtar oluştur" ile indirip bu klasöre serviceAccount.json adıyla koyun.`);
  process.exit(1);
}
const admin = require('firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(JSON.parse(fs.readFileSync(SA_FILE, 'utf8'))) });
const db = admin.firestore();
const TS = admin.firestore.FieldValue.serverTimestamp;
const log = (...a) => console.log(new Date().toLocaleTimeString('tr-TR'), ...a);

// ── Türkçe karakter eşlemesi (CP857) ──
const CP857 = { 'ç': 0x87, 'Ç': 0x80, 'ğ': 0xA7, 'Ğ': 0xA6, 'ı': 0x8D, 'İ': 0x98, 'ö': 0x94, 'Ö': 0x99, 'ş': 0x9F, 'Ş': 0x9E, 'ü': 0x81, 'Ü': 0x9A };
const FOLD = { 'ç': 'c', 'Ç': 'C', 'ğ': 'g', 'Ğ': 'G', 'ı': 'i', 'İ': 'I', 'ö': 'o', 'Ö': 'O', 'ş': 's', 'Ş': 'S', 'ü': 'u', 'Ü': 'U' };
const SAME = { '–': '-', '—': '-', '×': 'x', '’': "'", '‘': "'", '“': '"', '”': '"', '…': '...', '₺': 'TL', '→': '->' };
function enc(str) {
  const out = [];
  for (const ch of String(str)) {
    if (SAME[ch]) { for (const c of SAME[ch]) out.push(c.charCodeAt(0)); continue; }
    if (ASCII && FOLD[ch]) { out.push(FOLD[ch].charCodeAt(0)); continue; }
    if (!ASCII && CP857[ch] !== undefined) { out.push(CP857[ch]); continue; }
    const c = ch.codePointAt(0);
    out.push(c >= 32 && c < 127 ? c : 0x3F);
  }
  return Buffer.from(out);
}

// ── ESC/POS fiş oluştur ──
function escpos(job) {
  const b = [Buffer.from([0x1B, 0x40]), Buffer.from([0x1B, 0x74, CODEPAGE])]; // başlat + kod sayfası
  for (const ln of job.lines || []) {
    b.push(Buffer.from([0x1B, 0x61, ln.c ? 1 : 0, 0x1B, 0x45, ln.b ? 1 : 0, 0x1D, 0x21, ln.big ? 0x11 : 0x00]));
    b.push(enc(ln.t), Buffer.from([0x0A]));
  }
  b.push(Buffer.from([0x1B, 0x61, 0, 0x1B, 0x45, 0, 0x1D, 0x21, 0, 0x0A, 0x0A, 0x0A, 0x1D, 0x56, 0x42, 0x00])); // boşluk + kısmi kesim
  return Buffer.concat(b);
}

function sendRaw(host, port, data) {
  return new Promise((resolve, reject) => {
    const s = new net.Socket(); let done = false;
    const fin = (err) => { if (done) return; done = true; s.destroy(); err ? reject(err) : resolve(); };
    s.setTimeout(6000);
    s.once('timeout', () => fin(new Error('Yazıcıya bağlanılamadı (zaman aşımı)')));
    s.once('error', (e) => fin(new Error(`Yazıcı bağlantı hatası: ${e.code || e.message}`)));
    s.connect(port, host, () => { s.write(data, (e) => { if (e) return fin(e); setTimeout(() => fin(), 400); }); });
  });
}
function probe(host, port) {
  return new Promise((resolve) => {
    const s = new net.Socket(); let done = false;
    const fin = (ok) => { if (done) return; done = true; s.destroy(); resolve(ok); };
    s.setTimeout(2500); s.once('timeout', () => fin(false)); s.once('error', () => fin(false));
    s.connect(port, host, () => fin(true));
  });
}

// ── Ayarlar ──
let cfg = {};
db.doc('settings/printing').onSnapshot((s) => { cfg = s.exists ? s.data() : {}; log('Ayarlar güncellendi.'); kick(); }, (e) => log('Ayar okunamadı:', e.message));
const authorized = () => !!cfg.stationId && cfg.stationId === STATION_ID;
const target = (p) => { const x = (cfg.printers || {})[p] || {}; return { host: String(x.host || '').trim(), port: Number(x.port) || 9100, enabled: x.enabled !== false }; };

// ── Kuyruk ──
const pending = new Map(); // id -> iş
const busy = new Set();    // yazıcı adı
db.collection('printJobs').where('status', '==', 'bekliyor').onSnapshot((snap) => {
  pending.clear();
  snap.forEach((d) => pending.set(d.id, { id: d.id, ...d.data() }));
  kick();
}, (e) => log('Kuyruk okunamadı:', e.message));

const ms = (t) => (t && t.toMillis ? t.toMillis() : 0);
async function claim(ref) {
  return db.runTransaction(async (tx) => {
    const s = await tx.get(ref);
    if (!s.exists || s.data().status !== 'bekliyor') return null;
    const j = s.data();
    const born = Math.max(ms(j.createdAt), ms(j.retryAt));
    if (born && Date.now() - born > MAX_MS) { tx.update(ref, { status: 'suresi-doldu', lastError: 'Süre doldu, basılmadı.' }); return 'expired'; }
    if (ms(j.nextTryAt) > Date.now()) return null;
    tx.update(ref, { status: 'basiliyor', claimedBy: STATION_ID, claimedAt: TS() });
    return j;
  });
}

async function runJob(id) {
  const ref = db.doc(`printJobs/${id}`);
  const j = await claim(ref);
  pending.delete(id);
  if (!j || j === 'expired') return;
  const t = target(j.printer);
  try {
    if (!t.enabled) throw new Error('Bu yazıcı panelde kapalı');
    if (!t.host) throw new Error('Yazıcı IP adresi panelde girilmemiş');
    await sendRaw(t.host, t.port, escpos(j));
    await ref.update({ status: 'gonderildi', sentAt: TS(), stationId: STATION_ID, tries: (j.tries || 0) + 1, lastError: admin.firestore.FieldValue.delete() });
    log(`✔ ${j.printer} yazıcısına gönderildi: ${j.kind} ${j.orderNo || ''}`);
    if (j.kind === 'test') await db.doc('settings/printerStatus').set({ printers: { [j.printer]: { testOkAt: TS() } } }, { merge: true });
  } catch (e) {
    const tries = (j.tries || 0) + 1;
    const dead = tries >= MAX_TRIES;
    await ref.update({ status: dead ? 'hata' : 'bekliyor', tries, lastError: String(e.message).slice(0, 200), nextTryAt: new Date(Date.now() + 15000 * tries) });
    log(`✖ ${j.printer} ${dead ? 'BASILAMADI' : 'tekrar denenecek'}: ${e.message}`);
    if (!dead) setTimeout(() => { pending.set(id, { ...j, id, status: 'bekliyor' }); kick(); }, 15000 * tries);
  }
}

let running = false;
async function kick() {
  if (running) return; running = true;
  try {
    if (!authorized()) return;
    // Aynı yazıcıya sırayla (oluşturulma sırasına göre) bas.
    for (const p of ['kasa', 'mutfak']) {
      if (busy.has(p)) continue;
      const q = [...pending.values()].filter((x) => x.printer === p && ms(x.nextTryAt) <= Date.now()).sort((a, b) => ms(a.createdAt) - ms(b.createdAt));
      if (!q.length) continue;
      busy.add(p);
      (async () => { try { for (const j of q) await runJob(j.id); } finally { busy.delete(p); } })();
    }
  } finally { running = false; }
}

// ── Nabız: panelde "bağlı / bağlı değil" göstermek için ──
async function heartbeat() {
  const printers = {};
  for (const p of ['kasa', 'mutfak']) { const t = target(p); printers[p] = { online: t.host ? await probe(t.host, t.port) : false, checkedAt: TS() }; }
  await db.doc('settings/printerStatus').set({ lastSeen: TS(), stationId: STATION_ID, authorized: authorized(), printers }, { merge: true }).catch((e) => log('Nabız yazılamadı:', e.message));
}
setInterval(heartbeat, 60000); setTimeout(heartbeat, 3000);
setInterval(kick, 5000); // bekleyen ve süresi dolan yeniden denemeleri yerelde tara (ek okuma yapmaz)

log(`Müptela yazıcı köprüsü başladı. İstasyon: ${STATION_ID}`);
log(authorized() ? 'Bu bilgisayar yetkili istasyon.' : 'Bu bilgisayar henüz yetkili istasyon değil; yönetici panelinde Yazıcı ayarlarından "Yetkili istasyon" alanına bu adı yazın.');
