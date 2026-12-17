// Müptela POS — Electron ana süreç
// Görevleri: pencere, veri dosyası (yerel kayıt), yazıcılar, menü içe aktarma (salt okunur).
const { app, BrowserWindow, ipcMain, dialog, Menu, Tray, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const netSock = require('net');
const http = require('http');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
let tray = null; let quitting = false; // X'e basınca program kapanmaz, tepsiye iner (fişler ve Trendyol çalışmaya devam eder)
let serverPort = 0;
const APP_DIR = path.join(__dirname, 'app');
const dataFile = () => path.join(app.getPath('userData'), 'pos-data.json');


// ---------- Otomatik güncelleme (GitHub sürümleri) ----------
// Arka planda çalışır: açılışta, 10 dakikada bir, pencere öne gelince ve internet geri gelince yeni sürümü arar.
// İndirme bitince program 8 sn sonra kendiliğinden yeniden açılır. Her adım userData/guncelleme.log dosyasına yazılır.
const upd = { state: 'bekliyor', text: 'Güncelleme denetimi bekleniyor', version: '', last: 0, err: '' };
let updAu = null; let updBusy = false; let updRetry = null;
function updLog(m) { try { fs.appendFileSync(path.join(app.getPath('userData'), 'guncelleme.log'), `${new Date().toISOString()} ${m}\n`); } catch { /* yok say */ } }
function updSet(state, text, extra) { Object.assign(upd, { state, text }, extra || {}); updLog(`${state}: ${text}`); }
function updCheck(manual) {
  if (!updAu || updBusy || upd.state === 'indirildi') return Promise.resolve(upd);
  updBusy = true; upd.last = Date.now();
  if (manual) updSet('denetliyor', 'Yeni sürüm aranıyor…');
  return updAu.checkForUpdates().then((r) => {
    if (!r || !r.updateInfo || r.updateInfo.version === app.getVersion()) updSet('guncel', 'Program güncel', { err: '' });
  }).catch((e) => {
    const m = String((e && e.message) || e).split('\n')[0].slice(0, 160);
    updSet('hata', 'Güncelleme denetlenemedi: ' + m, { err: m });
    clearTimeout(updRetry); updRetry = setTimeout(() => updCheck(false), 2 * 60 * 1000); // 2 dk sonra yeniden dene
  }).finally(() => { updBusy = false; }).then(() => upd);
}
function initUpdater() {
  if (!app.isPackaged) { updSet('kapali', 'Geliştirme sürümü: otomatik güncelleme kapalı'); return; }
  try { updAu = require('electron-updater').autoUpdater; } catch (e) { updSet('hata', 'Güncelleyici yüklenemedi'); return; }
  updAu.autoDownload = true; updAu.autoInstallOnAppQuit = true; updAu.logger = null;
  updAu.on('checking-for-update', () => updLog('denetleniyor'));
  updAu.on('update-available', (info) => updSet('indiriyor', `Yeni sürüm ${info.version} indiriliyor…`, { version: String(info.version) }));
  updAu.on('update-not-available', () => updSet('guncel', 'Program güncel', { err: '' }));
  updAu.on('download-progress', (p) => { upd.text = `Yeni sürüm indiriliyor… %${Math.round(p.percent || 0)}`; });
  updAu.on('error', (e) => { updLog('hata: ' + String((e && e.message) || e).split('\n')[0]); });
  updAu.on('update-downloaded', (info) => {
    updSet('indirildi', `Yeni sürüm ${info.version} indirildi, kuruluyor…`, { version: String(info.version) });
    // Sessiz kurulum: kurulum sihirbazı açılmaz, kurulunca program kendiliğinden yeniden açılır.
    try { if (win && !win.isDestroyed()) win.webContents.executeJavaScript(`(function(){var d=document.createElement('div');d.textContent='Yeni sürüm ${String(info.version).replace(/[^0-9.]/g, '')} kuruluyor — program birkaç saniye içinde kendiliğinden yeniden açılacak…';d.style.cssText='position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:99999;background:#0d2a1f;color:#fff;padding:12px 20px;border-radius:12px;font:700 15px sans-serif;box-shadow:0 4px 18px #0006';document.body.appendChild(d);})()`).catch(() => {}); } catch { /* yok say */ }
    setTimeout(() => { try { quitting = true; updAu.quitAndInstall(true, true); } catch (e) { updSet('hata', 'Kurulum başlatılamadı: ' + String(e && e.message).slice(0, 120)); } }, 8000);
  });
  updLog('başladı, sürüm ' + app.getVersion());
  setTimeout(() => updCheck(false), 15000);
  setInterval(() => updCheck(false), 10 * 60 * 1000);
  app.on('browser-window-focus', () => { if (Date.now() - upd.last > 3 * 60 * 1000) updCheck(false); });
  try { require('electron').powerMonitor.on('resume', () => setTimeout(() => updCheck(false), 10000)); } catch { /* yok say */ }
}
ipcMain.handle('update:status', () => ({ ...upd, current: app.getVersion() }));
ipcMain.handle('update:check', () => updCheck(true).then(() => ({ ...upd, current: app.getVersion() })));

function showWin() { if (!win || win.isDestroyed()) { createWindow(); return; } if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
function makeTray() {
  if (tray || process.platform !== 'win32') return;
  try {
    tray = new Tray(path.join(__dirname, 'build', 'icon.png')); tray.setToolTip('Müptela POS — arka planda çalışıyor (fişler ve siparişler devam eder)');
    tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Müptela POS\'u aç', click: showWin }, { type: 'separator' }, { label: 'Tamamen kapat', click: () => { quitting = true; app.quit(); } }]));
    tray.on('click', showWin); tray.on('double-click', showWin);
  } catch { tray = null; }
}
function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366, height: 820, minWidth: 1024, minHeight: 640,
    backgroundColor: '#F4ECD8', title: 'Müptela POS', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  });
  win.maximize();
  win.on('close', (e) => { if (!quitting && process.platform === 'win32') { e.preventDefault(); win.hide(); makeTray(); } });
  win.loadURL(`http://127.0.0.1:${serverPort}/index.html`);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Sorun giderme: F12 / Ctrl+Shift+I geliştirici konsolunu açar
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && (i.key === 'F12' || (i.control && i.shift && i.key.toLowerCase() === 'i'))) win.webContents.toggleDevTools(); });
}


