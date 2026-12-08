// Müptela POS — Electron ana süreç
// Görevleri: pencere, veri dosyası (yerel kayıt), yazıcılar, menü içe aktarma (salt okunur).
const { app, BrowserWindow, ipcMain, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');
const netSock = require('net');
const http = require('http');

if (!app.requestSingleInstanceLock()) { app.quit(); }

let win = null;
let serverPort = 0;
const APP_DIR = path.join(__dirname, 'app');
const dataFile = () => path.join(app.getPath('userData'), 'pos-data.json');

function createWindow() {
  Menu.setApplicationMenu(null);
  win = new BrowserWindow({
    width: 1366, height: 820, minWidth: 1024, minHeight: 640,
    backgroundColor: '#F4ECD8', title: 'Müptela POS', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.maximize();
  win.loadURL(`http://127.0.0.1:${serverPort}/index.html`);
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // Sorun giderme: F12 / Ctrl+Shift+I geliştirici konsolunu açar
  win.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && (i.key === 'F12' || (i.control && i.shift && i.key.toLowerCase() === 'i'))) win.webContents.toggleDevTools(); });
}

app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(async () => {
  // Ekran dosyaları yalnızca bu bilgisayarın içinden (127.0.0.1) sunulur; dışarıdan erişilemez.
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
  await new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const full = path.normalize(path.join(APP_DIR, rel));
        if (!full.startsWith(APP_DIR)) { res.writeHead(403); return res.end('yasak'); }
        fs.readFile(full, (err, buf) => {
          if (err) { res.writeHead(404); return res.end('bulunamadi'); }
          res.writeHead(200, { 'Content-Type': MIME[path.extname(full).toLowerCase()] || 'application/octet-stream', 'Cache-Control': 'no-store' });
          res.end(buf);
        });
      } catch { res.writeHead(400); res.end('hatali istek'); }
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => { serverPort = srv.address().port; resolve(); });
  });
  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});

app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });

// ---------- Veri dosyası ----------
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
