// Muhasebe özeti (Club ile ortak veri): Günlük, Alım-Satım, Aylık, Yıllık, Gelir-Gider ve Ayar.
// Hesaplar Club ile aynı kodla yapılır (acctlib.js = Club'ın acct.js dosyası).
import { h, tl, parseTL } from './util.js';
import { toast } from './ui.js';
import { cloudOn, cloudGet, cloudList, cloudQuery, cloudCommit, cloudStaffInfo } from './cloud.js';
import { can2 } from './auth.js';
import { auditOp } from './stok.js';
import {
  mergeCfg, withPayrollFixed, buildPeriod, cashDay, cashPeriod, breakEvenMonthly, targetGrossMonthly, breakdown, groupMonths, toCsv, kurusToTL,
  addDays, dim, monthRange, yearRange, prevMonthStart, MONTHS, dayShort, trDayName, LEDGER_KINDS,
} from './acctlib.js';

const num = (n) => Number(n || 0).toLocaleString('tr-TR');
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const errMsg = (e) => { const m = (e && e.message) || 'Hata'; return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.' : m; };
const role = () => (cloudStaffInfo() || {}).role || '';
const isOwner = () => role() === 'owner';
const canReports = () => role() !== 'manager'; // Club: müdür aylık / yıllık raporu görmez
const canEditCfg = () => ['admin', 'manager'].includes(role());
const minDate = () => (isOwner() ? null : prevMonthStart(todayStr()));
const pct = (x) => '%' + (x * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const field = (l, i) => h('label', { class: 'field' }, h('span', null, l), i);
const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: String(val) === String(v) }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };

// ---- grafikler (bağımlılıksız SVG) ----
const compact = (k) => { const v = (k || 0) / 100; const a = Math.abs(v); if (a >= 1e6) return (v / 1e6).toLocaleString('tr-TR', { maximumFractionDigits: 1 }) + ' mn'; if (a >= 1e3) return Math.round(v / 1e3).toLocaleString('tr-TR') + ' bin'; return Math.round(v).toLocaleString('tr-TR'); };
function chartScale(vals, extra, W, H, L, T, B) {
  const all = [...vals, ...extra, 0]; let max = Math.max(...all); let min = Math.min(...all); if (max === min) max = min + 100;
  const span = max - min; const step = Math.pow(10, Math.floor(Math.log10(span / 4))); const nice = [1, 2, 2.5, 5, 10].map((m) => m * step).find((s) => span / s <= 5) || step * 10;
  max = Math.ceil(max / nice) * nice; min = Math.floor(min / nice) * nice; const ticks = []; for (let v = min; v <= max + 1e-6; v += nice) ticks.push(v);
  return { ticks, y: (v) => T + (1 - (v - min) / (max - min)) * (H - T - B) };
}
function barChart(data, line, lineLabel) {
  const W = 640; const H = 210; const L = 46; const R = 8; const T = 10; const B = 26; const sc = chartScale(data.map((d) => d.v), line ? [line] : [], W, H, L, T, B);
  const n = Math.max(1, data.length); const slot = (W - L - R) / n; const bw = Math.max(2, Math.min(26, slot - 3)); const every = Math.ceil(n / 16);
  const axes = sc.ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${sc.y(t)}" y2="${sc.y(t)}" stroke="${t === 0 ? '#999' : '#e5e5e5'}"/><text x="${L - 6}" y="${sc.y(t) + 4}" text-anchor="end" font-size="10" fill="#777">${compact(t)}</text>`).join('');
  const bars = data.map((d, i) => { const cx = L + slot * i + slot / 2; const y0 = sc.y(0); const y1 = sc.y(d.v);
    return `<rect x="${cx - bw / 2}" y="${Math.min(y0, y1)}" width="${bw}" height="${Math.max(1, Math.abs(y0 - y1))}" rx="2" fill="${d.v < 0 ? '#b3402a' : '#3a5a8c'}"><title>${d.l}: ${tl(d.v)}</title></rect>${i % every === 0 ? `<text x="${cx}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#777">${d.l}</text>` : ''}`; }).join('');
  const ln = line ? `<line x1="${L}" x2="${W - R}" y1="${sc.y(line)}" y2="${sc.y(line)}" stroke="#c07a1f" stroke-dasharray="4 3"/><text x="${W - R}" y="${sc.y(line) - 4}" text-anchor="end" font-size="10" fill="#c07a1f">${lineLabel || ''}</text>` : '';
  return h('div', { html: `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img">${axes}${bars}${ln}</svg>` });
}
function lineChart(points) {
  const W = 640; const H = 210; const L = 46; const R = 8; const T = 10; const B = 26; const sc = chartScale(points.map((p) => p.v), [], W, H, L, T, B); const n = Math.max(2, points.length); const x = (i) => L + ((W - L - R) * i) / (n - 1); const every = Math.ceil(n / 16);
  const axes = sc.ticks.map((t) => `<line x1="${L}" x2="${W - R}" y1="${sc.y(t)}" y2="${sc.y(t)}" stroke="${t === 0 ? '#999' : '#e5e5e5'}"/><text x="${L - 6}" y="${sc.y(t) + 4}" text-anchor="end" font-size="10" fill="#777">${compact(t)}</text>`).join('');
  const d = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${sc.y(p.v).toFixed(1)}`).join(' ');
  const dots = points.map((p, i) => `<circle cx="${x(i)}" cy="${sc.y(p.v)}" r="2.6" fill="#3a5a8c"><title>${p.l}: ${tl(p.v)}</title></circle>${i % every === 0 ? `<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#777">${p.l}</text>` : ''}`).join('');
  return h('div', { html: `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto" role="img">${axes}<path d="${d}" stroke="#3a5a8c" stroke-width="2" fill="none"/>${dots}</svg>` });
}
function hbars(rows) {
  const max = Math.max(1, ...rows.map((r) => r.v)); const tot = rows.reduce((a, r) => a + r.v, 0) || 1;
  return h('div', null, rows.map((r) => h('div', { style: { display: 'grid', gridTemplateColumns: '170px 1fr 130px', gap: '8px', alignItems: 'center', margin: '4px 0', fontSize: '14px' } }, h('span', null, r.l),
    h('span', { style: { background: '#eee', borderRadius: '9px', height: '10px', overflow: 'hidden' } }, h('i', { style: { display: 'block', height: '100%', width: (r.v / max) * 100 + '%', background: '#3a5a8c' } })), h('span', { style: { textAlign: 'right' } }, `${tl(r.v)} `, h('small', null, '%' + Math.round((r.v / tot) * 100))))));
}
const kpi = (v, l, neg) => h('div', { class: 'stat', style: { background: neg ? '#b3402a' : '#3a5a8c' } }, h('b', { style: { fontSize: '19px' } }, v), h('small', null, l));
const panel = (title, ...kids) => h('div', { class: 'card', style: { margin: '10px 0' } }, title ? h('b', null, title) : null, ...kids);
const tbl = (head, rows, cls) => h('div', { style: { overflowX: 'auto' } }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, head.map((x) => h('th', null, x)))), h('tbody', null, rows.map((r) => h('tr', { style: r.off ? { opacity: 0.5 } : null }, r.cells.map((c, i) => h('td', { style: r.neg && r.neg.includes(i) ? { color: '#b3402a' } : null }, c)))))));