// ---------- Yerel sunucu (127.0.0.1) ve isteğe bağlı yerel ağ sunucusu (QR menü / ek ekran / dış sipariş) ----------
const os = require('os');
const https = require('https');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
const live = { menu: null, display: null, orders: [], cfg: { enabled: false, port: 8787, apiEnabled: false, apiToken: '', guest: { order: false, call: false, calls: ['Garson çağır', 'Hesap iste'] } }, guestIn: [], guestStatus: {}, rate: {}, couriers: {}, courierIn: [] };
const rid = () => require('crypto').randomBytes(9).toString('hex');
function rateOk(key, max, ms) { const n = Date.now(); const a = (live.rate[key] || []).filter((t) => n - t < ms); if (a.length >= max) { live.rate[key] = a; return false; } a.push(n); live.rate[key] = a; return true; }
let lanSrv = null; let displayWin = null;
const LAN_FILES = new Set(['/menu.html', '/display.html', '/courier.html', '/assets/logo.png']);
let lanSrvS = null; // https (konum paylaşımı için tarayıcılar güvenli bağlantı ister)

function makeHandler(lan) {
  return (req, res) => {
    const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' }); res.end(body); };
    try {
      const u = new URL(req.url, 'http://x');
      let rel = decodeURIComponent(u.pathname);
      if (req.method === 'OPTIONS') return send(204, 'text/plain', '');
      if (rel === '/api/order' && req.method === 'POST') {
        const tok = (req.headers['x-token'] || (req.headers.authorization || '').replace(/^Bearer\s+/i, '') || u.searchParams.get('token') || '');
        if (!live.cfg.apiEnabled || !live.cfg.apiToken || tok !== live.cfg.apiToken) return send(401, 'application/json', '{"ok":false,"error":"yetkisiz"}');
        let body = ''; let big = false;
        req.on('data', (c) => { body += c; if (body.length > 200000) { big = true; req.destroy(); } });
        req.on('end', () => {
          if (big) return;
          try {
            const j = JSON.parse(body);
            const items = (Array.isArray(j.items) ? j.items : []).map((x) => ({ name: String(x.name || '').slice(0, 120), qty: Math.max(1, Math.min(99, parseInt(x.qty) || 1)), note: String(x.note || '').slice(0, 200) })).filter((x) => x.name);
            if (!items.length) return send(400, 'application/json', '{"ok":false,"error":"items bos"}');
            const o = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), source: String(j.source || 'API').slice(0, 40), customer: String(j.customer || '').slice(0, 80), phone: String(j.phone || '').slice(0, 30), address: String(j.address || '').slice(0, 200), note: String(j.note || '').slice(0, 300), items };
            if (live.orders.length < 200) live.orders.push(o);
            send(200, 'application/json', JSON.stringify({ ok: true, id: o.id }));
          } catch { send(400, 'application/json', '{"ok":false,"error":"gecersiz json"}'); }
        });
        return;
      }
      if (rel === '/courier.json' && req.method === 'GET') {
        const c = live.couriers[String(u.searchParams.get('k') || '').slice(0, 64)];
        return send(c ? 200 : 404, 'application/json', JSON.stringify(c ? { ok: true, name: c.name, orders: c.orders, at: Date.now() } : { ok: false }));
      }
      if ((rel === '/courier/status' || rel === '/courier/loc') && req.method === 'POST') {
        let body = ''; let big = false;
        req.on('data', (c) => { body += c; if (body.length > 4000) { big = true; req.destroy(); } });
        req.on('end', () => {
          if (big) return;
          let j; try { j = JSON.parse(body); } catch { return send(400, 'application/json', '{"ok":false}'); }
          const k = String(j.k || '').slice(0, 64); const c = live.couriers[k]; if (!c) return send(404, 'application/json', '{"ok":false}');
          if (live.courierIn.length > 500) return send(429, 'application/json', '{"ok":false}');
          if (rel === '/courier/loc') {
            const lat = Number(j.lat); const lng = Number(j.lng); if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return send(400, 'application/json', '{"ok":false}');
            live.courierIn.push({ type: 'loc', k, lat, lng, acc: Math.round(Number(j.acc) || 0), at: Date.now() });
          } else {
            const st = ['yolda', 'teslim'].includes(j.status) ? j.status : null; const oid = String(j.id || '').slice(0, 60);
            if (!st || !c.orders.some((o) => o.id === oid)) return send(400, 'application/json', '{"ok":false}');
            live.courierIn.push({ type: 'status', k, id: oid, status: st, pay: ['nakit', 'pos', 'havale'].includes(j.pay) ? j.pay : 'nakit', at: Date.now() });
          }
          send(200, 'application/json', '{"ok":true}');
        });
        return;
      }
      if (rel.startsWith('/guest/')) {
        const ip = (req.socket.remoteAddress || '').slice(0, 60); const g = live.cfg.guest || {};
        const J = (c, o) => send(c, 'application/json', JSON.stringify(o));
        if (rel === '/guest/status' && req.method === 'GET') { const st = live.guestStatus[String(u.searchParams.get('id') || '').slice(0, 40)]; return st ? J(200, { ok: true, status: st }) : J(404, { ok: false }); }
        if (req.method !== 'POST') return J(405, { ok: false });
        let body = ''; let big = false;
        req.on('data', (c) => { body += c; if (body.length > 30000) { big = true; req.destroy(); } });
        req.on('end', () => {
          if (big) return;
          let j; try { j = JSON.parse(body); } catch { return J(400, { ok: false, error: 'gecersiz' }); }
          const table = String(j.table || '').slice(0, 40);
          if (live.guestIn.length > 300) return J(429, { ok: false, error: 'yogun' });
          if (rel === '/guest/order') {
            if (!g.order || !live.menu) return J(403, { ok: false, error: 'Sipariş şu an kapalı.' });
            if (!rateOk('o' + ip, 6, 600000)) return J(429, { ok: false, error: 'Çok sık sipariş. Lütfen garsonumuza danışın.' });
            const byId = new Map(); (live.menu.categories || []).forEach((c) => c.items.forEach((i) => byId.set(i.id, i)));
            const lines = []; for (const x of (Array.isArray(j.items) ? j.items.slice(0, 40) : [])) { const it = byId.get(String(x.id)); if (!it || !it.available) continue; lines.push({ id: it.id, name: it.name, price: it.price, qty: Math.max(1, Math.min(20, parseInt(x.qty) || 1)), note: String(x.note || '').slice(0, 120) }); }
            if (!lines.length) return J(400, { ok: false, error: 'Sepet boş veya ürünler satışta değil.' });
            const id = rid(); live.guestStatus[id] = 'bekliyor';
            live.guestIn.push({ kind: 'order', id, at: Date.now(), table, note: String(j.note || '').slice(0, 200), lines });
            return J(200, { ok: true, id });
          }
          if (rel === '/guest/call') {
            if (!g.call) return J(403, { ok: false, error: 'Garson çağırma kapalı.' });
            if (!rateOk('c' + ip + table, 2, 60000)) return J(429, { ok: false, error: 'Çağrınız zaten iletildi, birazdan gelecek.' });
            const reason = (g.calls || []).includes(String(j.reason)) ? String(j.reason) : 'Garson çağır';
            live.guestIn.push({ kind: 'call', id: rid(), at: Date.now(), table, reason });
            return J(200, { ok: true });
          }
          J(404, { ok: false });
        });
        return;
      }
      if (rel === '/menu.json') return live.menu ? send(200, 'application/json', JSON.stringify(live.menu)) : send(404, 'application/json', '{}');
      if (rel === '/display.json') return live.display ? send(200, 'application/json', JSON.stringify(live.display)) : send(404, 'application/json', '{}');
      if (rel === '/' || rel === '') rel = lan ? '/menu.html' : '/index.html';
      if (rel === '/menu') rel = '/menu.html';
      if (lan && !LAN_FILES.has(rel)) return send(403, 'text/plain', 'yasak');
      const full = path.normalize(path.join(APP_DIR, rel));
      if (!full.startsWith(APP_DIR)) return send(403, 'text/plain', 'yasak');
      fs.readFile(full, (err, buf) => {
        if (err) return send(404, 'text/plain', 'bulunamadi');
        send(200, MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', buf);
      });
    } catch { send(400, 'text/plain', 'hatali istek'); }
  };
}

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const n of list || []) if (n.family === 'IPv4' && !n.internal) out.push(n.address);
  return out;
}

