// Fiş üretimi (HTML şablonu + ESC/POS metin) ve yazıcıya gönderme.
import { esc, tl, dateText, timeText } from './util.js';
import { S, getData, mutate, ticketById, ticketTotal, ticketPaid, ticketRemaining, ticketSub, lineTotal, isKitchenLine, printerById, catById, itemById } from './store.js';
import { printHtml, printRaw, isNative } from './native.js';
import { toast } from './ui.js';

// {{anahtar}}, {{#if anahtar}}...{{/if}}, {{#each liste}}...{{/each}}
export function renderTemplate(tpl, ctx) {
  let out = String(tpl || '').replace(/\{\{#each (\w+)\}\}([\s\S]*?)\{\{\/each\}\}/g, (_, key, inner) =>
    (Array.isArray(ctx[key]) ? ctx[key] : []).map((it) => renderTemplate(inner, { ...ctx, ...it })).join(''));
  out = out.replace(/\{\{#if (\w+)\}\}([\s\S]*?)\{\{\/if\}\}/g, (_, key, inner) => (ctx[key] ? renderTemplate(inner, ctx) : ''));
  return out.replace(/\{\{(\w+)\}\}/g, (_, k) => esc(ctx[k] ?? ''));
}

export function htmlDoc(body, widthMm = 80, o = {}) {
  const w = Number(widthMm) || 80;
  // Yazıcılar kağıdın tamamına basamaz (80 mm kağıtta ~72 mm): içerik bu alana sığdırılır, yoksa sağ taraf kesilir.
  const safe = o.safeMm != null && o.safeMm !== '' ? Number(o.safeMm) : (w >= 80 ? 11 : 8);
  const bw = Math.max(30, w - (Number.isFinite(safe) ? safe : 8)); const side = Number(o.sideMm) || 0; const fs = Number(o.fontPx) || 12; const bot = Number(o.bottomMm) || 0;
  body = (o.header ? o.header : '') + body + (o.footer ? o.footer : '');
  return `<!doctype html><html><head><meta charset="utf-8"><style>
@page{size:${w}mm auto;margin:0}
*{box-sizing:border-box}
body{margin:0;padding:2mm ${2 + side}mm ${2 + bot}mm 2mm;width:${bw}mm;overflow:hidden;word-break:break-word;font-family:Arial,"Segoe UI",sans-serif;font-size:${fs}px;color:#000;line-height:1.25}
.row{display:flex;justify-content:space-between;gap:6px}.row span:first-child{flex:1}
.c{text-align:center}.b{font-weight:700}.big{font-size:15px}.small{font-size:11px}.ind{padding-left:10px}
hr{border:0;border-top:1px dashed #000;margin:4px 0}
</style></head><body>${body}</body></html>`;
}

const optText = (l) => (l.options || []).map((o) => o.choice + (o.extraKurus ? ` (+${(o.extraKurus / 100).toFixed(0)})` : '')).join(', ');

export function receiptVars(t, { change = 0 } = {}) {
  const s = S();
  const rem = ticketRemaining(t);
  return {
    business: s.business, header: s.receiptHeader, footer: s.receiptFooter, address: s.address || '', phone: s.phone || '', taxNo: s.taxNo || '', date: dateText(), time: timeText(),
    totalUsd: s.fx && s.fx.usd > 0 ? '$' + (ticketTotal(t) / 100 / s.fx.usd).toFixed(2) : '', totalEur: s.fx && s.fx.eur > 0 ? '€' + (ticketTotal(t) / 100 / s.fx.eur).toFixed(2) : '',
    ticketNo: t.no, tableName: t.name, staff: t.staff,
    lines: t.lines.map((l) => ({ qty: l.qty, name: l.name, total: tl(lineTotal(l)), price: tl(l.priceKurus + (l.extraKurus || 0)), options: optText(l), note: l.note || '' })),
    subtotal: tl(ticketSub(t)), discount: t.discountKurus ? tl(t.discountKurus) : '', total: tl(ticketTotal(t)),
    payments: t.payments.map((p) => ({ name: p.methodName, amount: tl(p.amountKurus) })), paid: tl(ticketPaid(t)),
    change: change > 0 ? tl(change) : '', remaining: rem > 0 && t.payments.length ? tl(rem) : '',
  };
}

export function kitchenVars(t, lines, station) {
  const s = S();
  return {
    station: station || 'MUTFAK', date: dateText(), time: timeText(), ticketNo: t.no, tableName: t.name, staff: t.staff, note: t.note || '',
    lines: lines.map((l) => ({ qty: l.qty, name: l.name, options: optText(l), note: l.note || '', price: s.kitchenShowPrice ? tl(l.priceKurus) : '' })),
  };
}

// ---- ESC/POS metin (ağ yazıcısı) ----
const CP857 = { 'ç': 0x87, 'ü': 0x81, 'ğ': 0xA7, 'ı': 0x8D, 'ö': 0x94, 'ş': 0x9F, 'Ç': 0x80, 'Ü': 0x9A, 'Ğ': 0xA6, 'İ': 0x98, 'Ö': 0x99, 'Ş': 0x9E };
const enc = (str) => Array.from(String(str).replace(/₺/g, 'TL')).map((ch) => (ch in CP857 ? CP857[ch] : ch.charCodeAt(0) < 128 ? ch.charCodeAt(0) : 0x3F));
const clip = (s, n) => (s.length > n ? s.slice(0, n) : s);

function textLines(kind, v, cols) {
  const L = [];
  const row = (a, b) => { const left = clip(String(a), cols - String(b).length - 1); L.push(left + ' '.repeat(Math.max(1, cols - left.length - String(b).length)) + b); };
  const center = (s) => { const t = clip(String(s), cols); L.push(' '.repeat(Math.floor((cols - t.length) / 2)) + t); };
  const line = () => L.push('-'.repeat(cols));
  if (kind === 'kitchen') {
    center(v.station); line(); row(v.tableName, '#' + v.ticketNo); row(`${v.date} ${v.time}`, v.staff || ''); line();
    v.lines.forEach((l) => { L.push(`${l.qty} x ${l.name}`); if (l.options) L.push('   ' + l.options); if (l.note) L.push('   NOT: ' + l.note); });
    if (v.note) { line(); L.push('SIPARIS NOTU: ' + v.note); }
  } else {
    center(v.business); if (v.header) center(v.header); line();
    row('Tarih', `${v.date} ${v.time}`); row('Hesap', `#${v.ticketNo} ${v.tableName}`); if (v.staff) row('Garson', v.staff); line();
    v.lines.forEach((l) => { row(`${l.qty} x ${l.name}`, l.total); if (l.options) L.push('   ' + l.options); if (l.note) L.push('   Not: ' + l.note); });
    line(); if (v.discount) row('Indirim', '-' + v.discount); row('TOPLAM', v.total);
    v.payments.forEach((p) => row(p.name, p.amount)); if (v.change) row('Para ustu', v.change); if (v.remaining) row('KALAN', v.remaining);
    line(); if (v.footer) center(v.footer);
  }
  return L;
}

export function escposBytes(kind, v, printer) {
  const cols = Number(printer.paperMm) >= 80 ? 42 : 32;
  const b = [0x1B, 0x40, 0x1B, 0x74, Number(printer.codePage ?? 13) & 255];
  textLines(kind, v, cols).forEach((ln) => { b.push(...enc(ln), 0x0A); });
  b.push(0x0A, 0x0A, 0x0A, 0x1D, 0x56, 0x42, 0x00);
  return b;
}

// ---- Gönderim ----
function pickPrinter(id) {
  const d = getData();
  const p = (id && printerById(id)) || null;
  if (p && p.active !== false) return p;
  return d.printers.find((x) => x.active !== false) || null;
}

// Yazıcıya özel görünüm seçenekleri (notları/ek seçenekleri/fiyatı gizle, çalışan adı)
function vp(v, p) {
  const o = { ...v, lines: (v.lines || []).map((l) => ({ ...l })) };
  if (p.hideNotes) { o.note = ''; o.lines.forEach((l) => { l.note = ''; }); }
  if (p.hideOptions) o.lines.forEach((l) => { l.options = ''; });
  if (p.hidePrice) { o.lines.forEach((l) => { l.price = ''; l.total = ''; }); }
  if (p.showStaff === false) o.staff = '';
  return o;
}
async function send(printer, kind, vars0, tpl) {
  const s = S(); const vars = vp(vars0, printer); const htmlBody = renderTemplate(tpl, vars);
  if (printer.type === 'network') return printRaw({ ip: printer.ip, port: printer.port || 9100, bytes: escposBytes(kind, vars, printer) });
  return printHtml({ html: htmlDoc(htmlBody, printer.paperMm || s.receiptWidthMm, { safeMm: printer.safeMm, sideMm: printer.sideMm, fontPx: printer.fontPx, bottomMm: printer.bottomMm, header: printer.headerHtml, footer: printer.footerHtml }), deviceName: printer.deviceName || '', widthMm: printer.paperMm || s.receiptWidthMm, copies: printer.copies || 1, silent: kind === 'kitchen' ? true : !s.askBeforePrint });
}

export async function printReceipt(t, opts = {}) {
  const s = S();
  const p = pickPrinter(opts.printerId || s.receiptPrinterId);
  if (!p) return { ok: false, error: 'Fiş yazıcısı tanımlı değil. Ayarlar > Yazıcılar bölümünden ekleyin.' };
  const v = receiptVars(t, opts);
  return send(p, 'receipt', v, s.receiptTemplate);
}

// Mutfak/bar fişi: yalnızca henüz gönderilmemiş satırlar, kategoriye atanmış yazıcıya göre gruplanır.
const recentKitchen = new Map(); // yazıcı+satır imzası -> zaman (5 sn içinde aynı fiş tekrar basılmaz)
const lastJob = new Map();       // yazıcı -> son iş zamanı (işler arası en az 500 ms)
const gap = async (pid) => { const w = (lastJob.get(pid) || 0) + 500 - Date.now(); if (w > 0) await new Promise((r) => setTimeout(r, w)); lastJob.set(pid, Date.now()); };

export async function printKitchenNew(t, opts = {}) {
  const s = S(); const d = getData();
  const fresh = t.lines.filter((l) => isKitchenLine(t, l) && l.qty > (opts.all ? 0 : l.sentQty || 0))
    .map((l) => ({ ...l, qty: opts.all ? l.qty : l.qty - (l.sentQty || 0) }));
  if (!fresh.length) return { ok: true, sent: [], errors: [] };
  if (!d.printers.some((p) => p.active !== false)) return { ok: true, sent: fresh.map((l) => l.lid), errors: [], noPrinter: true };
  const groups = new Map();
  for (const l of fresh) {
    const it = itemById(l.itemId); const c = it ? catById(it.categoryId) : null;
    const p = pickPrinter((c && c.printerId) || s.defaultKitchenPrinterId);
    if (!p) continue;
    if (!groups.has(p.id)) groups.set(p.id, { p, lines: [] });
    groups.get(p.id).lines.push(l);
  }
  const sent = []; const errors = [];
  for (const { p, lines } of groups.values()) {
    const v = kitchenVars(t, lines, s.business ? String(s.business).toLocaleUpperCase('tr') : 'MUTFAK');
    const key = opts.all ? '' : p.id + '|' + t.id + '|' + lines.map((l) => l.lid + ':' + (l.sentQty || 0) + ':' + l.qty).join(',');
    if (key) { for (const [k, at] of recentKitchen) if (Date.now() - at > 5000) recentKitchen.delete(k); if (recentKitchen.has(key)) { sent.push(...lines.map((l) => l.lid)); continue; } }
    await gap(p.id);
    const r = await send(p, 'kitchen', v, s.kitchenTemplate);
    if (r && r.ok && key) recentKitchen.set(key, Date.now());
    if (r && r.ok) sent.push(...lines.map((l) => l.lid)); else errors.push(`${p.name}: ${(r && r.error) || 'hata'}`);
  }
  return { ok: !errors.length, sent, errors };
}

export async function testPrint(printer) {
  const s = S();
  const v = { business: s.business, header: 'YAZICI TESTİ', footer: 'Yazıcı çalışıyor ✓', date: dateText(), time: timeText(), ticketNo: 0, tableName: 'Test', staff: s.staffName, lines: [{ qty: 1, name: 'Deneme ürünü', total: tl(12500), options: 'Türkçe: ğüşiöçİĞÜŞÖÇ', note: '' }], subtotal: tl(12500), discount: '', total: tl(12500), payments: [], paid: '', change: '', remaining: '' };
  return send(printer, 'receipt', v, s.receiptTemplate);
}

export const previewHtml = (tpl, vars, widthMm) => htmlDoc(renderTemplate(tpl, vars), widthMm);
export const sampleReceiptVars = () => ({
  business: S().business, header: S().receiptHeader, footer: S().receiptFooter, date: dateText(), time: timeText(), ticketNo: 14, tableName: 'Çim Bahçe 1', staff: S().staffName,
  lines: [{ qty: 1, name: 'Türk Kahvesi Fincan', total: tl(10000), options: 'Orta', note: '' }, { qty: 2, name: 'Çay', total: tl(8000), options: '', note: 'Demli' }, { qty: 1, name: 'San Sebastian Cheesecake', total: tl(29000), options: '', note: '' }],
  subtotal: tl(47000), discount: tl(2000), total: tl(45000), payments: [{ name: 'Nakit', amount: tl(50000) }], paid: tl(50000), change: tl(5000), remaining: '',
  station: 'MUTFAK', note: 'Acele lütfen',
});

// Henüz gönderilmemiş satırları ilgili yazıcılara yollar ve gönderildi olarak işaretler.
const inflight = new Set(); // aynı hesap için çift gönderimi önler
export async function sendKitchen(id) {
  const t = ticketById(id);
  if (!t) return { ok: true, sent: [], errors: [] };
  if (inflight.has(id)) return { ok: true, sent: [], errors: [], busy: true };
  inflight.add(id);
  const requested = new Map(t.lines.map((l) => [l.lid, l.qty]));
  { const fresh = t.lines.filter((l) => isKitchenLine(t, l) && l.qty > (l.sentQty || 0)); if (fresh.length && !(t.tgo && t.tgo.fromCloud)) import('./bildirim.js').then((m) => m.emit('siparis_onay', `Yeni sipariş: ${t.name}`, fresh.map((l) => `${l.qty - (l.sentQty || 0)}× ${l.name}`).join(', '), t.id + ':' + fresh.map((l) => l.lid + l.qty).join(','))).catch(() => {}); }
  let r; try { r = await printKitchenNew(t); } finally { inflight.delete(id); }
  if (r.sent && r.sent.length) mutate((d) => {
    const x = d.tickets.find((k) => k.id === id);
    if (!x) return;
    d.prn ||= {};
    for (const l of x.lines) {
      if (!r.sent.includes(l.lid)) continue;
      // Yazıcı yanıtını beklerken artırılan miktar bir sonraki fişe kalır.
      const printed = Math.min(l.qty, requested.get(l.lid));
      l.sentQty = Math.max(l.sentQty || 0, printed);
      d.prn[l.lid] = Math.max(d.prn[l.lid] || 0, printed);
    }
  }, { silent: true });
  return r;
}

// Başka cihazdan (telefon, web POS, ikinci kasa) verilen siparişleri bu cihazın yazıcısından çıkarır.
// "prn": bu cihazda yazdırılmış adet kaydı. Uzaktan gelen satırın sentQty'si > prn ise fark yazdırılır.
let rBusy = false; let rFailAt = 0; let rToastAt = 0;
export async function printRemote() {
  if (!isNative || rBusy) return;
  const s = S(); if (s.printRemote === false) return;
  const d0 = getData(); if (!d0.printers || !d0.printers.some((p) => p.active !== false)) return;
  if (!d0.prnInit) { // ilk kurulum: mevcut satırlar yazılmış sayılır (eski siparişler yeniden çıkmasın)
    mutate((x) => { x.prn = {}; x.tickets.forEach((t) => t.lines.forEach((l) => { x.prn[l.lid] = Math.min(l.sentQty || 0, l.qty); })); x.prnInit = 1; }, { silent: true });
    return;
  }
  if (Date.now() - rFailAt < 20000) return;
  rBusy = true;
  try {
    const recent = Date.now() - 600000;
    for (const t of getData().tickets) {
      if (inflight.has(t.id)) continue;
      if (t.status !== 'open' && !(t.closedAt && t.closedAt > recent)) continue;
      const prn = getData().prn || {}; const target = {};
      const lines = t.lines.filter((l) => isKitchenLine(t, l)).map((l) => { const want = Math.min(l.sentQty || 0, l.qty); const need = want - (prn[l.lid] || 0); target[l.lid] = want; return { ...l, qty: need }; }).filter((l) => l.qty > 0);
      if (!lines.length) continue;
      inflight.add(t.id);
      let r; try { r = await printKitchenNew({ ...t, lines }, { all: true }); } finally { inflight.delete(t.id); }
      if (r.sent && r.sent.length) mutate((x) => { x.prn ||= {}; r.sent.forEach((lid) => { x.prn[lid] = target[lid]; }); }, { silent: true });
      if (r.errors && r.errors.length) { rFailAt = Date.now(); if (Date.now() - rToastAt > 60000) { rToastAt = Date.now(); toast('Gelen sipariş yazdırılamadı: ' + r.errors.join('; '), 'err'); } break; }
    }
    // temizlik: artık var olmayan satırların kayıtları silinir
    const live = new Set(); getData().tickets.forEach((t) => t.lines.forEach((l) => live.add(l.lid)));
    const pr = getData().prn || {}; if (Object.keys(pr).some((k) => !live.has(k))) mutate((x) => { Object.keys(x.prn).forEach((k) => { if (!live.has(k)) delete x.prn[k]; }); }, { silent: true });
  } catch (e) { rFailAt = Date.now(); } finally { rBusy = false; }
}