// ---- veri ----
const O = { tab: 'gun', day: todayStr(), ym: todayStr().slice(0, 7), year: Number(todayStr().slice(0, 4)), mode: 'ay', cache: new Map(), cfgRaw: null, emps: null, settingsDoc: null, err: '', loadingCfg: false };
let root = null;
async function ensureCfg() { if (O.cfgRaw || O.loadingCfg) return; O.loadingCfg = true; try { const [s, e] = await Promise.all([cloudGet('acctSettings/main').catch(() => null), cloudList('employees').catch(() => [])]); O.settingsDoc = s; O.emps = e; O.cfgRaw = mergeCfg(s); } catch (e) { O.err = errMsg(e); } O.loadingCfg = false; paint(); }
const cfg = () => withPayrollFixed(O.cfgRaw, O.emps || []);
const range = (a, b) => [['date', 'GREATER_THAN_OR_EQUAL', a], ['date', 'LESS_THAN_OR_EQUAL', b]];
function useRange(from0, to) {
  const lim = minDate(); const from = lim && from0 < lim ? lim : from0; const key = from + '|' + to; const c = O.cache.get(key);
  if (c) return c.__loading ? null : c;
  O.cache.set(key, { __loading: true });
  (async () => {
    try {
      const tryQ = (col) => cloudQuery(col, range(from, to)).catch((e) => { if (col === 'acctLedger') return []; throw e; });
      const [d, e, w, ld, sd, l] = await Promise.all(['acctDays', 'acctExpenses', 'acctSales', 'acctLedgerDays', 'acctStaffDays', 'acctLedger'].map(tryQ));
      const ledger = ld.flatMap((x) => ['toptanci', 'vadeli', 'cari'].map((k) => ({ date: x.date, kind: k, amountKurus: x[k] || 0 })));
      w.forEach((x) => ledger.push({ date: x.date, kind: 'cafe', amountKurus: x.amountKurus || 0 }));
      sd.forEach((x) => ledger.push({ date: x.date, kind: 'pAvans', amountKurus: x.avans || 0 }, { date: x.date, kind: 'pMaas', amountKurus: x.maas || 0 }));
      O.cache.set(key, { days: d, expenses: e, sales: w, ledger, entries: l, from, to });
    } catch (er) { O.cache.set(key, { err: errMsg(er), days: [], expenses: [], sales: [], ledger: [], entries: [] }); }
    paint();
  })();
  return null;
}
const monthIn = (ymv, onch) => { const i = h('input', { type: 'month', class: 'inp', value: ymv, max: todayStr().slice(0, 7), style: { width: '170px' } }); const lim = minDate(); if (lim) i.min = lim.slice(0, 7); i.addEventListener('change', () => { if (i.value) onch(i.value); }); return i; };
const errBox = (r) => (r && r.err ? h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, r.err)) : null);