function postJson(urlStr, headers, bodyStr, timeoutMs = 20000) {
  return new Promise((resolve) => {
    let u; try { u = new URL(urlStr); } catch { return resolve({ ok: false, error: 'Adres geçersiz.' }); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return resolve({ ok: false, error: 'Yalnızca http/https.' });
    const lib = u.protocol === 'https:' ? https : http;
    const r = lib.request(u, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bodyStr), ...headers }, timeout: timeoutMs }, (res) => {
      let b = ''; res.on('data', (c) => { if (b.length < 200000) b += c; });
      res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, body: b }));
    });
    r.on('timeout', () => { r.destroy(); resolve({ ok: false, error: 'Zaman aşımı.' }); });
    r.on('error', (e) => resolve({ ok: false, error: e.message }));
    r.write(bodyStr); r.end();
  });
}

function stopLan() { return new Promise((r) => { if (lanSrvS) { try { lanSrvS.close(); } catch { /* yok say */ } lanSrvS = null; } if (!lanSrv) return r(); const s = lanSrv; lanSrv = null; s.close(() => r()); setTimeout(r, 500); }); }
async function applyLan(cfg) {
  live.cfg = { ...live.cfg, ...cfg };
  const wantLan = !!live.cfg.enabled;
  const port = Number(live.cfg.port) || 8787;
  if (lanSrv && (!wantLan || lanSrv.__port !== port)) await stopLan();
  if (wantLan && !lanSrv) {
    const err = await new Promise((resolve) => {
      const s = http.createServer(makeHandler(true));
      s.on('error', (e) => resolve(e.code === 'EADDRINUSE' ? 'Bu port başka bir programda kullanılıyor; farklı bir port deneyin.' : e.message));
      s.listen(port, '0.0.0.0', () => { s.__port = port; lanSrv = s; resolve(''); });
    });
    if (err) return { ok: false, error: err, ips: lanIps(), port };
    // https (port+1): kurye telefonunda konum izni için gerekli; sertifika kendi imzalıdır (tarayıcı bir kez uyarı verir)
    try { const s2 = https.createServer({ key: fs.readFileSync(path.join(__dirname, 'cert', 'lan.key')), cert: fs.readFileSync(path.join(__dirname, 'cert', 'lan.crt')) }, makeHandler(true)); s2.on('error', () => { lanSrvS = null; }); s2.listen(port + 1, '0.0.0.0', () => { lanSrvS = s2; }); } catch { /* https açılamazsa http devam eder */ }
  }
  return { ok: true, running: !!lanSrv, port, httpsPort: port + 1, ips: lanIps() };
}

