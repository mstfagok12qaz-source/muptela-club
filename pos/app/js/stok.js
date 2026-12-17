// Stok ve reçeteler (Club ile ortak veri: stockItems, recipes, stockMoves, menuItems).
// Miktarlar 1/1000 birim (milli) cinsinden tam sayıdır. Hareketler silinmez; hata "Düzelt" ile ters hareketle giderilir.
// İkram / zayi / fire para hesabına GİRMEZ; yalnızca stoktan düşer. Yazma yalnızca müdür/yönetici.
import { h, tl, parseTL } from './util.js';
import { toast, openModal, confirmBox, field } from './ui.js';
import { cloudOn, cloudList, cloudQuery, cloudCommit, newDocId, cloudStaffInfo } from './cloud.js';
import { can2 } from './auth.js';

export const STOCK_UNITS = ['kg', 'gr', 'lt', 'ml', 'adet', 'paket', 'koli', 'kasa', 'düzine'];
const MOVE_KIND = { satis: 'Satış', ikram: 'İkram', zayi: 'Zayi', fire: 'Fire', giris: 'Stok girişi', sayim: 'Sayım düzeltmesi', iptal: 'Düzeltme', transfer: 'Depo transferi' };
const OUT_KINDS = ['satis', 'ikram', 'zayi', 'fire'];
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const prevMonthStart = (d) => { let y = Number(d.slice(0, 4)); let m = Number(d.slice(5, 7)) - 1; if (m < 1) { m = 12; y -= 1; } return `${y}-${String(m).padStart(2, '0')}-01`; };
const monthRange = (ym) => { const [y, m] = ym.split('-').map(Number); return [`${ym}-01`, `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`]; };
const trDate = (d) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d || '');
const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: val === v }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
const tag = (t) => h('span', { class: 'tag' }, t);