// ---- Günlük ----
function viewDay() {
  const today = todayStr(); const day = O.day; const from = addDays(day, -13); const r = useRange(from, day); if (!r) return h('div', { class: 'hint' }, 'Yükleniyor…');
  const c = cfg(); const period = buildPeriod({ from, to: day, days: r.days, expenses: r.expenses, sales: r.sales, ledger: r.ledger, cfg: c, today }); const cur = period.rows.find((x) => x.date === day);
  const dayLedger = r.ledger.filter((x) => x.date === day); const devir = (r.days.find((x) => x.date === addDays(day, -1)) || {}).birakilan || 0; const rec = r.days.find((x) => x.date === day);
  const cd = rec || dayLedger.length ? cashDay(rec, dayLedger, devir) : null; const dif = (x) => (x === 0 ? 'Tutuyor' : x > 0 ? `Fazla ${tl(x)}` : `Açık ${tl(-x)}`);
  const cardShare = period.total.gross ? period.total.card / period.total.gross : 0.7; const beDay = Math.round(breakEvenMonthly(c, cardShare) / dim(day.slice(0, 7)));
  const di = h('input', { type: 'date', class: 'inp', value: day, max: today, style: { width: '180px' } }); if (minDate()) di.min = minDate(); di.addEventListener('change', () => { if (di.value) { O.day = di.value; paint(); } });
  const ent = r.entries.filter((x) => x.date === day); const sal = r.sales.filter((x) => x.date === day); const exp = r.expenses.filter((x) => x.date === day);
  return h('div', null, h('div', { class: 'tools' }, di), errBox(r), h('p', { class: 'hint' }, trDayName(day) + (cur && cur.has ? '' : ' · bu gün için kayıt yok')),
    cur ? h('div', { class: 'stats' }, kpi(tl(cd ? cd.gelir : 0), 'Toplam gelir'), kpi(tl(cd ? cd.gider : 0), 'Toplam gider'), kpi(tl(cd ? cd.net : 0), 'Günlük net (gelir − gider)', cd && cd.net < 0), kpi(tl(cur.profit), 'Tahmini kâr (hammadde ve sabit gider payı dahil)', cur.profit < 0),
      kpi(cur.tickets ? tl(Math.round((cur.gross - cur.wholesale - cur.platform) / cur.tickets)) : '—', 'Ortalama sepet'), kpi(tl(cd ? cd.cafe : 0), 'Cafe satışı (ayrı gelir)')) : null,
    cd ? h('p', { class: 'hint' }, `Toplam kasa nakit ${tl(cd.kasaToplamNakit)} · Nakit farkı ${dif(cd.nakitFark)} · Kredi farkı (POS − sistem kredi): ${dif(cd.krediFark)} · Cebe giren para ${tl(cd.cebe)}`) : null,
    h('p', { class: 'hint' }, 'Gün sonu bilgisi Finans → Gün Sonu ekranından girilir; burada yalnızca özet görünür.'),
    ent.length || sal.length || exp.length ? panel('Bu günün ayrıntıları', ...ent.map((x) => h('div', { style: { margin: '4px 0' } }, h('b', null, `${x.supplier} · ${x.kind === 'vadeli' ? '' : '− '}${tl(x.amountKurus)}`), h('div', { class: 'hint', style: { margin: 0 } }, `${LEDGER_KINDS[x.kind] || x.kind}${x.productName ? ' · ' + x.productName : ''}${x.note ? ' · ' + x.note : ''}`))),
      ...sal.map((x) => h('div', { style: { margin: '4px 0' } }, h('b', null, `Cafe satışı: ${x.customer} · + ${tl(x.amountKurus)}`), h('div', { class: 'hint', style: { margin: 0 } }, x.item || ''))), ...exp.map((x) => h('div', { style: { margin: '4px 0' } }, h('b', null, `${x.category} · − ${tl(x.amountKurus)}`), h('div', { class: 'hint', style: { margin: 0 } }, x.note || '')))) : null,
    panel('Son 14 gün: toplam gelir', barChart(period.rows.map((x) => ({ l: dayShort(x.date), v: x.gross })), beDay, 'günlük başabaş')));
}