require('./tgo.js')({ app, ipcMain, safeStorage: require('electron').safeStorage, hostOverride: process.env.TGO_TEST_HOST || '' });
ipcMain.handle('lan:config', (_e, cfg) => applyLan(cfg || {}));
ipcMain.handle('lan:publish', (_e, p) => { if (p && p.menu !== undefined) live.menu = p.menu; if (p && p.display !== undefined) live.display = p.display; if (p && p.couriers !== undefined) live.couriers = p.couriers; return true; });
ipcMain.handle('lan:courierIn', () => { const o = live.courierIn; live.courierIn = []; return o; });
ipcMain.handle('lan:orders', () => { const o = live.orders; live.orders = []; return o; });
ipcMain.handle('lan:guestIn', () => { const o = live.guestIn; live.guestIn = []; return o; });
ipcMain.handle('lan:guestStatus', (_e, map) => { if (map && typeof map === 'object') for (const [k, v] of Object.entries(map)) if (k in live.guestStatus) live.guestStatus[k] = String(v).slice(0, 20); const ks = Object.keys(live.guestStatus); if (ks.length > 2000) ks.slice(0, 1000).forEach((k) => delete live.guestStatus[k]); return true; });
ipcMain.handle('lan:status', () => ({ running: !!lanSrv, port: lanSrv ? lanSrv.__port : 0, ips: lanIps(), localPort: serverPort }));

