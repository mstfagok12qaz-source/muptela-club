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
    const [items, recipes, menu] = await Promise.all([cloudList('stockItems'), cloudList('recipes'), cloudList('menuItems')]);
    let moves = M.moves;
    if (M.tab === 'hareket' || !moves) {
      const [f0, to] = monthRange(M.ym); const s = cloudStaffInfo(); const lim = s && s.role !== 'owner' ? prevMonthStart(todayStr()) : ''; const from = lim && f0 < lim ? lim : f0;
      moves = await cloudQuery('stockMoves', [['date', 'GREATER_THAN_OR_EQUAL', from], ['date', 'LESS_THAN_OR_EQUAL', to < from ? from : to]]);
    }
    if (my !== M.seq) return;
    M.data = { items, recipes, menu }; M.moves = moves;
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

function paint() {
  if (!root) return;
  const TABS = [['durum', 'Stok durumu'], ['recete', 'Reçeteler'], ['islem', 'Satış / ikram / zayi'], ['hareket', 'Hareketler']];
  const head = h('div', { class: 'tools' }, h('h2', { style: { margin: 0, flex: 1 } }, 'Stok ve Reçeteler'), h('button', { class: 'btn sm', onclick: () => { M.moves = null; load(); } }, '↻ Yenile'));
  const tabs = h('div', { class: 'tools' }, TABS.map(([id, l]) => h('button', { class: 'btn' + (M.tab === id ? ' primary' : ''), onclick: () => { M.tab = id; if (id === 'hareket' && !M.moves) load(); else paint(); } }, l)));
  let body;
  if (!cloudOn()) body = h('div', { class: 'hint' }, 'Stok için Müptela Club bağlantısı gerekir.');
  else if (M.err) body = h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, M.err), h('div', null, h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => load() }, 'Tekrar dene')));
  else if (!M.data) body = h('div', { class: 'hint' }, 'Yükleniyor…');
  else body = h('div', null, M.loading ? h('div', { class: 'hint' }, 'Güncelleniyor…') : null, !canWrite() ? h('p', { class: 'hint' }, 'Salt okunur: kayıt girişini müdür/yönetici yapar.') : null, M.tab === 'durum' ? viewStatus() : M.tab === 'recete' ? viewRecipes() : M.tab === 'islem' ? viewConsume() : viewMoves());
  root.replaceChildren(head, tabs, body);
}

export function renderStok() {
  if (!can2('muhasebe')) return h('div', { class: 'main' }, h('div', { class: 'hint' }, 'Bu bölüme erişim yetkiniz yok.'));
  const fresh = !root || !root.isConnected;
  if (!root) root = h('div', { class: 'main' });
  if (fresh) { M.data = null; M.moves = null; M.err = ''; M.cf = null; M.rsel = ''; M.rlines = []; paint(); if (cloudOn()) load(); }
  return root;
}