// ---- Gelir-Gider (kasa esaslı aylık özet) ----
function viewKasa() {
  const today = todayStr(); const [from, to] = monthRange(O.ym); const r = useRange(from, to);
  const head = h('div', { class: 'tools' }, monthIn(O.ym, (v) => { O.ym = v; paint(); })); if (!r) return h('div', null, head, h('div', { class: 'hint' }, 'Yükleniyor…'));
  const per = cashPeriod({ from, to, days: r.days, ledger: r.ledger, today }); const t = per.total;
  const csv = () => download(`gelir-gider-${O.ym}.csv`, toCsv(['Tarih', 'Toplam gelir', 'Toplam gider', 'Günlük net', 'Genel fark', 'Cebe alınan nakit', 'Açıklama'], per.rows.filter((x) => x.has).map((x) => [x.date, ...[x.gelir, x.gider, x.net, x.fark, x.cebe].map(kurusToTL), (x.s && x.s.note) || ''])));
  return h('div', null, head, errBox(r), h('div', { class: 'stats' }, kpi(tl(t.gelir), 'Toplam gelir'), kpi(tl(t.gider), 'Toplam gider'), kpi(tl(t.net), 'Aylık net (gelir − gider)', t.net < 0), kpi(tl(t.toptanci + t.cari), 'Toptancılara ödenen'), kpi(tl(t.cariDegisim), 'Cari borç değişimi (vadeli − ödeme)', t.cariDegisim > 0), kpi(num(t.days), 'Kayıt girilen gün')),
    panel('Gelir', hbars([{ l: 'Sistem kredi', v: t.sistemKredi }, { l: 'Sistem nakit', v: t.sistemNakit }, { l: 'Havale / EFT', v: t.havale }, { l: 'Trendyol', v: t.trendyol }, { l: 'Kapp Express', v: t.kappGelir }, { l: 'Cafe satışı', v: t.cafe }].filter((x) => x.v > 0))),
    panel('Gider ve ödemeler', hbars([{ l: 'Kasa masrafları (elle)', v: t.kasaMasraf }, { l: 'Faturalar', v: t.fatura }, { l: 'Personel (avans / maaş)', v: t.personel }].filter((x) => x.v > 0)),
      h('p', { class: 'hint' }, `Toptancıya yapılan ödemeler (${tl(t.toptanci + t.cari)}) günlük kasa masrafına eklenir; ayrıca aylık kâr hesabına hammadde olarak girer (çift sayılmaz). Vadeli alınan ürün (${tl(t.vadeli)}) para çıkışı olmadığı için toplam gidere girmez.`)),
    panel('Kasa kontrolü', h('p', { class: 'hint' }, `Genel fark ${t.fark === 0 ? 'tutuyor' : t.fark > 0 ? `fazla ${tl(t.fark)}` : `açık ${tl(-t.fark)}`} · nakit açık verilen gün ${t.nakitAcikGun} · kredi açık verilen gün ${t.krediAcikGun}`), h('p', { class: 'hint' }, `Cebe giren para (ay toplamı): ${tl(t.cebe)}`)),
    panel(null, h('div', { class: 'tools' }, h('b', { style: { flex: 1 } }, 'Günlük döküm'), h('button', { class: 'btn sm', onclick: csv }, 'Excel (CSV) indir')),
      tbl(['Gün', 'Gelir', 'Gider', 'Net', 'Kasa farkı', 'Cebe giren'], per.rows.slice().reverse().map((x) => ({ off: !x.has, neg: [3, 4], cells: [`${dayShort(x.date)} ${trDayName(x.date).slice(0, 3)}`, x.has ? tl(x.gelir) : '—', x.has ? tl(x.gider) : '—', x.has ? tl(x.net) : '—', x.has ? tl(x.fark) : '—', x.has ? tl(x.cebe) : '—'] })))));
}

