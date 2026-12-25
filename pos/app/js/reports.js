// Raporlar: tarih aralığına göre satış özeti, grafikler, CSV dışa aktarma
import { isCollection } from './ledger.js';
import { h, tl, tlShort, dayKey, dateText, timeText } from './util.js';
import { getData, itemById, catById, ticketTotal, ticketSub, payNoRev } from './store.js';
import { toast } from './ui.js';
import { go } from './main.js';
import { bizDay, bizDayOfLabel, shiftLabel } from './bizday.js';
import { can, can2 } from './auth.js';
import { showCancels } from './closed.js';
import { realCancels, allDeletes } from './reasons.js';

let preset = 'bugun';
let from = '', to = '';

export function rangeFor(preset, from, to) {
  const now = Date.now(); const today = bizDay(now); const L = today.label;
  if (preset === 'bugun') return [today.start, today.end];
  if (preset === 'dun') { const y = bizDayOfLabel(shiftLabel(L, -1)); return [y.start, y.end]; }
  if (preset === 'hafta') return [bizDayOfLabel(shiftLabel(L, -6)).start, today.end];
  if (preset === 'ay') { const d = new Date(L); return [bizDayOfLabel(new Date(d.getFullYear(), d.getMonth(), 1).getTime()).start, today.end]; }
  if (preset === 'gecenay') { const d = new Date(L); return [bizDayOfLabel(new Date(d.getFullYear(), d.getMonth() - 1, 1).getTime()).start, bizDayOfLabel(new Date(d.getFullYear(), d.getMonth(), 1).getTime()).start]; }
  const a = from ? bizDayOfLabel(new Date(from + 'T00:00:00').getTime()) : today; const bb = to ? bizDayOfLabel(new Date(to + 'T00:00:00').getTime()) : a;
  return [a.start, bb.end];
}

const range = () => rangeFor(preset, from, to);

export function computeReport(tickets, [a, b]) {
  const closed = tickets.filter((t) => t.status === 'closed' && (t.closedAt || t.openedAt) >= a && (t.closedAt || t.openedAt) < b);
  const R = { closed, count: closed.length, total: 0, discount: 0, items: 0, byMethod: {}, byProduct: {}, byCat: {}, byHour: Array(24).fill(0), byStaff: {}, byArea: {}, ikram: 0 };
  const d = getData();
  for (const t of closed) {
    const gross = ticketTotal(t); const nr = Math.min(gross, t.payments.filter(payNoRev).reduce((a, p) => a + p.amountKurus, 0)); R.ikram += nr; const tot = gross - nr; R.total += tot; R.discount += t.discountKurus || 0; // ikram/"gelir değil" ödemeler ciroya yazılmaz
    const hr = new Date(t.closedAt || t.openedAt).getHours(); R.byHour[hr] += tot;
    R.byStaff[t.staff] = (R.byStaff[t.staff] || 0) + tot;
    const tb = d.tables.find((x) => x.id === t.tableId); const area = t.tgo && t.tgo.packageId ? 'Trendyol' : t.kind === 'paket' ? 'Paket Servis' : t.kind === 'hizli' ? 'Hızlı satış' : tb ? tb.area : 'Diğer';
    R.byArea[area] = (R.byArea[area] || 0) + tot;
    for (const p of t.payments) { const k = p.kind === 'cari' ? 'Cari' : (p.methodName || 'Diğer').split(' – ')[0]; R.byMethod[k] = (R.byMethod[k] || 0) + p.amountKurus; }
    const sub = ticketSub(t) || 1; const ratio = tot / sub; // indirimi satırlara orantılı yay
    for (const l of t.lines) {
      const rev = Math.round(l.qty * (l.priceKurus + (l.extraKurus || 0)) * ratio); R.items += l.qty;
      const pr = (R.byProduct[l.name] ||= { qty: 0, rev: 0 }); pr.qty += l.qty; pr.rev += rev;
      const it = itemById(l.itemId); const c = it ? catById(it.categoryId) : null; const cn = c ? c.name : 'Diğer';
      R.byCat[cn] = (R.byCat[cn] || 0) + rev;
    }
  }
  return R;
}

