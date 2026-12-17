// Uber Eats Trendyol Go – Yemek entegrasyonu (ana süreç). Resmi doküman: developers.tgoapps.com
// API anahtarları yalnızca burada (ana süreçte, şifrelenmiş dosyada) tutulur; arayüze ve veri dosyasına yazılmaz.
const https = require('https');
const fs = require('fs');
const path = require('path');

const HOSTS = { prod: 'api.tgoapis.com', stage: 'stageapi.tgoapis.com' };
const POLL_MS = 15000; // doküman limiti: aynı uca 10 sn'de en fazla 50 istek

module.exports = function initTgo({ app, ipcMain, safeStorage, hostOverride }) {
  const file = () => path.join(app.getPath('userData'), 'tgo.json');
  let cfg = { enabled: false, env: 'prod', supplierId: '', storeId: '', executor: '', autoAccept: true, prepMin: 20, apiKey: '', apiSecret: '', bulut: false, seen: [], cancelSeen: [] };
  let queue = []; let timer = null; let st = { ok: null, lastAt: 0, error: '' }; let busy = false;

  const enc = (s) => { if (!s) return ''; try { if (safeStorage && safeStorage.isEncryptionAvailable()) return 'e:' + safeStorage.encryptString(s).toString('base64'); } catch { /* düz */ } return 'p:' + Buffer.from(s).toString('base64'); };
  const dec = (s) => { if (!s) return ''; try { if (s.startsWith('e:')) return safeStorage.decryptString(Buffer.from(s.slice(2), 'base64')); if (s.startsWith('p:')) return Buffer.from(s.slice(2), 'base64').toString(); } catch { /* bozuk */ } return ''; };
  function load() { try { const j = JSON.parse(fs.readFileSync(file(), 'utf8')); cfg = { ...cfg, ...j, apiKey: dec(j.apiKey), apiSecret: dec(j.apiSecret) }; } catch { /* ilk kurulum */ } }
  function save() { try { fs.writeFileSync(file(), JSON.stringify({ ...cfg, apiKey: enc(cfg.apiKey), apiSecret: enc(cfg.apiSecret), seen: cfg.seen.slice(-3000), cancelSeen: cfg.cancelSeen.slice(-3000) })); } catch { /* yazılamadı */ } }

  const ready = () => cfg.supplierId && cfg.apiKey && cfg.apiSecret && cfg.executor;
  function call(method, pathname, query, body, area) {
    return new Promise((resolve) => {
      const host = hostOverride || HOSTS[cfg.env === 'stage' ? 'stage' : 'prod'];
      const qs = query ? '?' + Object.entries(query).filter(([, v]) => v !== '' && v != null).map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&') : '';
      const data = body ? JSON.stringify(body) : null;
      const opt = { host: hostOverride ? '127.0.0.1' : host, port: hostOverride ? Number(String(hostOverride).split(':')[1] || 443) : 443, method, path: '/integrator/' + (area || 'order') + '/meal/suppliers/' + encodeURIComponent(cfg.supplierId) + pathname + qs, rejectUnauthorized: !hostOverride, timeout: 12000,
        headers: { Authorization: 'Basic ' + Buffer.from(cfg.apiKey + ':' + cfg.apiSecret).toString('base64'), 'User-Agent': cfg.supplierId + ' - SelfIntegration', 'x-agentname': 'SelfIntegration', 'x-executor-user': cfg.executor, Accept: 'application/json', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } };
      const r = https.request(opt, (res) => { let b = ''; res.on('data', (c) => { b += c; if (b.length > 8e6) r.destroy(); }); res.on('end', () => { let j = null; try { j = b ? JSON.parse(b) : null; } catch { /* json değil */ } resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, json: j, text: j ? '' : b.slice(0, 200) }); }); });
      r.on('timeout', () => r.destroy(new Error('zaman aşımı'))); r.on('error', (e) => resolve({ ok: false, status: 0, error: e.message }));
      if (data) r.write(data); r.end();
    });
  }
  const errText = (r) => r.error || (r.status === 401 ? '401: Satıcı ID / API Key / API Secret hatalı' : r.status === 403 ? '403: User-Agent ya da paket bu satıcıya ait değil' : r.status === 429 ? '429: çok sık istek' : r.status === 503 ? '503: (test ortamı için IP yetkisi gerekir)' : 'HTTP ' + r.status + ' ' + ((r.json && (r.json.message || r.json.exception)) || r.text || ''));

  async function poll() {
    if (busy || !cfg.enabled || cfg.bulut || !ready()) return; busy = true; // bulut çekme açıkken kasa çekmez (çift kabul olmasın)
    try {
      const r = await call('GET', '/packages', { storeId: cfg.storeId, packageStatuses: 'Created,Cancelled', packageModificationStartDate: Date.now() - 6 * 3600 * 1000, page: 0, size: 50 });
      st = { ok: r.ok, lastAt: Date.now(), error: r.ok ? '' : errText(r) };
      if (!r.ok || !r.json || !Array.isArray(r.json.content)) return;
      for (const p of r.json.content) {
        if (!p || !p.id) continue;
        if (p.packageStatus === 'Cancelled') { if (!cfg.cancelSeen.includes(p.id) && cfg.seen.includes(p.id)) { cfg.cancelSeen.push(p.id); queue.push({ type: 'cancel', pkg: p }); } continue; }
        if (p.packageStatus !== 'Created' || cfg.seen.includes(p.id)) continue;
        let accepted = false, acceptError = '';
        if (cfg.autoAccept) { const a = await call('PUT', '/packages/picked', null, { packageId: p.id, preparationTime: Math.max(1, +cfg.prepMin || 20) }); accepted = a.ok; if (!a.ok) acceptError = errText(a); }
        cfg.seen.push(p.id); queue.push({ type: 'order', pkg: p, accepted, acceptError });
      }
      save();
    } catch (e) { st = { ok: false, lastAt: Date.now(), error: String(e.message || e) }; } finally { busy = false; }
  }
  function restart() { clearInterval(timer); timer = null; if (cfg.enabled && ready()) { timer = setInterval(poll, POLL_MS); setTimeout(poll, 800); } }

  load(); restart();
  const pub = () => ({ enabled: cfg.enabled, env: cfg.env, supplierId: cfg.supplierId, storeId: cfg.storeId, executor: cfg.executor, autoAccept: cfg.autoAccept, prepMin: cfg.prepMin, bulut: !!cfg.bulut, hasKey: !!cfg.apiKey, hasSecret: !!cfg.apiSecret, status: st });
  ipcMain.handle('tgo:get', () => pub());
  ipcMain.handle('tgo:set', (_e, c) => {
    c = c || {};
    for (const k of ['supplierId', 'storeId', 'executor']) if (typeof c[k] === 'string') cfg[k] = c[k].trim();
    if (c.env === 'prod' || c.env === 'stage') cfg.env = c.env;
    if (typeof c.enabled === 'boolean') cfg.enabled = c.enabled;
    if (typeof c.autoAccept === 'boolean') cfg.autoAccept = c.autoAccept;
    if (typeof c.bulut === 'boolean') cfg.bulut = c.bulut;
    if (c.prepMin != null) cfg.prepMin = Math.min(120, Math.max(1, parseInt(c.prepMin, 10) || 20));
    if (typeof c.apiKey === 'string' && c.apiKey.trim()) cfg.apiKey = c.apiKey.trim();
    if (typeof c.apiSecret === 'string' && c.apiSecret.trim()) cfg.apiSecret = c.apiSecret.trim();
    save(); restart(); return pub();
  });
  ipcMain.handle('tgo:test', async () => { if (!ready()) return { ok: false, error: 'Satıcı ID, API Key, API Secret ve e-posta alanlarını doldurun.' }; const r = await call('GET', '/packages', { storeId: cfg.storeId, page: 0, size: 1 }); st = { ok: r.ok, lastAt: Date.now(), error: r.ok ? '' : errText(r) }; return r.ok ? { ok: true, total: r.json && r.json.totalCount } : { ok: false, error: errText(r) }; });
  ipcMain.handle('tgo:store', async (_e, a) => {
    if (!ready()) return { ok: false, error: 'Önce Satıcı ID, API Key, API Secret ve e-posta kaydedin.' };
    a = a || {};
    if (a.action === 'list') { const r = await call('GET', '/stores', null, null, 'store'); return r.ok ? { ok: true, stores: r.json } : { ok: false, error: errText(r) }; }
    if (!cfg.storeId) return { ok: false, error: 'Restoran / Şube ID alanını doldurun (boş bırakılırsa mağaza açılıp kapatılamaz).' };
    const status = a.open ? 'OPEN' : 'CLOSED';
    const r = await call('PUT', '/stores/' + encodeURIComponent(cfg.storeId) + '/status', null, { status }, 'store');
    return r.ok ? { ok: true, status } : { ok: false, error: errText(r) };
  });
  ipcMain.handle('tgo:in', () => { const o = queue; queue = []; return o; });
  ipcMain.handle('tgo:action', async (_e, a) => {
    if (!ready() || !a || !a.packageId) return { ok: false, error: 'Bağlantı kurulu değil' };
    const id = String(a.packageId); const now = { actualDate: Date.now() - 1000 }; let r;
    if (a.action === 'accept') r = await call('PUT', '/packages/picked', null, { packageId: id, preparationTime: Math.max(1, +a.prepMin || +cfg.prepMin || 20) });
    else if (a.action === 'ready') r = await call('PUT', '/packages/invoiced', null, { packageId: id, ...now });
    else if (a.action === 'shipped') r = await call('PUT', '/packages/' + encodeURIComponent(id) + '/manual-shipped', null, now);
    else if (a.action === 'delivered') r = await call('PUT', '/packages/' + encodeURIComponent(id) + '/manual-delivered', null, now);
    else if (a.action === 'cancel') r = await call('PUT', '/packages/unsupplied', null, { packageId: id, itemIdList: (a.itemIds || []).map(String), reasonId: [621, 622, 623, 624, 626, 627].includes(+a.reasonId) ? +a.reasonId : 623 });
    else return { ok: false, error: 'Bilinmeyen işlem' };
    return r.ok ? { ok: true } : { ok: false, error: errText(r), status: r.status };
  });
};