// ---- Alım-Satım ----
function viewPurch() {
  const today = todayStr(); const [from, to] = O.mode === 'ay' ? monthRange(O.ym) : yearRange(O.year); const r = useRange(from, to);
  const head = h('div', null, h('div', { class: 'tools' }, h('button', { class: 'btn' + (O.mode === 'ay' ? ' primary' : ''), onclick: () => { O.mode = 'ay'; paint(); } }, 'Aylık'), h('button', { class: 'btn' + (O.mode === 'yil' ? ' primary' : ''), onclick: () => { O.mode = 'yil'; paint(); } }, 'Yıllık'),
    O.mode === 'ay' ? monthIn(O.ym, (v) => { O.ym = v; paint(); }) : [h('button', { class: 'btn sm', onclick: () => { O.year -= 1; paint(); } }, '‹'), h('b', null, String(O.year)), h('button', { class: 'btn sm', disabled: O.year >= Number(today.slice(0, 4)), onclick: () => { O.year += 1; paint(); } }, '›')]));
  if (!r) return h('div', null, head, h('div', { class: 'hint' }, 'Yükleniyor…'));
  const entries = r.entries.filter((x) => x.kind === 'vadeli' || x.kind === 'toptanci').sort((a, b) => (a.date < b.date ? 1 : -1));
  const prodSums = Object.values(entries.filter((x) => x.productId).reduce((m, x) => { const o = (m[x.productId] = m[x.productId] || { key: x.productId, name: x.productName, sup: x.supplier, unit: x.unit, qty: 0, total: 0 }); o.qty += x.quantityMilli || 0; o.total += x.amountKurus; return m; }, {})).sort((a, b) => b.total - a.total);
  const supSums = Object.entries(entries.reduce((m, x) => { m[x.supplier] = (m[x.supplier] || 0) + x.amountKurus; return m; }, {})).map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v);
  const ham = r.expenses.filter((x) => x.category === 'Hammadde').sort((a, b) => (a.date < b.date ? 1 : -1)); const other = r.expenses.filter((x) => x.category !== 'Hammadde').sort((a, b) => (a.date < b.date ? 1 : -1));
  const sales = r.sales.slice().sort((a, b) => (a.date < b.date ? 1 : -1)); const cafes = Object.entries(sales.reduce((m, x) => { m[x.customer] = (m[x.customer] || 0) + x.amountKurus; return m; }, {})).map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v);
  const csv = () => download(`alimlar-${O.mode === 'ay' ? O.ym : O.year}.csv`, toCsv(['Tarih', 'Toptancı', 'Tür', 'Ürün', 'Miktar', 'Birim', 'Birim fiyat', 'Toplam', 'Not'], entries.map((x) => [x.date, x.supplier, LEDGER_KINDS[x.kind], x.productName || '', x.quantityMilli ? x.quantityMilli / 1000 : '', x.unit || '', x.unitPriceKurus ? kurusToTL(x.unitPriceKurus) : '', kurusToTL(x.amountKurus), x.note || ''])));
  const sm = (a) => a.reduce((s, x) => s + x.amountKurus, 0);
  return h('div', null, head, errBox(r), h('div', { class: 'stats' }, kpi(tl(sm(entries)), 'Toptancıdan alım toplamı'), kpi(tl(sm(ham)), 'Hammadde alışı (KDV dahil)'), kpi(tl(sm(sales)), 'Cafelere satış')),
    panel(null, h('div', { class: 'tools' }, h('b', { style: { flex: 1 } }, 'Neyi ne kadar aldık'), h('button', { class: 'btn sm', onclick: csv }, 'Excel (CSV) indir')),
      prodSums.length ? tbl(['Ürün (toptancı)', 'Miktar', 'Ort. birim', 'Toplam'], prodSums.map((p) => ({ cells: [`${p.name} (${p.sup})`, `${(p.qty / 1000).toLocaleString('tr-TR')} ${p.unit || ''}`, p.qty ? tl(Math.round(p.total / (p.qty / 1000))) : '—', tl(p.total)] }))) : h('div', { class: 'hint' }, 'Bu dönemde ürün bazlı alım kaydı yok.')),
    supSums.length ? panel('Toptancılara göre alım', hbars(supSums)) : null,
    panel('Alım listesi', entries.length ? tbl(['Tarih', 'Toptancı', 'Ürün', 'Miktar', 'Birim fiyat', 'Tutar'], entries.map((x) => ({ cells: [x.date.slice(5), x.supplier, x.productName || '—', x.quantityMilli ? `${(x.quantityMilli / 1000).toLocaleString('tr-TR')} ${x.unit || ''}` : '—', x.unitPriceKurus ? tl(x.unitPriceKurus) : '—', tl(x.amountKurus)] }))) : h('div', { class: 'hint' }, 'Kayıt yok.')),
    panel('Hammadde alışları (KDV dahil)', ham.length ? ham.map((x) => h('div', { style: { margin: '4px 0' } }, h('b', null, `${tl(x.amountKurus)} (KDV %${x.kdvPct == null ? 10 : x.kdvPct})`), h('div', { class: 'hint', style: { margin: 0 } }, `${x.date}${x.note ? ' · ' + x.note : ''}`))) : h('div', { class: 'hint' }, 'Kayıt yok.')),
    other.length ? panel('Diğer giderler', other.map((x) => h('div', { style: { margin: '4px 0' } }, h('b', null, `${x.category} · ${tl(x.amountKurus)}`), h('div', { class: 'hint', style: { margin: 0 } }, `${x.date}${x.note ? ' · ' + x.note : ''}`)))) : null,
    panel('Cafelere satış', cafes.length ? hbars(cafes) : null, sales.length ? sales.map((x) => h('div', { style: { margin: '4px 0' } }, h('b', null, `${x.customer} · ${tl(x.amountKurus)}`), h('div', { class: 'hint', style: { margin: 0 } }, `${x.date}${x.item ? ' · ' + x.item : ''}`))) : h('div', { class: 'hint' }, 'Kayıt yok.')));
}