// "1,5" / "1.5" -> 1500 (milli). Nokta yalnızca virgül de varsa binlik ayracı sayılır.
export function parseQty(s) {
  let t = String(s == null ? '' : s).trim().replace(/\s/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 1000) : NaN;
}
export const costOf = (qtyMilli, costKurus) => Math.round(Math.abs(qtyMilli) * (costKurus || 0) / 1000);
export const fmtQty = (m) => (m / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 3 });
const errMsg = (e) => { const m = (e && e.message) || 'Hata'; return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.' : m; };

const M = { tab: 'durum', data: null, moves: null, ym: todayStr().slice(0, 7), err: '', loading: false, seq: 0, filt: 'hepsi', q: '', rsel: '', rlines: [], rid: '' };
let root = null;
const staffNow = () => { const s = cloudStaffInfo(); return { uid: (s && s.uid) || '', name: (s && s.name) || '' }; };
const canWrite = () => { const s = cloudStaffInfo(); return !!s && ['admin', 'manager'].includes(s.role); };

export function auditOp(detail, targetId = '') { const s = staffNow(); return { type: 'set', path: 'auditLogs/' + newDocId(), data: { action: 'muhasebe', detail: String(detail).slice(0, 300), targetId, staffId: s.uid, staffName: s.name }, time: ['createdAt'] }; }
// Bir stok hareketi: hareket kaydı + stok miktarları (tek işlemde).
export function moveOps({ date, kind, menuItem, portions, lines, note, ofKind, costUpdate }) {
  const s = staffNow(); const agg = new Map();
  lines.forEach((l) => { const o = agg.get(l.stockItemId) || { ...l, deltaMilli: 0 }; o.deltaMilli += l.deltaMilli; agg.set(l.stockItemId, o); });
  const ls = [...agg.values()].map((l) => ({ stockItemId: l.stockItemId, name: l.name, unit: l.unit, deltaMilli: l.deltaMilli, ...(l.costKurus > 0 ? { costKurus: l.costKurus } : {}) }));
  const data = { date, kind, lines: ls, note: String(note || '').slice(0, 200), createdBy: s.uid, createdByName: s.name };
  if (ofKind) data.ofKind = ofKind;
  if (menuItem) { data.menuItemId = menuItem.id; data.menuItemName = menuItem.name; data.portions = portions; }
  return [
    { type: 'set', path: 'stockMoves/' + newDocId(), data, time: ['createdAt'] },
    ...ls.map((l) => ({ type: 'update', path: 'stockItems/' + l.stockItemId, data: costUpdate && costUpdate[l.stockItemId] > 0 ? { costKurus: costUpdate[l.stockItemId] } : {}, time: ['updatedAt'], inc: { qtyMilli: l.deltaMilli } })),
    auditOp(`Stok: ${MOVE_KIND[kind]}${menuItem ? ` ${menuItem.name} × ${portions}` : ''} (${date})`),
  ];
}

async function load(keep) {
  const my = ++M.seq; M.loading = true; M.err = ''; paint();
  try {
    const [items, recipes, menu, depots] = await Promise.all([cloudList('stockItems'), cloudList('recipes'), cloudList('menuItems'), cloudList('stockDepots').catch(() => [])]);
    let moves = M.moves;
    if (['hareket', 'karlilik', 'depo'].includes(M.tab) || !moves) {
      const [f0, to] = monthRange(M.ym); const s = cloudStaffInfo(); const lim = s && s.role !== 'owner' ? prevMonthStart(todayStr()) : ''; const from = lim && f0 < lim ? lim : f0;
      moves = await cloudQuery('stockMoves', [['date', 'GREATER_THAN_OR_EQUAL', from], ['date', 'LESS_THAN_OR_EQUAL', to < from ? from : to]]);
    }
    if (my !== M.seq) return;
    M.data = { items, recipes, menu, depots }; M.moves = moves;
  } catch (e) { if (my !== M.seq) return; M.err = errMsg(e); }
  M.loading = false; paint();
}
const run = async (ops, okMsg, after) => { try { await cloudCommit(ops); if (okMsg) toast(okMsg); if (after) after(); await load(true); return true; } catch (e) { toast(errMsg(e), 'err'); return false; } };

// ---------- Stok durumu ----------
function viewStatus() {
  const items = M.data.items; const today = todayStr();
  const sorted = items.slice().sort((a, b) => (a.active === false) - (b.active === false) || String(a.name).localeCompare(String(b.name), 'tr'));
  const act = sorted.filter((x) => x.active !== false);
  const low = act.filter((x) => x.minMilli > 0 && x.qtyMilli <= x.minMilli);
  const valueOf = (x) => (x.qtyMilli > 0 ? costOf(x.qtyMilli, x.costKurus) : 0);
  const total = act.reduce((t, x) => t + valueOf(x), 0); const inStock = act.filter((x) => x.qtyMilli > 0).length; const noCost = act.filter((x) => x.qtyMilli > 0 && !(x.costKurus > 0)).length;
  const q = String(M.q || '').trim().toLocaleLowerCase('tr');
  const rows = sorted.filter((x) => {
    if (q && !String(x.name).toLocaleLowerCase('tr').includes(q)) return false;
    if (M.filt === 'stoklu') return x.qtyMilli > 0; if (M.filt === 'stoksuz') return x.qtyMilli <= 0;
    if (M.filt === 'azalan') return x.active !== false && x.minMilli > 0 && x.qtyMilli <= x.minMilli; return true;
  });
  const qi = h('input', { class: 'inp', placeholder: 'Stok kalemi ara…', value: M.q, style: { maxWidth: '240px' } });
  qi.addEventListener('input', () => { M.q = qi.value; const pos = qi.selectionStart; paint(); const n = root.querySelector('input[placeholder="Stok kalemi ara…"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
  const kpi = (v, l, bg) => h('div', { class: 'stat', style: { background: bg } }, h('b', { style: { fontSize: '19px' } }, v), h('small', null, l));
  return h('div', null,
    low.length ? h('p', { class: 'hint', style: { color: '#b3402a' } }, 'Azalan stok: ' + low.map((x) => `${x.name} (${fmtQty(x.qtyMilli)} ${x.unit})`).join(', ')) : null,
    h('div', { class: 'stats' }, kpi(tl(total), `Envanter değeri${noCost ? ` (${noCost} kalemin maliyeti yok)` : ''}`, '#8a6a1f'), kpi(String(act.length), 'Aktif kalem', '#3a5a8c'), kpi(String(inStock), 'Stoklu', '#2f7d4f'), kpi(String(act.length - inStock), 'Stoksuz', act.length - inStock ? '#b3402a' : '#6b7280'), kpi(String(low.length), 'Azalan', low.length ? '#b3402a' : '#6b7280')),
    h('div', { class: 'tools' }, qi, ...[['hepsi', 'Tümü'], ['stoklu', 'Stoklu'], ['stoksuz', 'Stoksuz'], ['azalan', 'Azalan']].map(([k, l]) => h('button', { class: 'btn sm' + (M.filt === k ? ' primary' : ''), onclick: () => { M.filt = k; paint(); } }, l)),
      canWrite() ? h('button', { class: 'btn primary', onclick: () => itemModal() }, '+ Yeni stok kalemi') : null,
      canWrite() ? h('button', { class: 'btn', onclick: () => opModal('giris') }, 'Stok girişi / sayım') : null,
      canWrite() ? h('button', { class: 'btn', onclick: () => opModal('atik') }, 'Atık (zayi/fire)') : null),
    rows.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Kalem', 'Stok', 'Birim maliyet', 'Değer', 'Alt sınır', ''].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((x) => { const isLow = x.active !== false && x.minMilli > 0 && x.qtyMilli <= x.minMilli;
        return h('tr', { class: x.active === false ? 'off' : '' }, h('td', null, h('b', null, x.name), x.active === false ? ' (pasif)' : ''),
          h('td', { style: { color: x.qtyMilli < 0 || isLow ? '#b3402a' : 'inherit' } }, h('b', null, fmtQty(x.qtyMilli)), ' ' + x.unit),
          h('td', null, x.costKurus > 0 ? `${tl(x.costKurus)} / ${x.unit}` : h('span', { style: { color: '#b3402a' } }, 'girilmedi'), canWrite() ? h('button', { class: 'btn sm', style: { marginLeft: '6px' }, onclick: () => costModal(x) }, 'Düzenle') : null),
          h('td', null, x.qtyMilli > 0 && x.costKurus > 0 ? tl(valueOf(x)) : '—'), h('td', null, x.minMilli ? `${fmtQty(x.minMilli)} ${x.unit}` : '—'),
          h('td', null, canWrite() ? h('button', { class: 'btn sm', onclick: () => run([{ type: 'update', path: 'stockItems/' + x.id, data: { active: x.active === false }, time: ['updatedAt'] }, auditOp(`Stok kalemi ${x.name} → ${x.active === false ? 'aktif' : 'pasif'}`, x.id)]) }, x.active === false ? 'Aktif et' : 'Pasife al') : null)); }))) : h('div', { class: 'hint' }, items.length ? 'Bu filtreye uyan kalem yok.' : 'Henüz stok kalemi yok. "Yeni stok kalemi" ile hammaddeleri ekleyin.'),
    h('p', { class: 'hint' }, 'Birim maliyet ürün karlılığı için gereklidir (ör. süt: 45 ₺ / lt). Reçetesi olan ürünlerin satış / ikram / zayi / fire kaydıyla stok otomatik düşer.'));
}
function costModal(x) {
  const i = h('input', { class: 'inp', inputmode: 'decimal', value: x.costKurus > 0 ? (x.costKurus / 100).toFixed(2).replace('.', ',') : '', placeholder: '0,00' });
  const mo = openModal({ title: `${x.name} · birim maliyet`, body: field(`1 ${x.unit} maliyeti (₺)`, i), footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async () => {
    const v = i.value.trim() ? parseTL(i.value) : 0; if (i.value.trim() && !(v > 0)) { toast('Birim maliyeti geçerli yazın (örn. 85,50).', 'err'); return; }
    if (await run([{ type: 'update', path: 'stockItems/' + x.id, data: { costKurus: v }, time: ['updatedAt'] }, auditOp(`Stok maliyeti: ${x.name} → ${tl(v)} / ${x.unit}`, x.id)], 'Birim maliyet kaydedildi.')) mo.close(); } }, 'Kaydet')] });
}
function itemModal() {
  const f = { name: '', unit: 'kg', qty: '', min: '' }; let busy = false;
  const mk = (k, ph) => h('input', { class: 'inp', placeholder: ph || '', oninput: (e) => { f[k] = e.target.value; } });
  const mo = openModal({ title: 'Yeni stok kalemi', body: h('div', null, field('Ad', mk('name', 'Süt, Un, Fıstık…')), h('div', { class: 'two' }, field('Birim', sel(STOCK_UNITS.map((u) => [u, u]), 'kg', (v) => { f.unit = v; })), field('Şu anki stok', mk('qty', '0'))), field('Alt sınır (uyarı)', mk('min', '0'))),
    footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
      if (busy) return; const q = f.qty.trim() ? parseQty(f.qty) : 0; const mn = f.min.trim() ? parseQty(f.min) : 0; const name = f.name.trim().slice(0, 60);
      if (name.length < 2) { toast('Stok kalemi adı yazın.', 'err'); return; }
      if (!Number.isFinite(q) || !Number.isFinite(mn) || mn < 0 || Math.abs(q) > 1e9) { toast('Miktarı sayı olarak yazın (örn. 12,5).', 'err'); return; }
      if (M.data.items.some((x) => String(x.name).toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'))) { toast('Bu isimde bir stok kalemi var.', 'err'); return; }
      busy = true; ev.target.disabled = true; const id = newDocId(); const s = staffNow();
      const ops = [{ type: 'set', path: 'stockItems/' + id, data: { name, unit: f.unit, qtyMilli: q, minMilli: mn, active: true, createdBy: s.uid }, time: ['createdAt', 'updatedAt'] }];
      if (q !== 0) ops.push({ type: 'set', path: 'stockMoves/' + newDocId(), data: { date: todayStr(), kind: 'giris', lines: [{ stockItemId: id, name, unit: f.unit, deltaMilli: q }], note: 'Açılış stoku', createdBy: s.uid, createdByName: s.name }, time: ['createdAt'] });
      ops.push(auditOp(`Stok kalemi eklendi: ${name} (${f.unit})`, id));
      if (await run(ops, 'Stok kalemi eklendi.')) mo.close(); else { busy = false; ev.target.disabled = false; } } }, 'Kalem ekle')] });
}
function opModal(mode) {
  const today = todayStr(); const act = M.data.items.filter((x) => x.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
  const f = { item: '', kind: mode === 'atik' ? 'zayi' : 'giris', qty: '', price: '', date: today, note: '' }; let busy = false; const body = h('div');
  const draw = () => {
    const pool = mode === 'atik' ? act.filter((x) => x.qtyMilli > 0) : act; const it = pool.find((x) => x.id === f.item);
    body.replaceChildren(...[
      mode === 'atik' ? h('p', { class: 'hint' }, 'Bozulan, dökülen veya atılan hammaddeyi stoktan düşer. Para hesabına girmez; Hareketler sekmesinde görünür.') : h('p', { class: 'hint' }, 'Mal aldığınızda "Giriş" yapın. Raftaki gerçek miktarı sayınca "Sayım" seçip sayılan toplam miktarı yazın; fark otomatik düzeltilir.'),
      field('Stok kalemi', sel([['', 'Seçin…'], ...pool.map((x) => [x.id, `${x.name} (${fmtQty(x.qtyMilli)} ${x.unit})`])], f.item, (v) => { f.item = v; draw(); })),
      field('İşlem', mode === 'atik' ? sel([['zayi', 'Zayi (bozuldu, döküldü)'], ['fire', 'Fire (hazırlıkta kayıp)']], f.kind, (v) => { f.kind = v; }) : sel([['giris', 'Giriş (gelen miktar)'], ['sayim', 'Sayım (sayılan toplam)']], f.kind, (v) => { f.kind = v; draw(); })),
      h('div', { class: 'two' }, field(`Miktar${it ? ` (${it.unit})` : ''}`, h('input', { class: 'inp', inputmode: 'decimal', value: f.qty, oninput: (e) => { f.qty = e.target.value; } })), field('Tarih', h('input', { type: 'date', class: 'inp', value: f.date, max: today, onchange: (e) => { f.date = e.target.value; } }))),
      mode !== 'atik' && f.kind === 'giris' ? field(`Birim alış fiyatı (₺, KDV hariç, isteğe bağlı)${it ? ` / ${it.unit}` : ''}`, h('input', { class: 'inp', inputmode: 'decimal', value: f.price, oninput: (e) => { f.price = e.target.value; } }), 'Yazarsanız kalemin birim maliyeti bu fiyata güncellenir.') : null,
      field('Not', h('input', { class: 'inp', maxlength: 200, value: f.note, oninput: (e) => { f.note = e.target.value; } }))].filter(Boolean));
  };
  draw();
  const mo = openModal({ title: mode === 'atik' ? 'Atık girişi (zayi / fire)' : 'Stok girişi / sayım', body, footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
    if (busy) return; const it = act.find((x) => x.id === f.item); if (!it) { toast('Stok kalemini seçin.', 'err'); return; }
    const q = parseQty(f.qty); if (!Number.isFinite(q) || q < 0 || q > 1e9) { toast('Miktarı sayı olarak yazın.', 'err'); return; }
    if (!f.date || f.date > todayStr()) { toast('Geçerli bir tarih seçin.', 'err'); return; }
    let delta; let costUpdate = null;
    if (mode === 'atik') { if (q <= 0) { toast('Atık miktarı sıfırdan büyük olmalı.', 'err'); return; } if (q > it.qtyMilli) { toast(`Stokta yalnızca ${fmtQty(it.qtyMilli)} ${it.unit} var; daha fazla atık girilemez. Önce sayım yapın.`, 'err'); return; } delta = -q; }
    else { if (f.kind === 'giris' && q === 0) { toast('Giriş miktarı 0 olamaz.', 'err'); return; } delta = f.kind === 'giris' ? q : q - it.qtyMilli; if (delta === 0) { toast('Sayım stokla aynı; kayıt gerekmiyor.', 'err'); return; }
      if (f.kind === 'giris' && f.price.trim()) { const pr = parseTL(f.price); if (!(pr > 0)) { toast('Birim fiyatı geçerli yazın veya boş bırakın.', 'err'); return; } costUpdate = { [it.id]: pr }; } }
    busy = true; ev.target.disabled = true;
    const ok = await run(moveOps({ date: f.date, kind: f.kind, lines: [{ stockItemId: it.id, name: it.name, unit: it.unit, deltaMilli: delta, costKurus: it.costKurus || 0 }], note: f.note, costUpdate }), `${it.name}: ${delta > 0 ? '+' : ''}${fmtQty(delta)} ${it.unit} kaydedildi.`);
    if (ok) mo.close(); else { busy = false; ev.target.disabled = false; } } }, 'Kaydet')] });
}