const bars = (entries, fmt = tl, color = 'var(--or2)') => {
  const max = Math.max(1, ...entries.map((e) => e[1]));
  return h('div', { class: 'bars' }, entries.length ? entries.map(([k, v, extra]) => h('div', { class: 'bar-row' }, h('span', { class: 'bar-k' }, k), h('div', { class: 'bar-t' }, h('div', { class: 'bar-f', style: { width: Math.max(2, (v / max) * 100) + '%', background: color } })), h('span', { class: 'bar-v' }, fmt(v), extra ? h('small', null, ' ' + extra) : null))) : h('div', { class: 'hint' }, 'Veri yok.'));
};
const stat = (label, val, cls) => h('div', { class: 'stat ' + cls }, h('small', null, label), h('b', null, val));

function exportCsv(R, r) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = [['No', 'Hesap', 'Tür', 'Personel', 'Açılış', 'Kapanış', 'Ara toplam', 'İndirim', 'Toplam', 'Ödemeler']];
  for (const t of R.closed) rows.push([t.no, t.name, t.kind, t.staff, dateText(t.openedAt) + ' ' + timeText(t.openedAt), dateText(t.closedAt || t.openedAt) + ' ' + timeText(t.closedAt || t.openedAt), (ticketSub(t) / 100).toFixed(2).replace('.', ','), ((t.discountKurus || 0) / 100).toFixed(2).replace('.', ','), (ticketTotal(t) / 100).toFixed(2).replace('.', ','), t.payments.map((p) => `${p.methodName}: ${(p.amountKurus / 100).toFixed(2).replace('.', ',')}`).join(' | ')]);
  const csv = '﻿' + rows.map((x) => x.map(esc).join(';')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = `muptela-rapor-${dayKey(r[0])}.csv`; document.body.append(a); a.click(); a.remove();
  toast('CSV hazırlandı.');
}