// ---- Aylık ----
function viewMonth() {
  const today = todayStr(); const [from, to] = monthRange(O.ym); const r = useRange(from, to); const head = h('div', { class: 'tools' }, monthIn(O.ym, (v) => { O.ym = v; paint(); }));
  if (!r) return h('div', null, head, h('div', { class: 'hint' }, 'Yükleniyor…'));
  const c = cfg(); const period = buildPeriod({ from, to, days: r.days, expenses: r.expenses, sales: r.sales, ledger: r.ledger, cfg: c, today }); const t = period.total; const rows = period.rows;
  const cardShare = t.gross ? t.card / t.gross : 0.7; const be = breakEvenMonthly(c, cardShare); const goal = targetGrossMonthly(c, cardShare); let cum = 0; const cumPts = rows.map((x) => { cum += x.profit; return { l: dayShort(x.date), v: cum }; });
  const prog = Math.max(0, Math.min(1, t.netProfit / (c.targetNetKurus || 1)));
  const csv = () => download(`muhasebe-${O.ym}.csv`, toCsv(['Tarih', 'Nakit', 'Kart', 'Havale', 'Toptan', 'Brüt ciro', 'KDV', 'Net satış', 'Hammadde', 'Komisyon', 'Sabit gider payı', 'Ek gider', 'Kâr (vergi öncesi)', 'Adisyon', 'İkram'], rows.map((x) => [x.date, ...[x.cash, x.card, x.transfer, x.wholesale, x.gross, x.vat, x.net, x.cogs, x.fee, x.fixed, x.other, x.profit].map(kurusToTL), x.tickets, kurusToTL(x.ikram)])));
  return h('div', null, head, errBox(r),
    h('div', { class: 'stats' }, kpi(tl(t.gross), 'Ödenen ciro (KDV dahil)'), kpi(tl(t.net), 'Net satış'), kpi(tl(t.profit), 'Kâr (vergi öncesi)', t.profit < 0), kpi(tl(t.tax), `Tahmini gelir vergisi (%${c.taxPct})`), kpi(tl(t.netProfit), 'Net kâr', t.netProfit < 0), kpi(tl(t.vatPayable), `Ödenecek KDV (satış ${tl(t.vat)} − alış ${tl(t.vatIn)})`), kpi(tl(t.wholesale), 'Toptan satış (diğer cafeler)'), kpi(tl(t.hamGross), 'Hammadde alışı (KDV dahil)'), kpi(tl(t.supplierPay), 'Bu dönem toptancılara ödenen')),
    panel(`Hedef: aylık net kâr ${tl(c.targetNetKurus)}`, h('div', { style: { height: '10px', background: '#eee', borderRadius: '9px', overflow: 'hidden' } }, h('i', { style: { display: 'block', height: '100%', width: prog * 100 + '%', background: '#2f7d4f' } })), h('p', { class: 'hint' }, `Ulaşılan: ${tl(t.netProfit)} (%${Math.round(prog * 100)}). Bu hedef için ayda yaklaşık ${tl(goal)}, başabaş için ${tl(be)} ödenen ciro gerekir. Bu ay ${tl(t.gross)}.`)),
    h('div', { class: 'stats' }, kpi(num(t.tickets), 'Adisyon'), kpi(t.tickets ? tl(t.avgTicket) : '—', 'Ortalama sepet'), kpi(pct(t.cogsRatio), rows.some((x) => x.cogsActual) ? 'Hammadde / net satış (gerçek alış)' : 'Hammadde / net satış (tahmin)'), kpi(num(t.daysWithSales), 'Satış kaydı olan gün')),
    panel('Günlere göre ödenen ciro', barChart(rows.map((x) => ({ l: dayShort(x.date), v: x.gross })), Math.round(be / dim(O.ym)), 'günlük başabaş')), panel('Birikimli kâr (vergi öncesi)', lineChart(cumPts)),
    panel('Gider dağılımı', hbars(breakdown({ rows, expenses: r.expenses, cfg: c })), h('p', { class: 'hint' }, `Sabit giderler aylık tutarın gün sayısına bölünmüş payıdır. Hammadde için o ay "Hammadde" gideri girildiyse veya toptancıya ödeme yapıldıysa gerçek alış, girilmediyse net satışın %${c.cogsPct}'i kullanılır.`)),
    panel('Ödeme yöntemi', hbars([{ l: 'Kredi kartı', v: t.card }, { l: 'Nakit', v: t.cash }, { l: 'Havale / diğer', v: t.transfer }, { l: 'Toptan (cafeler)', v: t.wholesale }, { l: 'Trendyol / Kapp', v: t.platform }].filter((x) => x.v > 0))),
    panel(null, h('div', { class: 'tools' }, h('b', { style: { flex: 1 } }, 'Günlük döküm'), h('button', { class: 'btn sm', onclick: csv }, 'Excel (CSV) indir')),
      tbl(['Gün', 'Ciro', 'Adisyon', 'Net satış', 'Kâr'], rows.slice().reverse().map((x) => ({ off: !x.has, neg: [4], cells: [`${dayShort(x.date)} ${trDayName(x.date).slice(0, 3)}`, x.has ? tl(x.gross) : '—', x.tickets || '—', x.has ? tl(x.net) : '—', tl(x.profit)] })))));
}