ipcMain.handle('display:list', () => require('electron').screen.getAllDisplays().map((d, i) => ({ index: i, label: `Ekran ${i + 1} (${d.bounds.width}×${d.bounds.height})${d.id === require('electron').screen.getPrimaryDisplay().id ? ' — ana' : ''}` })));
ipcMain.handle('display:open', (_e, { monitor }) => {
  const { screen } = require('electron');
  const all = screen.getAllDisplays(); const d = all[Math.min(Math.max(0, monitor | 0), all.length - 1)];
  if (displayWin && !displayWin.isDestroyed()) displayWin.close();
  displayWin = new BrowserWindow({ x: d.bounds.x, y: d.bounds.y, width: d.bounds.width, height: d.bounds.height, frame: false, fullscreen: all.length > 1, autoHideMenuBar: true, backgroundColor: '#0E2B22', title: 'Müptela — Müşteri Ekranı', webPreferences: { contextIsolation: true, sandbox: true } });
  displayWin.setMenuBarVisibility(false);
  displayWin.loadURL(`http://127.0.0.1:${serverPort}/display.html`);
  displayWin.webContents.on('before-input-event', (ev, i) => { if (i.type === 'keyDown' && i.key === 'Escape') displayWin.close(); });
  displayWin.on('closed', () => { displayWin = null; });
  return { ok: true, multi: all.length > 1 };
});
ipcMain.handle('display:close', () => { if (displayWin && !displayWin.isDestroyed()) displayWin.close(); displayWin = null; return true; });
ipcMain.handle('display:isOpen', () => !!(displayWin && !displayWin.isDestroyed()));

ipcMain.handle('app:autostart', (_e, on) => { if (process.platform !== 'win32' && process.platform !== 'darwin') return false; if (typeof on === 'boolean') app.setLoginItemSettings({ openAtLogin: on, path: process.execPath, args: [] }); return app.getLoginItemSettings().openAtLogin; });
ipcMain.handle('file:save', async (_e, { name, text }) => {
  const r = await dialog.showSaveDialog(win, { title: 'Kaydet', defaultPath: name });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, text, 'utf8');
  return { ok: true, path: r.filePath };
});

ipcMain.handle('net:webhook', async (_e, { url, secret, body }) => postJson(url, secret ? { 'X-Muptela-Secret': String(secret) } : {}, JSON.stringify(body || {}), 8000));