// ---- Günlük finansal özet (renkli kartlar) ----
const pct = (a, b) => (b > 0 ? Math.round(((a - b) / b) * 1000) / 10 : 0);
const tip = (t) => h('span', { class: 'rtip', 'data-tip': t, tabindex: 0 }, 'i');
function dashboard(r, R) {
  const d = getData(); const len = r[1] - r[0]; const prev = computeReport(d.tickets, [r[0] - len, r[0]]);
  const inR = (at) => at >= r[0] && at < r[1];
  const nonCari = (R.closed || []).reduce((a, t) => a + t.payments.filter((p) => p.kind !== 'cari' && !payNoRev(p)).reduce((b, p) => b + p.amountKurus, 0), 0);
  const prevNonCari = (prev.closed || []).reduce((a, t) => a + t.payments.filter((p) => p.kind !== 'cari' && !payNoRev(p)).reduce((b, p) => b + p.amountKurus, 0), 0);
  const cariSale = (R.closed || []).reduce((a, t) => a + t.payments.filter((p) => p.kind === 'cari').reduce((b, p) => b + p.amountKurus, 0), 0);
  const cariPaid = d.cari.reduce((a, c) => a + c.entries.filter((e) => isCollection(e) && inR(e.at)).reduce((b, e) => b - e.amountKurus, 0), 0);
  const open = d.tickets.filter((t) => t.status === 'open'); const openDine = open.filter((t) => t.kind !== 'paket'); const openPk = open.filter((t) => t.kind === 'paket');
  const paidOf = (l) => l.reduce((a, t) => a + t.payments.reduce((b, p) => b + p.amountKurus, 0), 0); const totOf = (l) => l.reduce((a, t) => a + ticketTotal(t), 0);
  const fin = d.finance.filter((f) => inR(f.at)); const gider = fin.filter((f) => f.type === 'gider').reduce((a, f) => a + f.amountKurus, 0); const gelir = fin.filter((f) => f.type === 'gelir').reduce((a, f) => a + f.amountKurus, 0);
  const net = nonCari + cariPaid - gider + gelir;
  const cn = realCancels(d).filter((c) => inR(c.at)); const cnTot = cn.reduce((a, c) => a + (c.amountKurus || 0), 0);
  const gross = R.total + R.discount;
  const guests = (R.closed || []).reduce((a, t) => a + (Number(t.guests) || 0), 0);
  const tables = d.tables.filter((t) => t.active !== false).length; const full = new Set(openDine.map((t) => t.tableId).filter(Boolean)).size;
  const row = (lab, v, plus) => h('div', { class: 'rd-row' }, h('span', null, plus ? '+ ' : '', lab), h('b', null, tl(v)));
  const chg = (a, b, lab = 'Önceki güne göre') => h('div', { class: 'rd-chg' }, h('span', { class: 'rd-pill' }, (a >= b ? '↗ ' : '↘ ') + Math.abs(pct(a, b)).toFixed(1) + '%'), lab);
  const card = (cls, ic, title, tt, val, sub, ...rest) => h('div', { class: 'rd ' + cls }, h('div', { class: 'rd-h' }, h('span', { class: 'rd-ic' }, ic), h('b', null, title), tip(tt)), h('div', { class: 'rd-v' }, tl(val), sub ? h('small', null, sub) : null), ...rest);
  return h('div', { class: 'card rd-wrap' },
    h('div', { class: 'rd-top' }, h('b', { style: { fontSize: '17px' } }, '📈 Finansal Özet — ' + dateText(r[0]) + (r[1] - r[0] > 90000000 ? ' – ' + dateText(r[1] - 1) : '')),
      h('div', { class: 'tools', style: { margin: 0 } }, h('span', { class: 'rd-chip c1' }, `👥 ${guests} Ziyaretçi`), h('span', { class: 'rd-chip c2' }, `🍽 Dolu/Toplam: (${full}/${tables})`), h('span', { class: 'rd-chip c3' }, '⚡ Gerçek Zamanlı Veriler'), h('button', { class: 'btn', onclick: () => window.print() }, '🖨 Yazdır'))),
    h('div', { class: 'rd-grid' },
      card('g', '💵', 'ALINAN ÖDEME TOPLAMI', 'Kapanan hesaplarda alınan ödemelerin toplamı (cari satışlar hariç). Açık masa ve paketlerden alınan tutarlar dahil değildir, ayrıca gösterilir.', nonCari, 'indirimler dahil değildir',
        row('Cari Ödemeleri (tahsilat)', cariPaid), row('Açık Masa Ödemeleri', paidOf(openDine), true), row('Açık Paket Ödemeleri', paidOf(openPk), true),
        h('div', { class: 'rd-brut' }, '= Brüt: ' + tl(nonCari + cariPaid)), chg(nonCari, prevNonCari)),
      card('o', '🎯', 'ÜRÜN SATIŞLARI', 'Kapanan tüm hesaplardaki net ürün satışı (masa + hızlı sipariş + paket + cari). Açık hesaplar dahil değildir, ayrıca gösterilir.', R.total, 'indirimler dahil değildir',
        row('Cari Satış', cariSale), row('Açık Masalar', totOf(openDine), true), row('Açık Paketler', totOf(openPk), true), chg(R.total, prev.total)),
      card('p', '💰', 'TOPLAM NET KÂR', 'Alınan ödeme toplamından Finans bölümünde girilen giderler çıkarılır, varsa diğer gelirler eklenir.', net, '', row('Gider', gider), row('Diğer gelir', gelir, true)),
      card('b', '％', 'İNDİRİM', 'Kampanyalar dahil, hesaplarda verilen tüm indirimlerin toplamı.', R.discount, '', h('div', { class: 'rd-chg' }, h('span', { class: 'rd-pill' }, '％ ' + (gross ? ((R.discount / gross) * 100).toFixed(1) : '0.0')), 'Uygulanan indirim')),
      card('r', '✕', 'İPTAL', 'İptal edilen siparişlerin toplam tutarı.', cnTot, '', h('div', { class: 'rd-chg' }, h('span', { class: 'rd-pill' }, '↘ ' + (gross ? ((cnTot / gross) * 100).toFixed(1) : '0.0') + '%'), 'İptal edilen (' + cn.length + ')'))));
}

