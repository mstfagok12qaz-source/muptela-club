// Electron köprüsü (window.posNative). Tarayıcıda (test) yedek davranışlar kullanılır.
const N = window.posNative;
export const isNative = !!(N && N.isNative);
const LS = 'muptela_pos_data_v1';

export async function loadData() {
  if (isNative) return N.load();
  try { return JSON.parse(localStorage.getItem(LS) || 'null'); } catch { return null; }
}
export async function saveData(data) {
  if (isNative) return N.save(data);
  try { localStorage.setItem(LS, JSON.stringify(data)); return { ok: true }; } catch (e) { return { ok: false, error: String(e) }; }
}
export async function updStatus() { return isNative && N.updStatus ? N.updStatus() : null; }
export async function updCheck() { return isNative && N.updCheck ? N.updCheck() : null; }
export async function appInfo() { return isNative ? N.info() : { version: 'tarayıcı-test', dataFile: '(tarayıcı)', platform: 'web' }; }
export async function listPrinters() {
  if (isNative) return N.printers();
  return [{ name: 'Test Fiş Yazıcısı (örnek)', displayName: 'Test Fiş Yazıcısı (örnek)', isDefault: true }, { name: 'Microsoft Print to PDF', displayName: 'Microsoft Print to PDF', isDefault: false }];
}
export async function printHtml(opts) {
  if (isNative) return N.printHtml(opts);
  // Tarayıcıda: yeni pencerede önizleme
  const w = window.open('', '_blank', 'width=420,height=700');
  if (w) { w.document.write(opts.html); w.document.close(); }
  return { ok: !!w, error: w ? '' : 'Pencere açılamadı.' };
}
export async function printRaw(opts) { return isNative ? N.printRaw(opts) : { ok: false, error: 'Ağ yazıcısı yalnızca kurulu programda çalışır.' }; }
export async function fetchImage(url) { return isNative ? N.fetchImage(url) : { ok: false, error: 'Yalnızca kurulu programda.' }; }
export async function importMenu(opts) { return isNative ? N.importMenu(opts) : { ok: false, error: 'Menü alma yalnızca kurulu programda çalışır.' }; }
export async function exportData(data) {
  if (isNative) return N.exportData(data);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  a.download = 'muptela-pos-yedek.json'; a.click();
  return { ok: true };
}
export async function importDataFile() {
  if (isNative) return N.importData();
  return new Promise((resolve) => {
    const i = document.createElement('input'); i.type = 'file'; i.accept = '.json';
    i.onchange = async () => { try { resolve({ ok: true, data: JSON.parse(await i.files[0].text()) }); } catch { resolve({ ok: false, error: 'Dosya okunamadı.' }); } };
    i.click();
  });
}
export const toggleFullscreen = () => (isNative ? N.toggleFullscreen() : document.documentElement.requestFullscreen?.());
export const quitApp = () => (isNative ? N.quit() : window.close());

// ---- Yerel ağ (QR menü, ek ekran, dış sipariş), webhook, yapay zekâ ----
export const lanConfig = (c) => (isNative ? N.lanConfig(c) : Promise.resolve({ ok: false, error: 'Yalnızca kurulu programda.', ips: [], port: c && c.port }));
export const lanGuestIn = () => (isNative ? N.lanGuestIn() : Promise.resolve([]));
export const lanGuestStatus = (m) => (isNative ? N.lanGuestStatus(m) : Promise.resolve(true));
export const lanStatus = () => (isNative ? N.lanStatus() : Promise.resolve({ running: false, port: 0, ips: [], localPort: 0 }));
export const lanOrders = () => (isNative ? N.lanOrders() : Promise.resolve([]));
export const displayList = () => (isNative ? N.displayList() : Promise.resolve([{ index: 0, label: 'Ekran 1 (örnek)' }]));
export const displayOpen = (o) => (isNative ? N.displayOpen(o) : Promise.resolve({ ok: false, error: 'Yalnızca kurulu programda.' }));
export const displayClose = () => (isNative ? N.displayClose() : Promise.resolve(true));
export const displayIsOpen = () => (isNative ? N.displayIsOpen() : Promise.resolve(false));
export async function lanPublish(p) {
  if (isNative) return N.lanPublish(p);
  try { const o = JSON.parse(localStorage.getItem('muptela_lan_snap') || '{}'); localStorage.setItem('muptela_lan_snap', JSON.stringify({ ...o, ...p })); } catch { /* yok say */ }
  return true;
}
export async function saveTextFile(name, text) {
  if (isNative) return N.saveFile({ name, text });
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/html' })); a.download = name; a.click(); return { ok: true };
}
export const sendWebhook = (o) => (isNative ? N.webhook(o) : Promise.resolve({ ok: false, error: 'Yalnızca kurulu programda.' }));
export const aiAsk = (o) => (isNative ? N.aiAsk(o) : Promise.resolve({ ok: false, error: 'Yapay zekâ yalnızca kurulu programda çalışır.' }));

export const autostart = (on) => (isNative && N.autostart ? N.autostart(on) : Promise.resolve(null));
export const lanCourierIn = () => (isNative ? N.lanCourierIn() : Promise.resolve([]));
export const tgoGet = () => (isNative && N.tgoGet ? N.tgoGet() : Promise.resolve(null));
export const tgoSet = (c) => (isNative && N.tgoSet ? N.tgoSet(c) : Promise.resolve(null));
export const tgoTest = () => (isNative && N.tgoTest ? N.tgoTest() : Promise.resolve({ ok: false, error: 'Yalnızca Windows uygulamasında çalışır.' }));
export const tgoStore = (a) => (isNative && N.tgoStore ? N.tgoStore(a) : Promise.resolve({ ok: false, error: 'Yalnızca Windows uygulamasında çalışır.' }));
export const tgoIn = () => (isNative && N.tgoIn ? N.tgoIn() : Promise.resolve([]));
export const tgoAction = (a) => (isNative && N.tgoAction ? N.tgoAction(a) : Promise.resolve({ ok: false, error: 'Yalnızca Windows uygulamasında çalışır.' }));
