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