// Yapay zekâ: Anthropic Messages API (anahtar kullanıcının kendi anahtarıdır, yalnızca bu istekte kullanılır)
ipcMain.handle('ai:ask', async (_e, { key, model, system, messages }) => {
  if (!key) return { ok: false, error: 'API anahtarı girilmemiş (Ayarlar › Yapay Zeka).' };
  const r = await postJson('https://api.anthropic.com/v1/messages', { 'x-api-key': String(key), 'anthropic-version': '2023-06-01' }, JSON.stringify({ model: model || 'claude-sonnet-5-5', max_tokens: 1200, system: String(system || '').slice(0, 30000), messages: (messages || []).slice(-12) }), 60000);
  if (r.error) return { ok: false, error: r.error };
  try {
    const j = JSON.parse(r.body);
    if (!r.ok) return { ok: false, error: (j.error && j.error.message) || ('Hata ' + r.status) };
    return { ok: true, text: (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n') };
  } catch { return { ok: false, error: 'Yanıt okunamadı.' }; }
});

app.on('second-instance', () => { showWin(); });

app.whenReady().then(async () => {
  await new Promise((resolve, reject) => {
    const srv = http.createServer(makeHandler(false));
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { serverPort = srv.address().port; resolve(); });
  });
  createWindow(); initUpdater(); makeTray();
  try { powerSaveBlocker.start('prevent-app-suspension'); } catch { /* yok say */ } // bilgisayar uykuya geçmesin, fişler/siparişler kesilmesin
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && quitting) app.quit(); });

// ---------- Veri dosyası ----------
ipcMain.handle('app:openExternal', (_e, url) => { try { const u = new URL(String(url)); if (u.protocol !== 'https:') return false; require('electron').shell.openExternal(u.href); return true; } catch { return false; } });
ipcMain.handle('app:info', () => ({ version: app.getVersion(), dataFile: dataFile(), platform: process.platform }));

ipcMain.handle('data:load', () => {
  try {
    const f = dataFile();
    if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, 'utf8'));
    const bak = f + '.bak';
    if (fs.existsSync(bak)) return JSON.parse(fs.readFileSync(bak, 'utf8'));
  } catch (e) { console.error('veri okunamadı', e); }
  return null;
});

ipcMain.handle('data:save', (_e, data) => {
  const f = dataFile();
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const tmp = f + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(data), 'utf8');
    if (fs.existsSync(f)) { try { fs.copyFileSync(f, f + '.bak'); } catch { /* yok say */ } }
    fs.renameSync(tmp, f);
    return { ok: true };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});

ipcMain.handle('data:export', async (_e, data) => {
  const r = await dialog.showSaveDialog(win, { title: 'Yedeği kaydet', defaultPath: `muptela-pos-yedek-${new Date().toISOString().slice(0, 10)}.json`, filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePath) return { ok: false };
  fs.writeFileSync(r.filePath, JSON.stringify(data, null, 2), 'utf8');
  return { ok: true, path: r.filePath };
});

ipcMain.handle('data:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Yedeği seç', properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled || !r.filePaths[0]) return { ok: false };
  try { return { ok: true, data: JSON.parse(fs.readFileSync(r.filePaths[0], 'utf8')) }; } catch (e) { return { ok: false, error: 'Dosya okunamadı.' }; }
});

ipcMain.handle('app:fullscreen', () => { if (win) win.setFullScreen(!win.isFullScreen()); });
ipcMain.handle('app:quit', () => { app.quit(); });

// ---------- Yazıcılar ----------
ipcMain.handle('printers:list', async () => {
  try {
    const list = await win.webContents.getPrintersAsync();
    return list.map((p) => ({ name: p.name, displayName: p.displayName || p.name, isDefault: !!p.isDefault, status: p.status }));
  } catch (e) { return []; }
});

// HTML fişi Windows yazıcısına gönderir. silent=false ise Windows'un yazdırma penceresi açılır.
ipcMain.handle('print:html', (_e, o) => new Promise((resolve) => {
  const { html, deviceName, widthMm = 80, copies = 1, silent = true } = o || {};
  const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true } });
  let done = false;
  const finish = (r) => { if (done) return; done = true; try { w.destroy(); } catch { /* yok say */ } resolve(r); };
  const timer = setTimeout(() => finish({ ok: false, error: 'Yazıcı zaman aşımı.' }), 30000);
  w.webContents.on('did-fail-load', (_ev, _c, desc) => { clearTimeout(timer); finish({ ok: false, error: desc || 'Sayfa yüklenemedi.' }); });
  w.webContents.on('did-finish-load', () => {
    setTimeout(() => {
      const opts = { silent: !!silent, printBackground: false, copies: Math.max(1, Math.min(5, Number(copies) || 1)), margins: { marginType: 'none' },
        pageSize: { width: Math.round(Number(widthMm) * 1000), height: 3000000 } };
      if (deviceName) opts.deviceName = deviceName;
      w.webContents.print(opts, (success, reason) => { clearTimeout(timer); finish(success ? { ok: true } : { ok: false, error: reason || 'Yazdırılamadı.' }); });
    }, 250);
  });
  w.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(html || '')));
}));