// ---------- Reçeteler ----------
function viewRecipes() {
  const { items, recipes, menu } = M.data; const act = items.filter((x) => x.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
  const dishes = menu.filter((m) => m.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr')); const rec = new Map(recipes.map((r) => [r.id, r]));
  const cur = menu.find((m) => m.id === M.rsel);
  const pick = (id) => { M.rsel = id; M.rlines = ((rec.get(id) || {}).lines || []).map((l) => ({ ...l })); paint(); };
  const unitOf = (id) => (items.find((x) => x.id === id) || {}).unit || '';
  const out = [h('p', { class: 'hint' }, '✓ işaretli ürünlerin reçetesi girilmiştir. Reçetesi olmayan ürün stoktan düşülemez.'),
    dishes.length ? h('div', { class: 'tools' }, dishes.map((m) => h('button', { class: 'btn sm' + (M.rsel === m.id ? ' primary' : ''), onclick: () => pick(m.id) }, m.name + (rec.has(m.id) ? ' ✓' : '')))) : h('div', { class: 'hint' }, 'Menüde ürün yok.')];
  if (cur) {
    const lines = M.rlines; const costSum = lines.reduce((a, l) => a + costOf(l.qtyMilli, (items.find((x) => x.id === l.stockItemId) || {}).costKurus), 0);
    const add = { item: '', qty: '' };
    const itemSel = sel([['', 'Hammadde seçin…'], ...act.map((x) => [x.id, `${x.name} (${x.unit})`])], '', (v) => { add.item = v; });
    const qtyI = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '1 porsiyonda miktar' , oninput: (e) => { add.qty = e.target.value; } });
    out.push(h('div', { class: 'card' }, h('b', null, `${cur.name} — 1 porsiyon reçetesi`),
      lines.length ? lines.map((l) => { const it = items.find((x) => x.id === l.stockItemId); return h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '6px 0', borderBottom: '1px solid #eee' } }, h('span', null, h('b', null, l.name), ` ${fmtQty(l.qtyMilli)} ${unitOf(l.stockItemId) || l.unit}${it && it.costKurus > 0 ? ' · ' + tl(costOf(l.qtyMilli, it.costKurus)) : ' · maliyet girilmedi'}`),
        canWrite() ? h('button', { class: 'btn sm', onclick: () => { M.rlines = lines.filter((x) => x.stockItemId !== l.stockItemId); paint(); } }, 'Çıkar') : null); }) : h('div', { class: 'hint' }, 'Henüz hammadde eklenmedi.'),
      lines.length ? h('p', { class: 'hint' }, h('b', null, `Porsiyon maliyeti ${tl(costSum)}`), ` · Satış fiyatı ${tl(cur.priceKurus || 0)}`) : null,
      canWrite() ? h('div', null, h('div', { class: 'two' }, itemSel, qtyI), act.length ? null : h('p', { class: 'hint' }, 'Önce Stok durumu sekmesinden hammadde ekleyin.'),
        h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => { const it = act.find((x) => x.id === add.item); const q = parseQty(add.qty); if (!it) { toast('Hammaddeyi seçin.', 'err'); return; } if (!Number.isFinite(q) || q <= 0 || q > 1e9) { toast('Bir porsiyon için miktarı yazın (örn. 0,15).', 'err'); return; } M.rlines = [...lines.filter((l) => l.stockItemId !== it.id), { stockItemId: it.id, name: it.name, unit: it.unit, qtyMilli: q }]; paint(); } }, 'Hammadde ekle'),
          h('button', { class: 'btn primary', onclick: async (ev) => { if (!lines.length) { toast('Reçetede en az bir hammadde olmalı.', 'err'); return; } ev.target.disabled = true; const s = staffNow();
            await run([{ type: 'set', path: 'recipes/' + cur.id, data: { menuItemId: cur.id, menuItemName: String(cur.name).slice(0, 80), lines: lines.map((l) => ({ stockItemId: l.stockItemId, name: l.name, unit: l.unit, qtyMilli: l.qtyMilli })), updatedBy: s.uid }, time: ['updatedAt'] }, auditOp(`Reçete kaydedildi: ${cur.name} (${lines.length} hammadde)`, cur.id)], 'Reçete kaydedildi.'); } }, 'Reçeteyi kaydet'),
          rec.has(cur.id) ? h('button', { class: 'btn danger', onclick: async () => { if (!(await confirmBox(`${cur.name} reçetesi silinsin mi? (Geçmiş stok hareketleri değişmez.)`, { danger: true, okText: 'Sil' }))) return; if (await run([{ type: 'delete', path: 'recipes/' + cur.id }, auditOp(`Reçete silindi: ${cur.name}`, cur.id)], 'Reçete silindi.')) { M.rlines = []; paint(); } } }, 'Reçeteyi sil') : null)) : null));
  }
  return h('div', null, ...out);
}