// ---- Yıllık ----
function viewYear() {
  const today = todayStr(); const [from, to] = yearRange(O.year); const r = useRange(from, to);
  const head = h('div', { class: 'tools' }, h('button', { class: 'btn sm', onclick: () => { O.year -= 1; paint(); } }, '‹'), h('b', null, String(O.year)), h('button', { class: 'btn sm', disabled: O.year >= Number(today.slice(0, 4)), onclick: () => { O.year += 1; paint(); } }, '›'));
  if (!r) return h('div', null, head, h('div', { class: 'hint' }, 'Yükleniyor…'));
  const c = cfg(); const period = buildPeriod({ from, to, days: r.days, expenses: r.expenses, sales: r.sales, ledger: r.ledger, cfg: c, today }); const months = groupMonths(period.rows, c); const t = period.total; const bm = (m) => months.find((x) => x.month === m);
  const csv = () => download(`muhasebe-${O.year}.csv`, toCsv(['Ay', 'Toptan', 'Ciro', 'Net satış', 'Hammadde', 'Komisyon', 'Sabit gider', 'Ek gider', 'Kâr (vergi öncesi)', 'Tahmini vergi', 'Net kâr', 'Adisyon'], months.map((m) => [MONTHS[m.month - 1], ...[m.wholesale, m.gross, m.net, m.cogs, m.fee, m.fixed, m.other, m.profit, m.tax, m.netProfit].map(kurusToTL), m.tickets])));
  return h('div', null, head, errBox(r), h('div', { class: 'stats' }, kpi(tl(t.gross), 'Yıllık ödenen ciro'), kpi(tl(t.profit), 'Kâr (vergi öncesi)', t.profit < 0), kpi(tl(t.netProfit), 'Net kâr', t.netProfit < 0), kpi(tl(t.vatPayable), 'Ödenecek KDV (tahmini)'), kpi(tl(t.wholesale), 'Toptan satış'), kpi(num(t.tickets), 'Adisyon'), kpi(t.tickets ? tl(t.avgTicket) : '—', 'Ortalama sepet')),
    panel('Aylık ödenen ciro', barChart(MONTHS.map((n, i) => ({ l: n.slice(0, 3), v: (bm(i + 1) || {}).gross || 0 })))), panel('Aylık net kâr', barChart(MONTHS.map((n, i) => ({ l: n.slice(0, 3), v: (bm(i + 1) || {}).netProfit || 0 })), c.targetNetKurus, 'hedef')),
    panel(null, h('div', { class: 'tools' }, h('b', { style: { flex: 1 } }, 'Aylık döküm'), h('button', { class: 'btn sm', onclick: csv }, 'Excel (CSV) indir')), tbl(['Ay', 'Ciro', 'Kâr', 'Net kâr'], months.slice().reverse().map((m) => ({ neg: [2, 3], cells: [MONTHS[m.month - 1], tl(m.gross), tl(m.profit), tl(m.netProfit)] }))),
      h('p', { class: 'hint' }, `Aylık vergi her ay ayrı hesaplanan bir tahmindir; gerçek gelir vergisi yıl sonunda toplam kâr üzerinden beyan edilir (yıllık toplam: ${tl(t.tax)}). Kesin hesap için mali müşavirinize danışın.`)));
}