export function renderReports() {
  const lim = !can2('gunsonu_tum'); if (lim && preset !== 'bugun') preset = 'bugun';
  const r = range(); const R = computeReport(getData().tickets, r);
  const P = lim ? [['bugun', 'Bugün']] : [['bugun', 'Bugün'], ['dun', 'Dün'], ['hafta', 'Son 7 gün'], ['ay', 'Bu ay'], ['gecenay', 'Geçen ay'], ['ozel', 'Özel']];
  const open = getData().tickets.filter((t) => t.status === 'open');
  const topP = Object.entries(R.byProduct).sort((x, y) => y[1].qty - x[1].qty).slice(0, 10);
  const hours = R.byHour.map((v, i) => [String(i).padStart(2, '0') + ':00', v]).filter((e) => e[1] > 0);
  const cari = getData().cari.reduce((a, c) => a + c.entries.reduce((b, e) => b + e.amountKurus, 0), 0);
  const dd = getData(); const inR = (c) => c.at >= r[0] && c.at < r[1];
  const cn = realCancels(dd).filter(inR); const cnTot = cn.reduce((a, c) => a + (c.amountKurus || 0), 0);
  const dl = can('ust') ? allDeletes(dd).filter(inR) : []; const dlTot = dl.reduce((a, c) => a + (c.amountKurus || 0), 0);
  const click = (el, which) => { el.style.cursor = 'pointer'; el.title = 'Ayrıntı için tıklayın'; el.onclick = () => showCancels(r[0], r[1], which); return el; };
  const head = h('div', { class: 'tools' },
    ...P.map(([k, l]) => h('button', { class: 'btn' + (preset === k ? ' primary' : ''), onclick: () => { preset = k; go(location.hash); } }, l)),
    preset === 'ozel' ? [h('input', { type: 'date', class: 'inp', style: { width: '160px' }, value: from, onchange: (e) => { from = e.target.value; go(location.hash); } }), h('input', { type: 'date', class: 'inp', style: { width: '160px' }, value: to, onchange: (e) => { to = e.target.value; go(location.hash); } })] : null,
    h('span', { style: { flex: 1 } }), h('button', { class: 'btn gold', onclick: () => exportCsv(R, r) }, 'CSV indir (Excel)'));
  return h('div', { class: 'main' },
    h('h2', { style: { margin: '0 0 4px' } }, 'Raporlar'), h('p', { class: 'lead', style: { color: 'var(--mut)', margin: '0 0 12px' } }, `${dateText(r[0])} – ${dateText(r[1] - 1)} arası kapanan hesaplar`), head,
    dashboard(r, R),
    h('div', { class: 'stats' }, stat('Toplam ciro', tl(R.total), 's1'), stat('Hesap sayısı', R.count, 's2'), stat('Ortalama hesap', tl(R.count ? Math.round(R.total / R.count) : 0), 's3'), stat('Satılan ürün', R.items, 's4'), stat('Verilen indirim', tl(R.discount), 's5'), stat('Açık hesap', open.length, 's6'), click(stat(`İptaller (${cn.length})`, '−' + tl(cnTot), 's5'), 'iptal'), ...(can('ust') ? [click(stat(`Silinenler (${dl.length})`, tl(dlTot), 's5'), 'silinen')] : [])),
    h('div', { class: 'rgrid' },
      h('div', { class: 'card' }, h('b', null, 'Ödeme yöntemleri'), bars(Object.entries(R.byMethod).sort((a, b) => b[1] - a[1]), tl, 'var(--green)')),
      h('div', { class: 'card' }, h('b', null, 'Kategorilere göre ciro'), bars(Object.entries(R.byCat).sort((a, b) => b[1] - a[1]), tl, 'var(--gold)')),
      h('div', { class: 'card' }, h('b', null, 'En çok satan ürünler'), bars(topP.map(([k, v]) => [k, v.qty, tl(v.rev)]), (n) => n + ' adet', 'var(--orange)')),
      h('div', { class: 'card' }, h('b', null, 'Saatlik satış'), bars(hours, tlShort, 'var(--blue)')),
      h('div', { class: 'card' }, h('b', null, 'Alanlara göre'), bars(Object.entries(R.byArea).sort((a, b) => b[1] - a[1]), tl, 'var(--or2)')),
      h('div', { class: 'card' }, h('b', null, 'Personel'), bars(Object.entries(R.byStaff).sort((a, b) => b[1] - a[1]), tl, 'var(--red)'))),
    (() => { // Çalışan performansı: hesabı açan çalışana göre
      const P = {}; const row = (n) => (P[n] ||= { n, count: 0, total: 0, items: 0, disc: 0, cancel: 0, cancelTl: 0, prod: {} });
      for (const t of R.closed) { const e = row(t.staff || '—'); const tot = ticketTotal(t); e.count++; e.total += tot; e.disc += t.discountKurus || 0; for (const l of t.lines) { e.items += l.qty; e.prod[l.name] = (e.prod[l.name] || 0) + l.qty; } }
      for (const c of cn) { const e = row(c.staff || '—'); e.cancel++; e.cancelTl += c.amountKurus || 0; }
      const rows = Object.values(P).sort((a, b) => b.total - a.total);
      if (!rows.length) return null;
      const best = (e) => { const x = Object.entries(e.prod).sort((a, b) => b[1] - a[1])[0]; return x ? `${x[0]} (${x[1]})` : '—'; };
      return h('div', { class: 'card', style: { marginTop: '12px', overflowX: 'auto' } }, h('b', null, 'Çalışan performansı'),
        h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Çalışan', 'Hesap', 'Ciro', 'Ort. hesap', 'Ürün', 'İndirim', 'İptal', 'En çok sattığı'].map((x) => h('th', null, x)))),
          h('tbody', null, rows.map((e) => h('tr', null, h('td', null, h('b', null, e.n)), h('td', null, e.count), h('td', null, tl(e.total)), h('td', null, tl(e.count ? Math.round(e.total / e.count) : 0)), h('td', null, e.items), h('td', null, e.disc ? tl(e.disc) : '—'), h('td', null, e.cancel ? `${e.cancel} · ${tl(e.cancelTl)}` : '—'), h('td', null, best(e)))))));
    })(),
    (() => { if (!can('ust')) return null; const by = {}; (dd.logs || []).filter((l) => l.action === 'Kapanan hesap geri açıldı' && inR({ at: l.at })).forEach((l) => { by[l.staff || '—'] = (by[l.staff || '—'] || 0) + 1; }); const rows = Object.entries(by).sort((a, b) => b[1] - a[1]); return h('div', { class: 'card' }, h('b', null, '↩ Geri açılan hesaplar (kişi başı)'), rows.length ? rows.map(([n, c]) => h('div', { class: 'kv' }, h('span', null, n), h('b', null, c + ' kez'))) : h('div', { class: 'hint' }, 'Bu aralıkta geri açma yok.')); })(),
    (() => { const by = {}; R.closed.forEach((t) => t.payments.filter((p) => p.byCourier).forEach((p) => { const e = (by[p.byCourier] ||= {}); e[p.methodName] = (e[p.methodName] || 0) + p.amountKurus; })); const rows = Object.entries(by); return rows.length ? h('div', { class: 'card' }, h('b', null, '🛵 Kurye tahsilatı (kapıda)'), ...rows.map(([n, m]) => h('div', { class: 'kv' }, h('span', null, n), h('span', null, Object.entries(m).map(([k, v]) => `${k}: ${tl(v)}`).join(' · '))))) : null; })(),
    h('div', { class: 'card' }, h('div', { class: 'kv' }, h('span', null, 'Cari hesaplarda toplam alacak (tüm zamanlar)'), h('b', null, tl(cari)))));
}