// ---------- Satış / ikram / zayi / fire ----------
function viewConsume() {
  if (!canWrite()) return h('p', { class: 'hint' }, 'Bu bölümü yalnızca müdür doldurur. Kayıtları Hareketler sekmesinden görebilirsiniz.');
  const { items, recipes, menu } = M.data; const rec = new Map(recipes.map((r) => [r.id, r])); const today = todayStr();
  const dishes = menu.filter((m) => m.active !== false && rec.has(m.id)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
  const f = M.cf || (M.cf = { kind: 'satis', date: today, menu: '', portions: '', note: '' }); const box = h('div');
  const draw = () => { const r = rec.get(f.menu); const n = Math.floor(Number(f.portions));
    box.replaceChildren(r && n >= 1 ? h('p', { class: 'hint' }, 'Stoktan düşecek: ' + r.lines.map((l) => `${l.name} ${fmtQty(l.qtyMilli * n)} ${l.unit}`).join(', ')) : h('span')); };
  const kindSel = sel(OUT_KINDS.map((k) => [k, MOVE_KIND[k]]), f.kind, (v) => { f.kind = v; });
  const menuSel = sel([['', 'Seçin…'], ...dishes.map((m) => [m.id, m.name])], f.menu, (v) => { f.menu = v; draw(); });
  draw();
  return h('div', { class: 'card' }, h('b', null, 'Satış / ikram / zayi / fire → stok düşümü'),
    h('p', { class: 'hint' }, 'İkram, zayi ve fire para hesabına girmez; yalnızca ürünün reçetesi üzerinden stoktan düşer. "Satış" ile günlük satılan adetleri girerek de stok düşürebilirsiniz.'),
    dishes.length ? null : h('div', { class: 'hint' }, 'Henüz reçetesi olan ürün yok. Reçeteler sekmesinden reçete girin.'),
    h('div', { class: 'two' }, field('İşlem', kindSel), field('Tarih', h('input', { type: 'date', class: 'inp', value: f.date, max: today, onchange: (e) => { f.date = e.target.value; } }))),
    h('div', { class: 'two' }, field('Ürün', menuSel), field('Adet (porsiyon)', h('input', { class: 'inp', inputmode: 'numeric', value: f.portions, oninput: (e) => { f.portions = e.target.value; draw(); } }))),
    box, field('Not', h('input', { class: 'inp', maxlength: 200, value: f.note, oninput: (e) => { f.note = e.target.value; } })),
    h('button', { class: 'btn primary', onclick: async (ev) => {
      const m = dishes.find((x) => x.id === f.menu); const r = rec.get(f.menu); const n = Math.floor(Number(f.portions));
      if (!m || !r) { toast('Reçetesi girilmiş bir ürün seçin.', 'err'); return; } if (!Number.isInteger(n) || n < 1 || n > 10000) { toast('Adet (porsiyon) tam sayı olmalı.', 'err'); return; }
      if (!f.date || f.date > todayStr()) { toast('Geçerli bir tarih seçin.', 'err'); return; }
      const bad = r.lines.find((l) => !items.some((x) => x.id === l.stockItemId)); if (bad) { toast(`Reçetedeki "${bad.name}" stok kalemi bulunamadı; reçeteyi güncelleyin.`, 'err'); return; }
      ev.target.disabled = true;
      const ok = await run(moveOps({ date: f.date, kind: f.kind, menuItem: m, portions: n, lines: r.lines.map((l) => ({ stockItemId: l.stockItemId, name: l.name, unit: l.unit, deltaMilli: -l.qtyMilli * n, costKurus: (items.find((x) => x.id === l.stockItemId) || {}).costKurus || 0 })), note: f.note }), `${m.name} × ${n} (${MOVE_KIND[f.kind]}) stoktan düşüldü.`);
      if (ok) { f.portions = ''; f.note = ''; paint(); } else ev.target.disabled = false; } }, 'Stoktan düş'));
}

// ---------- Hareketler ----------
function viewMoves() {
  const today = todayStr(); const rows = (M.moves || []).slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const mi = h('input', { type: 'month', class: 'inp', value: M.ym, max: today.slice(0, 7), style: { width: '170px' } });
  mi.addEventListener('change', () => { if (mi.value) { M.ym = mi.value; M.moves = null; load(); } });
  return h('div', null, h('div', { class: 'tools' }, mi),
    rows.length ? rows.map((x) => h('div', { class: 'card', style: { marginBottom: '8px', display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center' } },
      h('div', null, h('b', null, (MOVE_KIND[x.kind] || x.kind) + (x.menuItemName ? ` · ${x.menuItemName}${x.portions ? ` × ${x.portions}` : ''}` : '')),
        h('div', { class: 'hint', style: { margin: 0 } }, `${trDate(x.date)} · ${(x.lines || []).map((l) => `${l.name} ${l.deltaMilli > 0 && x.kind !== 'transfer' ? '+' : ''}${fmtQty(l.deltaMilli)} ${l.unit}`).join(', ')}${x.note ? ' · ' + x.note : ''} · ${x.createdByName || ''}`)),
      canWrite() && x.kind !== 'iptal' && x.kind !== 'transfer' ? h('button', { class: 'btn sm', onclick: async () => {
        if (!(await confirmBox('Bu hareket düzeltilsin mi? Kayıt silinmez; ters yönde düzeltme hareketi eklenir.', { okText: 'Düzelt' }))) return;
        await run(moveOps({ date: todayStr(), kind: 'iptal', ofKind: x.kind, menuItem: x.menuItemId ? { id: x.menuItemId, name: x.menuItemName } : null, portions: x.portions, lines: (x.lines || []).map((l) => ({ ...l, deltaMilli: -l.deltaMilli })), note: `Düzeltme (${x.date} ${MOVE_KIND[x.kind]})` }), 'Düzeltme hareketi eklendi.', () => { M.moves = null; }); } }, 'Düzelt') : null)) : h('div', { class: 'hint' }, 'Bu ay için stok hareketi yok.'));
}

// ---------- Ürün karlılığı ----------
function monthBar() { const mi = h('input', { type: 'month', class: 'inp', value: M.ym, max: todayStr().slice(0, 7), style: { width: '170px' } }); mi.addEventListener('change', () => { if (mi.value) { M.ym = mi.value; M.moves = null; load(); } }); return mi; }
function viewProfit() {
  const { items, recipes, menu } = M.data; const cost = new Map(items.map((x) => [x.id, x.costKurus || 0])); const rec = new Map(recipes.map((r) => [r.id, r]));
  const m = new Map(); const get = (id, name) => { if (!m.has(id)) m.set(id, { id, name, sold: 0, soldCost: 0, lossCost: 0, lossQty: { ikram: 0, zayi: 0, fire: 0 }, noCost: false }); return m.get(id); };
  (M.moves || []).forEach((x) => { if (!x.menuItemId) return; const k = x.kind === 'iptal' ? x.ofKind : x.kind; if (!['satis', 'ikram', 'zayi', 'fire'].includes(k)) return; const sign = x.kind === 'iptal' ? -1 : 1; const r = get(x.menuItemId, x.menuItemName);
    const c = (x.lines || []).reduce((a, l) => { const u = l.costKurus > 0 ? l.costKurus : cost.get(l.stockItemId) || 0; if (!u) r.noCost = true; return a + costOf(l.deltaMilli, u); }, 0);
    if (k === 'satis') { r.sold += sign * (x.portions || 0); r.soldCost += sign * c; } else { r.lossQty[k] += sign * (x.portions || 0); r.lossCost += sign * c; } });
  const rows = [...m.values()].map((r) => { const mi = menu.find((q) => q.id === r.id); const price = (mi && mi.priceKurus) || 0; const net = Math.round(price * 10 / 11) * r.sold; const profit = net - r.soldCost - r.lossCost; return { ...r, net, profit, pct: net > 0 ? Math.round(profit * 100 / net) : null }; }).sort((a, b) => b.profit - a.profit);
  const tot = rows.reduce((a, r) => ({ net: a.net + r.net, cost: a.cost + r.soldCost, loss: a.loss + r.lossCost, profit: a.profit + r.profit }), { net: 0, cost: 0, loss: 0, profit: 0 });
  const missing = items.filter((x) => x.active !== false && !(x.costKurus > 0)); const noRec = menu.filter((q) => q.active !== false && !rec.has(q.id)).length;
  return h('div', null, h('div', { class: 'tools' }, monthBar()),
    missing.length ? h('p', { class: 'hint', style: { color: '#b3402a' } }, `Birim maliyeti girilmemiş kalemler var (${missing.slice(0, 6).map((x) => x.name).join(', ')}${missing.length > 6 ? '…' : ''}). Bunlar maliyete 0 girer; "Stok durumu"ndan maliyetlerini yazın.`) : null,
    rows.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ürün', 'Satılan', 'Net satış', 'Maliyet', 'İkram/zayi/fire', 'Kâr', 'Kâr %'].map((x) => h('th', null, x)))),
      h('tbody', null, rows.map((r) => h('tr', null, h('td', null, h('b', null, r.name), r.noCost ? h('small', null, ' (eksik maliyet)') : null), h('td', null, String(r.sold)), h('td', null, tl(r.net)), h('td', null, tl(r.soldCost)),
        h('td', null, r.lossCost ? `${tl(r.lossCost)} (${['ikram', 'zayi', 'fire'].filter((k) => r.lossQty[k]).map((k) => `${MOVE_KIND[k]} ${r.lossQty[k]}`).join(', ')})` : '—'), h('td', { style: { color: r.profit < 0 ? '#b3402a' : 'inherit' } }, h('b', null, tl(r.profit))), h('td', null, r.pct === null ? '—' : `%${r.pct}`)))),
      h('tfoot', null, h('tr', null, h('td', null, h('b', null, 'Toplam')), h('td'), h('td', null, h('b', null, tl(tot.net))), h('td', null, h('b', null, tl(tot.cost))), h('td', null, h('b', null, tl(tot.loss))), h('td', null, h('b', null, tl(tot.profit))), h('td', null, h('b', null, tot.net > 0 ? `%${Math.round(tot.profit * 100 / tot.net)}` : '—')))))
      : h('div', { class: 'hint' }, 'Bu ay reçeteli ürün için satış / fire kaydı yok. "Satış / ikram / zayi" sekmesinden satılan adetleri girin.'),
    h('p', { class: 'hint' }, `Net satış = menü fiyatı (KDV %10 hariç) × satılan adet. Kâr = net satış − reçete maliyeti − ikram/zayi/fire maliyeti. Kart komisyonu ve sabit giderler dahil değildir.${noRec ? ` Reçetesi girilmemiş ${noRec} ürün bu tabloda yer almaz.` : ''}`));
}

// ---------- Depolar ve depolar arası transfer ----------
const MAIN_DEPOT = 'main'; const DS = { view: MAIN_DEPOT, f: { item: '', from: MAIN_DEPOT, to: '', qty: '', note: '' } };
const depotQtyOf = (it, id) => (id === MAIN_DEPOT ? it.qtyMilli - Object.values(it.depotQty || {}).reduce((t, v) => t + (v || 0), 0) : (it.depotQty || {})[id] || 0);
function viewDepots() {
  const { items, depots } = M.data; const act = depots.filter((d) => d.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr')); const all = [{ id: MAIN_DEPOT, name: 'Ana depo' }, ...act];
  const nameOf = (id) => (all.find((d) => d.id === id) || depots.find((d) => d.id === id) || {}).name || id;
  const live = items.filter((x) => x.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr')); if (!all.some((d) => d.id === DS.view)) DS.view = MAIN_DEPOT;
  const rows = live.filter((x) => depotQtyOf(x, DS.view) !== 0); const moves = (M.moves || []).filter((x) => x.kind === 'transfer').sort((a, b) => (a.date < b.date ? 1 : -1));
  const f = DS.f; const dn = h('input', { class: 'inp', maxlength: 40, placeholder: 'Bar deposu, Mutfak, Soğuk oda…' }); const q = h('input', { class: 'inp', inputmode: 'decimal', value: f.qty, oninput: (e) => { f.qty = e.target.value; } });
  const itemSel = sel([['', 'Seçin…'], ...live.filter((x) => x.qtyMilli > 0).map((x) => [x.id, `${x.name} (${fmtQty(x.qtyMilli)} ${x.unit})`])], f.item, (v) => { f.item = v; paint(); });
  return h('div', null, h('div', { class: 'tools' }, monthBar(), h('span', { class: 'tag' }, `${all.length} depo`), h('span', { class: 'tag' }, `Bu ay ${moves.length} transfer`)),
    h('div', { class: 'tools' }, all.map((d) => h('button', { class: 'btn' + (DS.view === d.id ? ' primary' : ''), onclick: () => { DS.view = d.id; paint(); } }, d.name))),
    rows.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Kalem', 'Bu depoda', 'Toplam stok'].map((x) => h('th', null, x)))), h('tbody', null, rows.map((x) => h('tr', null, h('td', null, h('b', null, x.name)), h('td', { style: { color: depotQtyOf(x, DS.view) < 0 ? '#b3402a' : 'inherit' } }, `${fmtQty(depotQtyOf(x, DS.view))} ${x.unit}`), h('td', null, `${fmtQty(x.qtyMilli)} ${x.unit}`))))) : h('div', { class: 'hint' }, 'Bu depoda stok yok.'),
    h('p', { class: 'hint' }, 'Ana depo, toplam stoktan diğer depolardaki miktarlar çıkarılarak hesaplanır. Satış, ikram ve zayi toplam stoktan düşer; ana depo eksiye inerse "Sayım" ile düzeltin.'),
    canWrite() ? h('div', { class: 'card' }, h('b', null, 'Depolar arası transfer'), h('p', { class: 'hint' }, 'Toplam stok ve envanter değeri değişmez; yalnızca malın hangi depoda olduğu kaydedilir. Kayıt silinmez; yanlışsa ters yönde transfer yapın.'),
      h('div', { class: 'two' }, field('Stok kalemi', itemSel), field('Miktar', q)), h('div', { class: 'two' }, field('Nereden', sel(all.map((d) => [d.id, d.name]), f.from, (v) => { f.from = v; if (f.to === v) f.to = ''; paint(); })), field('Nereye', sel([['', 'Seçin…'], ...all.filter((d) => d.id !== f.from).map((d) => [d.id, d.name])], f.to, (v) => { f.to = v; }))),
      field('Not', h('input', { class: 'inp', maxlength: 200, value: f.note, oninput: (e) => { f.note = e.target.value; } })),
      h('button', { class: 'btn primary', onclick: async (ev) => {
        const it = live.find((x) => x.id === f.item); if (!it) return toast('Stok kalemini seçin.', 'err'); if (!f.to) return toast('Hedef depoyu seçin.', 'err'); if (f.from === f.to) return toast('Kaynak ve hedef depo aynı olamaz.', 'err');
        const qty = parseQty(f.qty); if (!Number.isFinite(qty) || qty <= 0 || qty > 1e9) return toast('Miktarı sayı olarak yazın (örn. 2,5).', 'err'); const have = depotQtyOf(it, f.from);
        if (qty > have) return toast(`${nameOf(f.from)} içinde ${fmtQty(Math.max(0, have))} ${it.unit} ${it.name} var; daha fazlası taşınamaz.`, 'err');
        const s = staffNow(); const inc = {}; if (f.from !== MAIN_DEPOT) inc['depotQty.' + f.from] = -qty; if (f.to !== MAIN_DEPOT) inc['depotQty.' + f.to] = qty; ev.target.disabled = true;
        const ok = await run([{ type: 'update', path: 'stockItems/' + it.id, data: {}, time: ['updatedAt'], inc },
          { type: 'set', path: 'stockMoves/' + newDocId(), data: { date: todayStr(), kind: 'transfer', fromDepot: f.from, toDepot: f.to, fromDepotName: nameOf(f.from), toDepotName: nameOf(f.to), lines: [{ stockItemId: it.id, name: it.name, unit: it.unit, deltaMilli: qty }], note: f.note.trim().slice(0, 200), createdBy: s.uid, createdByName: s.name }, time: ['createdAt'] },
          auditOp(`Depo transferi: ${it.name} ${fmtQty(qty)} ${it.unit} (${nameOf(f.from)} → ${nameOf(f.to)})`, it.id)], `${it.name}: ${fmtQty(qty)} ${it.unit} taşındı.`, () => { f.qty = ''; f.note = ''; }); if (!ok) ev.target.disabled = false; } }, 'Transfer et')) : null,
    canWrite() ? h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Depolar'), h('div', { class: 'hint' }, 'Ana depo her zaman vardır.'),
      depots.sort((a, b) => (a.active === false) - (b.active === false)).map((d) => h('div', { style: { display: 'flex', justifyContent: 'space-between', margin: '6px 0' } }, h('span', null, d.name + (d.active === false ? ' (pasif)' : '')),
        h('button', { class: 'btn sm', onclick: async () => { if (d.active !== false && items.some((x) => depotQtyOf(x, d.id) !== 0)) return toast(`"${d.name}" içinde stok var. Önce tüm stoğu başka depoya taşıyın.`, 'err');
          await run([{ type: 'update', path: 'stockDepots/' + d.id, data: { active: d.active === false }, time: ['updatedAt'] }, auditOp(`Depo ${d.name} → ${d.active === false ? 'aktif' : 'pasif'}`, d.id)], 'Güncellendi.'); } }, d.active === false ? 'Aktif et' : 'Pasife al'))),
      h('div', { class: 'tools' }, dn, h('button', { class: 'btn primary', onclick: async () => { const n = dn.value.trim(); if (n.length < 2) return toast('Depo adını yazın.', 'err'); if (all.some((d) => String(d.name).toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) return toast('Bu isimde bir depo var.', 'err'); if (act.length >= 15) return toast('En fazla 15 ek depo tanımlanabilir.', 'err');
        const s = staffNow(); const id = newDocId(); await run([{ type: 'set', path: 'stockDepots/' + id, data: { name: n.slice(0, 40), active: true, createdBy: s.uid }, time: ['createdAt', 'updatedAt'] }, auditOp(`Depo eklendi: ${n}`, id)], 'Depo eklendi.'); } }, 'Depo ekle'))) : null,
    h('b', null, 'Transferler'), moves.length ? moves.map((x) => h('div', { class: 'card', style: { margin: '6px 0' } }, h('b', null, (x.lines || []).map((l) => `${l.name} ${fmtQty(l.deltaMilli)} ${l.unit}`).join(', ')), h('div', { class: 'hint', style: { margin: 0 } }, `${trDate(x.date)} · ${x.fromDepotName || x.fromDepot} → ${x.toDepotName || x.toDepot}${x.note ? ' · ' + x.note : ''} · ${x.createdByName || ''}`))) : h('div', { class: 'hint' }, 'Bu ay transfer yok.'));
}

function paint() {
  if (!root) return;
  const TABS = [['durum', 'Stok durumu'], ['recete', 'Reçeteler'], ['islem', 'Satış / ikram / zayi'], ['hareket', 'Hareketler'], ['karlilik', 'Ürün karlılığı'], ['depo', 'Depolar']];
  const head = h('div', { class: 'tools' }, h('h2', { style: { margin: 0, flex: 1 } }, 'Stok ve Reçeteler'), h('button', { class: 'btn sm', onclick: () => { M.moves = null; load(); } }, '↻ Yenile'));
  const tabs = h('div', { class: 'tools' }, TABS.map(([id, l]) => h('button', { class: 'btn' + (M.tab === id ? ' primary' : ''), onclick: () => { M.tab = id; if (['hareket', 'karlilik', 'depo'].includes(id) && !M.moves) load(); else paint(); } }, l)));
  let body;
  if (!cloudOn()) body = h('div', { class: 'hint' }, 'Stok için Müptela Club bağlantısı gerekir.');
  else if (M.err) body = h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, M.err), h('div', null, h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => load() }, 'Tekrar dene')));
  else if (!M.data) body = h('div', { class: 'hint' }, 'Yükleniyor…');
  else body = h('div', null, M.loading ? h('div', { class: 'hint' }, 'Güncelleniyor…') : null, !canWrite() ? h('p', { class: 'hint' }, 'Salt okunur: kayıt girişini müdür/yönetici yapar.') : null, M.tab === 'durum' ? viewStatus() : M.tab === 'recete' ? viewRecipes() : M.tab === 'islem' ? viewConsume() : M.tab === 'karlilik' ? viewProfit() : M.tab === 'depo' ? viewDepots() : viewMoves());
  root.replaceChildren(head, tabs, body);
}

export function renderStok() {
  if (!can2('muhasebe')) return h('div', { class: 'main' }, h('div', { class: 'hint' }, 'Bu bölüme erişim yetkiniz yok.'));
  const fresh = !root || !root.isConnected;
  if (!root) root = h('div', { class: 'main' });
  if (fresh) { M.data = null; M.moves = null; M.err = ''; M.cf = null; M.rsel = ''; M.rlines = []; paint(); if (cloudOn()) load(); }
  return root;
}