// Ağ (IP) yazıcısına ham ESC/POS verisi gönderir (genelde port 9100).
ipcMain.handle('print:raw', (_e, o) => new Promise((resolve) => {
  const { ip, port = 9100, bytes } = o || {};
  if (!ip || !(Array.isArray(bytes) && bytes.length)) return resolve({ ok: false, error: 'IP adresi veya veri yok.' });
  const s = new netSock.Socket();
  let finished = false;
  const fin = (r) => { if (finished) return; finished = true; try { s.destroy(); } catch { /* yok say */ } resolve(r); };
  s.setTimeout(6000, () => fin({ ok: false, error: 'Yazıcıya bağlanılamadı (zaman aşımı).' }));
  s.on('error', (e) => fin({ ok: false, error: 'Yazıcı hatası: ' + e.message }));
  s.connect(Number(port) || 9100, String(ip), () => { s.write(Buffer.from(bytes), () => { s.end(); setTimeout(() => fin({ ok: true }), 300); }); });
}));

// ---------- Menüyü Müptela Club'dan al (SALT OKUNUR) ----------
// Firebase REST ile giriş yapar, menuCategories / menuItems / tables koleksiyonlarını OKUR. Hiçbir şey yazmaz.
const fsVal = (v) => {
  if (!v) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(fsVal);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fsVal(x)]));
  return null;
};
async function listCol(projectId, col, token) {
  const out = []; let pageToken = '';
  for (let i = 0; i < 20; i++) {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${col}?pageSize=300${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`;
    const r = await fetch(url, { headers: { Authorization: 'Bearer ' + token } });
    if (!r.ok) throw new Error(`${col} okunamadı (${r.status}).`);
    const j = await r.json();
    (j.documents || []).forEach((d) => out.push({ id: d.name.split('/').pop(), ...Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, fsVal(v)])) }));
    if (!j.nextPageToken) break; pageToken = j.nextPageToken;
  }
  return out;
}
const IMG_HOSTS = [/(^|\.)firebasestorage\.googleapis\.com$/, /(^|\.)storage\.googleapis\.com$/, /\.firebasestorage\.app$/, /\.web\.app$/, /\.firebaseapp\.com$/, /\.googleusercontent\.com$/];
ipcMain.handle('cloud:fetchImage', async (_e, url) => {
  try {
    const u = new URL(String(url));
    if (u.protocol !== 'https:' || !IMG_HOSTS.some((r) => r.test(u.hostname))) return { ok: false, error: 'İzin verilmeyen adres.' };
    const r = await fetch(u.toString());
    if (!r.ok) return { ok: false, error: 'HTTP ' + r.status };
    const type = (r.headers.get('content-type') || '').split(';')[0];
    if (!/^image\/(png|jpe?g|webp|gif)$/.test(type)) return { ok: false, error: 'Resim değil.' };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 8 * 1024 * 1024) return { ok: false, error: 'Resim çok büyük.' };
    return { ok: true, dataUrl: `data:${type};base64,${buf.toString('base64')}` };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});
ipcMain.handle('cloud:importMenu', async (_e, o) => {
  try {
    const { apiKey, projectId, email, password } = o || {};
    if (!apiKey || !projectId || !email || !password) return { ok: false, error: 'Tüm alanları doldurun.' };
    const lr = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password, returnSecureToken: true }),
    });
    const lj = await lr.json();
    if (!lr.ok || !lj.idToken) return { ok: false, error: 'Giriş yapılamadı: e-posta/şifre veya API anahtarı hatalı.' };
    const [categories, items, tables] = await Promise.all([listCol(projectId, 'menuCategories', lj.idToken), listCol(projectId, 'menuItems', lj.idToken), listCol(projectId, 'tables', lj.idToken)]);
    return { ok: true, categories, items, tables };
  } catch (e) { return { ok: false, error: String(e && e.message || e) }; }
});
