// Kasa, ürün durumu, finans (gelir-gider), loglar, görevler
import { h, uid, tl, tlShort, parseTL, dayKey, dateText, timeText, norm } from './util.js';
import { S, getData, mutate, logAct, ticketTotal } from './store.js';
import { icon, toast, openModal, confirmBox, promptBox, field, toggle } from './ui.js';
import { rangeFor, computeReport } from './reports.js';
import { can, can2, staffName } from './auth.js';
import { go } from './main.js';
import { saveTextFile } from './native.js';

const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: val === v }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
import { bizDay } from './bizday.js';
const startOfToday = () => bizDay(Date.now()).start;
const money = (v) => { const k = parseTL(v); return Number.isFinite(k) ? k : NaN; };

// ---------------- Kasa ----------------
const CASH_LABEL = { acilis: 'Kasa açılışı', giris: 'Para girişi', cikis: 'Para çıkışı', sayim: 'Kasa sayımı' };
export function renderCash() {
  const d = getData(); const t0 = startOfToday();
  const today = d.cash.filter((c) => c.at >= t0).sort((a, b) => a.at - b.at);
  const sum = (type) => today.filter((c) => c.type === type).reduce((a, c) => a + c.amountKurus, 0);
  const closed = d.tickets.filter((t) => t.status === 'closed' && (t.closedAt || t.openedAt) >= t0);
  const nakit = closed.reduce((a, t) => a + t.payments.filter((p) => p.kind === 'nakit').reduce((b, p) => b + p.amountKurus, 0), 0);
  const expected = sum('acilis') + nakit + sum('giris') - sum('cikis');
  // Ödeme türü ayrımı: nakit kasaya girer; kart yalnızca POS'a elle girilen kart ödemesidir; Ödeal POS ve Trendyol kasa/kart dışında ayrı gösterilir.
  const pays = closed.flatMap((t) => t.payments);
  const isOdeal = (p) => /ödeal|odeal/i.test(p.methodName || ''); const isTgoPay = (p) => /trendyol/i.test(p.methodName || '');
  const sumP = (f) => pays.filter(f).reduce((a, p) => a + p.amountKurus, 0);
  const kart = sumP((p) => p.kind === 'kart' && !isOdeal(p) && !isTgoPay(p)); const odeal = sumP(isOdeal); const tgoP = sumP(isTgoPay);
  const diger = sumP((p) => p.kind !== 'nakit' && p.kind !== 'kart' && !isOdeal(p) && !isTgoPay(p));
  const diff = (lastCountV) => lastCountV.amountKurus - expected;
  const lastCount = [...today].reverse().find((c) => c.type === 'sayim');
  const add = async (type) => {
    const v = await promptBox({ title: CASH_LABEL[type], label: type === 'sayim' ? 'Kasada saydığınız nakit (₺)' : 'Tutar (₺)', inputmode: 'decimal' });
    if (v === null) return; const k = money(v); if (!(k >= 0) || (type !== 'sayim' && k === 0)) { toast('Geçerli bir tutar girin.', 'err'); return; }
    let note = ''; if (type === 'giris' || type === 'cikis') { const n = await promptBox({ title: 'Açıklama', label: 'Neden? (isteğe bağlı)', placeholder: type === 'cikis' ? 'Örn. Süt alımı' : 'Örn. Bozuk para' }); note = n ? n.trim() : ''; }
    mutate((x) => { x.cash.push({ id: uid(), at: Date.now(), type, amountKurus: k, note, staff: staffName() }); });
    logAct(CASH_LABEL[type], `${tl(k)} ${note}`);
  };
  return h('div', { class: 'main' }, h('h2', { style: { margin: '0 0 4px' } }, 'Kasa'), h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }, `${dateText()} — günlük nakit takibi`),
    h('div', { class: 'tools' }, ['acilis', 'giris', 'cikis', 'sayim'].map((k) => h('button', { class: 'btn' + (k === 'acilis' ? ' primary' : ''), onclick: () => add(k) }, CASH_LABEL[k]))),
    h('div', { class: 'stats' },
      h('div', { class: 'stat s2' }, h('small', null, 'Kasa açılışı'), h('b', null, tl(sum('acilis')))), h('div', { class: 'stat s1' }, h('small', null, 'Nakit tahsilat'), h('b', null, tl(nakit))),
      h('div', { class: 'stat s3' }, h('small', null, 'Para girişi'), h('b', null, tl(sum('giris')))), h('div', { class: 'stat s5' }, h('small', null, 'Para çıkışı'), h('b', null, tl(sum('cikis')))),
      h('div', { class: 'stat s4' }, h('small', null, 'Kasada olması gereken'), h('b', null, tl(expected))),
      h('div', { class: 'stat s6' }, h('small', null, lastCount ? (diff(lastCount) === 0 ? 'Kasa tam' : diff(lastCount) > 0 ? 'Kasa fazlası' : 'Kasa eksiği') : 'Elimdeki nakit'), h('b', { style: lastCount && diff(lastCount) !== 0 ? { color: diff(lastCount) > 0 ? '#2e9e63' : '#d33' } : null }, lastCount ? (diff(lastCount) > 0 ? '+' : '') + tl(diff(lastCount)) : '—'))),
    h('div', { class: 'card' }, h('b', null, 'Bugünkü tahsilat dağılımı'), h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Nakit kasaya girer. Kart: POS\'a kart olarak girilenler. Ödeal POS ve Trendyol kasa ve kart toplamının dışındadır.'),
      h('table', { class: 'tbl' }, h('tbody', null, [['Nakit (kasaya girer)', nakit], ['Kart (POS girişi)', kart], ['Ödeal POS (kurye)', odeal], ['Trendyol', tgoP], ['Havale / diğer', diger]].map(([k, v]) => h('tr', null, h('td', null, k), h('td', { style: { textAlign: 'right', fontWeight: 700 } }, tl(v))))))),
    h('div', { class: 'card' }, h('b', null, 'Bugünkü kasa hareketleri'), today.length ? h('table', { class: 'tbl' }, h('tbody', null, today.map((c) => h('tr', null, h('td', null, timeText(c.at)), h('td', null, CASH_LABEL[c.type]), h('td', null, c.note || ''), h('td', null, c.staff || ''), h('td', { style: { textAlign: 'right', fontWeight: 700 } }, tl(c.amountKurus)),
      h('td', null, can2('siparis_iptal') ? h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Bu kayıt silinsin mi?', { danger: true, okText: 'Sil' })) { mutate((x) => { x.cash = x.cash.filter((k) => k.id !== c.id); }); logAct('Kasa kaydı silindi', CASH_LABEL[c.type] + ' ' + tl(c.amountKurus)); } } }, 'Sil') : null))))) : h('div', { class: 'hint' }, 'Henüz kasa hareketi yok. Güne "Kasa açılışı" ile başlayın.')));
}

// ---------------- Ürün durumu (satışa kapalı / stok) ----------------
let stFilter = 'hepsi', stQ = '';
export function renderStatus() {
  const d = getData();
  const list = d.items.filter((i) => (stFilter === 'kapali' ? i.available === false : stFilter === 'stok' ? (i.stock != null && i.stock <= 5) : true) && (!stQ || norm(i.name).includes(norm(stQ)))).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const F = [['hepsi', 'Hepsi'], ['kapali', 'Satışa kapalı'], ['stok', 'Stoğu azalan / biten']];
  const q = h('input', { class: 'inp', placeholder: 'Ürün ara…', value: stQ, style: { maxWidth: '280px' }, oninput: (e) => { stQ = e.target.value; const p = e.target.selectionStart; go(location.hash); const n = document.querySelector('.main .inp'); if (n) { n.focus(); n.setSelectionRange(p, p); } } });
  return h('div', { class: 'main' }, h('h2', { style: { margin: '0 0 4px' } }, 'Ürün Durumu'), h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }, 'Bitmiş ürünü tek dokunuşla satışa kapatın / açın. Stok sayısı yazarsanız her satışta düşer, 0 olunca ürün otomatik kapanır.'),
    h('div', { class: 'tools' }, F.map(([k, l]) => h('button', { class: 'btn' + (stFilter === k ? ' primary' : ''), onclick: () => { stFilter = k; go(location.hash); } }, l)), q),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ürün', 'Kategori', 'Satışta', 'Stok (boş = sınırsız)'].map((x) => h('th', null, x)))),
      h('tbody', null, list.map((i) => { const c = d.categories.find((k) => k.id === i.categoryId); return h('tr', { class: i.available === false ? 'off' : '' }, h('td', null, h('b', null, i.name)), h('td', null, c ? c.name : ''),
        h('td', null, toggle(i.available !== false, (v) => { mutate((x) => { x.items.find((k) => k.id === i.id).available = v; }, { silent: true }); logAct(v ? 'Ürün satışa açıldı' : 'Ürün satışa kapatıldı', i.name); })),
        h('td', null, h('input', { class: 'inp', style: { width: '110px' }, inputmode: 'numeric', value: i.stock == null ? '' : i.stock, onchange: (e) => { const v = e.target.value.trim(); mutate((x) => { const t = x.items.find((k) => k.id === i.id); t.stock = v === '' ? null : Math.max(0, parseInt(v) || 0); if (t.stock === 0) t.available = false; }); } }))); }))),
      !list.length ? h('div', { class: 'hint' }, 'Gösterilecek ürün yok.') : null));
}

// ---------------- Finans ----------------
let fPreset = 'ay', fFrom = '', fTo = '';
const FIN_CATS = ['Kira', 'Malzeme / Mal alımı', 'Maaş', 'Fatura (elektrik, su, doğalgaz)', 'Vergi / SGK', 'Bakım / Onarım', 'Pazarlama', 'Diğer'];
function finModal(type) {
  const x = { id: uid(), type, category: type === 'gider' ? FIN_CATS[0] : 'Diğer gelir', amountKurus: 0, note: '', at: Date.now() };
  const amt = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '0,00' }); const note = h('input', { class: 'inp', placeholder: 'İsteğe bağlı' });
  const cat = type === 'gider' ? sel(FIN_CATS.map((c) => [c, c]), x.category, (v) => { x.category = v; }) : h('input', { class: 'inp', value: x.category, oninput: (e) => { x.category = e.target.value; } });
  const date = h('input', { type: 'date', class: 'inp', value: dayKey() });
  const m = openModal({ title: type === 'gider' ? 'Gider ekle' : 'Gelir ekle', body: h('div', null, field('Kategori', cat), h('div', { class: 'two' }, field('Tutar (₺)', amt), field('Tarih', date)), field('Not', note)),
    footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => { const k = money(amt.value); if (!(k > 0)) { toast('Tutar girin.', 'err'); return; } x.amountKurus = k; x.note = note.value.trim(); x.at = new Date((date.value || dayKey()) + 'T12:00:00').getTime(); mutate((d) => { d.finance.push(x); }); logAct(type === 'gider' ? 'Gider eklendi' : 'Gelir eklendi', `${x.category} ${tl(k)}`); m.close(); } }, 'Kaydet')] });
}
export function renderFinance() {
  const d = getData(); const r = rangeFor(fPreset, fFrom, fTo); const R = computeReport(d.tickets, r);
  const rows = d.finance.filter((f) => f.at >= r[0] && f.at < r[1]).sort((a, b) => b.at - a.at);
  const gider = rows.filter((f) => f.type === 'gider').reduce((a, f) => a + f.amountKurus, 0); const gelir = rows.filter((f) => f.type === 'gelir').reduce((a, f) => a + f.amountKurus, 0);
  const P = [['bugun', 'Bugün'], ['hafta', 'Son 7 gün'], ['ay', 'Bu ay'], ['gecenay', 'Geçen ay'], ['ozel', 'Özel']];
  const byCat = {}; rows.filter((f) => f.type === 'gider').forEach((f) => { byCat[f.category] = (byCat[f.category] || 0) + f.amountKurus; });
  return h('div', { class: 'main' }, h('h2', { style: { margin: '0 0 4px' } }, 'Finans'), h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }, `${dateText(r[0])} – ${dateText(r[1] - 1)} · satış cirosu + eklediğiniz gelir/giderler`),
    h('div', { class: 'tools' }, P.map(([k, l]) => h('button', { class: 'btn' + (fPreset === k ? ' primary' : ''), onclick: () => { fPreset = k; go(location.hash); } }, l)),
      fPreset === 'ozel' ? [h('input', { type: 'date', class: 'inp', style: { width: '150px' }, value: fFrom, onchange: (e) => { fFrom = e.target.value; go(location.hash); } }), h('input', { type: 'date', class: 'inp', style: { width: '150px' }, value: fTo, onchange: (e) => { fTo = e.target.value; go(location.hash); } })] : null,
      h('span', { style: { flex: 1 } }), can2('gelir_ekle') ? h('button', { class: 'btn', onclick: () => finModal('gelir') }, '+ Gelir') : null, can2('gelir_ekle') ? h('button', { class: 'btn danger', onclick: () => finModal('gider') }, '+ Gider') : null),
    h('div', { class: 'stats' }, h('div', { class: 'stat s1' }, h('small', null, 'Satış cirosu'), h('b', null, tl(R.total))), h('div', { class: 'stat s2' }, h('small', null, 'Diğer gelirler'), h('b', null, tl(gelir))), h('div', { class: 'stat s5' }, h('small', null, 'Giderler'), h('b', null, tl(gider))), h('div', { class: 'stat s4' }, h('small', null, 'Net sonuç'), h('b', null, tl(R.total + gelir - gider)))),
    h('div', { class: 'rgrid' },
      h('div', { class: 'card' }, h('b', null, 'Gider dağılımı'), Object.keys(byCat).length ? h('div', { class: 'bars' }, Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => h('div', { class: 'bar-row' }, h('span', { class: 'bar-k' }, k), h('div', { class: 'bar-t' }, h('div', { class: 'bar-f', style: { width: Math.max(2, v / Math.max(...Object.values(byCat)) * 100) + '%', background: 'var(--red)' } })), h('span', { class: 'bar-v' }, tl(v))))) : h('div', { class: 'hint' }, 'Gider kaydı yok.')),
      h('div', { class: 'card' }, h('b', null, 'Kayıtlar'), rows.length ? h('table', { class: 'tbl' }, h('tbody', null, rows.map((f) => h('tr', null, h('td', null, dateText(f.at)), h('td', null, f.category, f.note ? h('small', { style: { display: 'block', color: 'var(--mut)' } }, f.note) : null), h('td', { style: { textAlign: 'right', fontWeight: 700, color: f.type === 'gider' ? 'var(--red)' : 'var(--green)' } }, (f.type === 'gider' ? '-' : '+') + tl(f.amountKurus)),
        h('td', null, !can2('gelir_duzenle') ? null : h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Kayıt silinsin mi?', { danger: true, okText: 'Sil' })) { mutate((x) => { x.finance = x.finance.filter((k) => k.id !== f.id); }); logAct('Finans kaydı silindi', f.category + ' ' + tl(f.amountKurus)); } } }, 'Sil')))))) : h('div', { class: 'hint' }, 'Kayıt yok.'))));
}

// ---------------- Loglar ----------------
let logQ = ''; let logType = ''; let logFrom = null; let logTo = null; let logFocus = null;
export function setLogFocus(id, at) { logFocus = id; logQ = ''; logType = ''; if (at) { logFrom = at - 86400000; logTo = Math.max(Date.now(), at); } }
const isCancelLog = (l) => /^(İptal|Silindi)/.test(l.action) || /silindi/i.test(l.action);
const logGroup = (l) => (isCancelLog(l) ? '__iptal' : String(l.action).replace(/:.*$/, ''));
const ymd = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// Yalnızca üst düzey yönetici: log silme/düzenleme (işlem ayrıca kayda geçer)
async function delLogs(ids, redraw) {
  if (!can('ust') || !ids.length) return;
  if (!(await confirmBox(`${ids.length} log kaydı silinsin mi? Geri alınamaz.`, { danger: true, okText: 'Sil' }))) return;
  const set = new Set(ids); mutate((d) => { d.logs = d.logs.filter((l) => !set.has(l.id)); }, { silent: true });
  logAct('Log silindi', `${ids.length} kayıt`); redraw();
}
async function editLog(l, redraw) {
  if (!can('ust')) return;
  const v = await promptBox({ title: 'Log ayrıntısını düzenle', label: `${l.action}`, value: l.detail || '', multiline: true, okText: 'Kaydet' }); if (v === null) return;
  const old = l.detail || ''; mutate((d) => { const x = d.logs.find((k) => k.id === l.id); if (x) { x.detail = v.trim(); x.edited = true; } }, { silent: true });
  logAct('Log düzenlendi', `${l.action}: "${old}" → "${v.trim()}"`); redraw();
}
export function renderLogs() {
  const d = getData();
  if (logFrom == null) { logFrom = Date.now() - 6 * 86400000; logTo = Date.now(); }
  const wrap = h('div');
  function draw() {
    const from = new Date(ymd(logFrom) + 'T00:00:00').getTime(); const to = new Date(ymd(logTo) + 'T23:59:59').getTime();
    const inRange = d.logs.filter((l) => l.at >= from && l.at <= to);
    const counts = new Map(); inRange.forEach((l) => { const g = logGroup(l); counts.set(g, (counts.get(g) || 0) + 1); });
    const chips = [['', 'Tümü', inRange.length], ...(counts.has('__iptal') ? [['__iptal', '🗑 İptal & Silinenler', counts.get('__iptal')]] : []), ...[...counts].filter(([k]) => k !== '__iptal').sort((a, b) => b[1] - a[1]).map(([k, n]) => [k, k, n])];
    let rows = inRange.filter((l) => !logType || logGroup(l) === logType).filter((l) => !logQ || norm(`${l.action} ${l.detail} ${l.staff}`).includes(norm(logQ))).sort((a, b) => b.at - a.at);
    const total = rows.length; rows = rows.slice(0, 400);
    const date = (lab, v, on) => h('label', { class: 'field' }, h('span', null, lab), h('input', { class: 'inp', type: 'date', value: ymd(v), onchange: (e) => { const t = new Date(e.target.value + 'T12:00:00').getTime(); if (Number.isFinite(t)) { on(t); draw(); } } }));
    wrap.replaceChildren(
      h('div', { class: 'card' }, h('b', null, '🗓 Filtrele'), h('div', { class: 'two' }, date('Başlangıç', logFrom, (t) => { logFrom = t; }), date('Bitiş', logTo, (t) => { logTo = t; })),
        h('small', { style: { color: 'var(--mut)' } }, 'FİLTRELE'), h('div', { class: 'logchips' }, chips.map(([k, lab, n]) => h('button', { class: 'chip' + (logType === k ? ' on' : ''), onclick: () => { logType = k; logFocus = null; draw(); } }, lab, h('span', { class: 'n' }, n)))),
        h('input', { class: 'inp', placeholder: 'Ara (işlem, kişi, ürün…)', value: logQ, style: { marginTop: '10px' }, oninput: (e) => { logQ = e.target.value; clearTimeout(draw.t); draw.t = setTimeout(() => { const p = e.target.selectionStart; draw(); const n = wrap.querySelector('input[placeholder^="Ara"]'); if (n) { n.focus(); n.setSelectionRange(p, p); } }, 250); } })),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '8px 2px' } }, h('span', null, h('b', { style: { color: 'var(--or2,#C8841B)' } }, total), ' Kayıt', total > 400 ? ' (son 400 gösteriliyor, tamamı İndir ile)' : ''),
        can('ust') && total ? h('button', { class: 'btn danger', style: { marginRight: '8px' }, onclick: () => delLogs(inRange.filter((l) => !logType || logGroup(l) === logType).filter((l) => !logQ || norm(`${l.action} ${l.detail} ${l.staff}`).includes(norm(logQ))).map((l) => l.id), draw) }, '🗑 Listelenenleri temizle') : null,
        h('button', { class: 'btn', onclick: () => { const all = d.logs.filter((l) => l.at >= from && l.at <= to).filter((l) => !logType || logGroup(l) === logType).sort((a, b) => b.at - a.at); saveTextFile('loglar.csv', '\ufeff' + [['Zaman', 'Kişi', 'İşlem', 'Ayrıntı'], ...all.map((l) => [dateText(l.at) + ' ' + timeText(l.at), l.staff, l.action, l.detail])].map((r) => r.map((x) => `"${String(x == null ? '' : x).replace(/"/g, '""')}"`).join(';')).join('\n')); } }, '⬇ İndir')),
      h('div', { class: 'card' }, h('b', null, 'Loglar'), rows.length ? rows.map((l) => h('div', { id: 'log-' + l.id, class: 'logrow' + (isCancelLog(l) ? ' bad' : '') + (logFocus === l.id ? ' focus' : '') }, h('span', { class: 'av' }, (l.staff || '?').slice(0, 1).toLocaleUpperCase('tr')),
        h('div', { style: { flex: 1 } }, h('b', null, l.staff || '—'), ' ', h('span', null, l.action), l.detail ? h('span', { class: 'tag', style: { marginLeft: '6px' } }, l.detail) : null), h('small', { class: 'when' }, dateText(l.at) + ' ' + timeText(l.at)), can('ust') ? h('span', { class: 'logact' }, h('button', { class: 'btn sm', title: 'Düzenle', onclick: () => editLog(l, draw) }, '✎'), h('button', { class: 'btn sm danger', title: 'Sil', onclick: () => delLogs([l.id], draw) }, '🗑')) : null)) : h('div', { class: 'hint' }, 'Bu aralıkta kayıt yok.')));
  }
  draw();
  if (logFocus) { const id = logFocus; setTimeout(() => { const el = document.getElementById('log-' + id); if (el) el.scrollIntoView({ block: 'center' }); }, 60); }
  return h('div', { class: 'main' }, h('h2', { style: { margin: '0 0 4px' } }, 'Loglar'), h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }, 'Kim, ne zaman, ne yaptı. Kayıtlar silinemez; en fazla 20.000 kayıt saklanır.'), wrap);
}