// ---- Ayar ----
function viewCfg() {
  const c = O.cfgRaw; const f = { kdvPct: String(c.kdvPct), taxPct: String(c.taxPct), cardFeePct: String(c.cardFeePct), cogsPct: String(c.cogsPct), target: kurusToTL(c.targetNetKurus) }; let fixed = c.fixed.map((x) => ({ name: x.name, tl: kurusToTL(x.kurus) }));
  const ro = !canEditCfg(); const inp = (k) => h('input', { class: 'inp', inputmode: 'decimal', value: f[k], disabled: ro, oninput: (e) => { f[k] = e.target.value; } });
  const fx = h('div'); const draw = () => fx.replaceChildren(...fixed.map((x, i) => h('div', { class: 'two', style: { marginBottom: '6px' } }, h('input', { class: 'inp', value: x.name, maxlength: 40, disabled: ro, oninput: (e) => { x.name = e.target.value; } }), h('div', { style: { display: 'flex', gap: '6px' } }, h('input', { class: 'inp', inputmode: 'decimal', value: x.tl, disabled: ro, oninput: (e) => { x.tl = e.target.value; } }), ro ? null : h('button', { class: 'btn sm', onclick: () => { fixed = fixed.filter((_, j) => j !== i); draw(); } }, 'Sil'))))); draw();
  return h('div', { class: 'card' }, h('b', null, 'Muhasebe ayarları'), ro ? h('p', { class: 'hint' }, 'Salt okunur: ayarı müdür/yönetici değiştirir.') : null,
    h('div', { class: 'two' }, field('KDV (%)', inp('kdvPct')), field('Gelir vergisi (%)', inp('taxPct'))), h('div', { class: 'two' }, field('Kart komisyonu (%)', inp('cardFeePct')), field('Hammadde / net satış (%)', inp('cogsPct'))), field('Aylık net kâr hedefi (₺)', inp('target')),
    h('b', null, 'Aylık sabit giderler'), fx, ro ? null : h('button', { class: 'btn sm', onclick: () => { fixed.push({ name: '', tl: '' }); draw(); } }, 'Kalem ekle'),
    h('p', { class: 'hint' }, 'Hammadde oranı yalnızca o ay hiç "Hammadde" gideri girilmediyse tahmin olarak kullanılır. Çalışan tanımlıysa "Personel" kalemi çalışanların maaş toplamıyla değiştirilir. Değişiklik geçmiş ayların raporlarını da yeniden hesaplar.'),
    ro ? null : h('button', { class: 'btn primary', onclick: async (ev) => {
      const n = (s) => Number(String(s).replace(',', '.')); const kdv = n(f.kdvPct); const tax = n(f.taxPct); const fee = n(f.cardFeePct); const cogs = n(f.cogsPct); const tgt = parseTL(f.target);
      if (![kdv, tax, fee, cogs].every((v) => Number.isFinite(v) && v >= 0 && v <= 100)) return toast('Yüzdeler 0 ile 100 arasında olmalı.', 'err'); if (!Number.isFinite(tgt) || tgt < 0 || tgt > 5e9) return toast('Hedef kârı sayı olarak yazın.', 'err');
      const items = []; for (const x of fixed) { const name = x.name.trim(); const k = x.tl.trim() ? parseTL(x.tl) : 0; if (!name) continue; if (!Number.isFinite(k) || k < 0 || k > 5e9) return toast(`"${name}" tutarı geçersiz.`, 'err'); items.push({ name: name.slice(0, 40), kurus: k }); }
      if (items.length > 20) return toast('En fazla 20 sabit gider kalemi.', 'err'); const s = cloudStaffInfo() || {}; ev.target.disabled = true;
      try { await cloudCommit([{ type: 'set', path: 'acctSettings/main', data: { kdvPct: kdv, taxPct: tax, cardFeePct: fee, cogsPct: cogs, targetNetKurus: tgt, fixed: items, updatedBy: s.uid || '' }, time: ['updatedAt'] }, auditOp('Muhasebe ayarları değişti', 'main')]); toast('Ayarlar kaydedildi.'); O.cfgRaw = null; O.cache.clear(); ensureCfg(); }
      catch (e) { toast(errMsg(e), 'err'); ev.target.disabled = false; } } }, 'Ayarları kaydet'));
}

function paint() {
  if (!root) return;
  const TABS = [['gun', 'Günlük'], ...(canReports() ? [['alim', 'Alım-Satım'], ['ay', 'Aylık'], ['yil', 'Yıllık']] : []), ['kasa', 'Gelir-Gider'], ['ayar', 'Ayar']]; if (!TABS.some(([id]) => id === O.tab)) O.tab = 'gun';
  const head = h('div', { class: 'tools' }, h('h2', { style: { margin: 0, flex: 1 } }, 'Muhasebe Özeti'), h('button', { class: 'btn sm', onclick: () => { O.cache.clear(); O.cfgRaw = null; ensureCfg(); paint(); } }, '↻ Yenile'));
  const tabs = h('div', { class: 'tools' }, TABS.map(([id, l]) => h('button', { class: 'btn' + (O.tab === id ? ' primary' : ''), onclick: () => { O.tab = id; paint(); } }, l)));
  let body;
  if (!cloudOn()) body = h('div', { class: 'hint' }, 'Özet için Müptela Club bağlantısı gerekir.');
  else if (O.err) body = h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, O.err));
  else if (!O.cfgRaw) { body = h('div', { class: 'hint' }, 'Yükleniyor…'); ensureCfg(); }
  else body = O.tab === 'gun' ? viewDay() : O.tab === 'alim' ? viewPurch() : O.tab === 'ay' ? viewMonth() : O.tab === 'yil' ? viewYear() : O.tab === 'kasa' ? viewKasa() : viewCfg();
  root.replaceChildren(head, tabs, body);
}
export function renderOzet() {
  if (!can2('muhasebe')) return h('div', { class: 'main' }, h('div', { class: 'hint' }, 'Bu bölüme erişim yetkiniz yok.'));
  const fresh = !root || !root.isConnected; if (!root) root = h('div', { class: 'main' });
  if (fresh) { O.cache.clear(); O.cfgRaw = null; O.err = ''; O.day = todayStr(); paint(); }
  return root;
}