// ---------------- Görevler ----------------
let taskTab = 'acik';
export function renderTasks() {
  const d = getData();
  const list = d.tasks.filter((t) => (taskTab === 'acik' ? !t.done : t.done)).sort((a, b) => b.at - a.at);
  return h('div', { class: 'main' }, h('h2', { style: { margin: '0 0 4px' } }, 'Görevler'), h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }, 'Günlük işler: temizlik, stok sayımı, açılış-kapanış kontrolü…'),
    h('div', { class: 'tools' }, h('button', { class: 'btn' + (taskTab === 'acik' ? ' primary' : ''), onclick: () => { taskTab = 'acik'; go(location.hash); } }, 'Yapılacaklar'), h('button', { class: 'btn' + (taskTab === 'bitti' ? ' primary' : ''), onclick: () => { taskTab = 'bitti'; go(location.hash); } }, 'Tamamlananlar'),
      h('span', { style: { flex: 1 } }), h('button', { class: 'btn gold', onclick: async () => { const v = await promptBox({ title: 'Yeni görev', label: 'Ne yapılacak?', placeholder: 'Örn. Buzdolabı temizliği' }); if (!v || !v.trim()) return; const who = d.staff.filter((s) => s.active !== false).map((s) => s.name); let a = ''; if (who.length > 1) { a = (await promptBox({ title: 'Kime verilsin?', label: 'Personel adı (boş = herkes)', value: '', placeholder: who.join(', ') })) || ''; } mutate((x) => { x.tasks.push({ id: uid(), title: v.trim(), assignee: a.trim(), done: false, at: Date.now() }); }); } }, '+ Görev ekle')),
    h('div', { class: 'card' }, list.length ? list.map((t) => h('div', { class: 'task' + (t.done ? ' done' : '') }, toggle(t.done, (v) => { mutate((x) => { const k = x.tasks.find((z) => z.id === t.id); k.done = v; k.doneAt = v ? Date.now() : null; }); logAct(v ? 'Görev tamamlandı' : 'Görev geri açıldı', t.title); }), h('div', { style: { flex: 1 } }, h('b', null, t.title), t.assignee ? h('small', { style: { display: 'block', color: 'var(--mut)' } }, t.assignee) : null), h('button', { class: 'btn sm', onclick: () => mutate((x) => { x.tasks = x.tasks.filter((z) => z.id !== t.id); }) }, 'Sil'))) : h('div', { class: 'hint' }, taskTab === 'acik' ? 'Yapılacak görev yok. 🎉' : 'Tamamlanan görev yok.')));
}
void ticketTotal; void tlShort; void S; void icon;
