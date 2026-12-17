// Muhasebe ek sekmeleri (Club ile ortak veri): Alış/Gider, Cafe (toptan) satışı, Çalışanlar (maaş / avans).
// Kayıtlar Club'ın kurallarıyla doğrudan veritabanına yazılır (acctExpenses, acctSales, employees, acctAdvances, acctStaffDays).
import { h, tl, parseTL } from './util.js';
import { toast, openModal, confirmBox, field } from './ui.js';
import { cloudQuery, cloudList, cloudCommit, newDocId, cloudStaffInfo } from './cloud.js';
import { auditOp } from './stok.js';

export const CATS = ['Hammadde', 'Personel', 'Kira', 'Elektrik', 'Su', 'Doğalgaz', 'Muhasebe', 'Sarf / ambalaj', 'Bakım / onarım', 'Pazarlama', 'Vergi / harç', 'Diğer'];
const KDV_OPTS = [0, 1, 10, 20];
const POSITIONS = ['Garson', 'Barista', 'Aşçı', 'Kasiyer', 'Müdür', 'Bulaşık / temizlik', 'Diğer'];
const STAFF_KINDS = { avans: 'Avans (maaştan düşer)', maas: 'Maaş ödemesi', iptal_avans: 'Düzeltme: yanlış girilen avansı düş', iptal_maas: 'Düzeltme: yanlış girilen maaş ödemesini düş' };
const staffDelta = (kind, a) => (kind === 'avans' ? { avans: a, maas: 0 } : kind === 'maas' ? { avans: 0, maas: a } : kind === 'iptal_avans' ? { avans: -a, maas: 0 } : kind === 'iptal_maas' ? { avans: 0, maas: -a } : { avans: 0, maas: 0 });
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthRange = (ym) => { const [y, m] = ym.split('-').map(Number); return [`${ym}-01`, `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`]; };
const addDays = (d, n) => { const t = new Date(d + 'T12:00:00'); t.setDate(t.getDate() + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`; };
const prevMonthStart = (d) => { let y = Number(d.slice(0, 4)); let m = Number(d.slice(5, 7)) - 1; if (m < 1) { m = 12; y -= 1; } return `${y}-${String(m).padStart(2, '0')}-01`; };
const trDate = (d) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d || '');
const kt = (k) => (k / 100).toFixed(2).replace('.', ',');
const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: String(val) === String(v) }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
const errMsg = (e) => { const m = (e && e.message) || 'Hata'; return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.' : m; };
const staffNow = () => { const s = cloudStaffInfo(); return { uid: (s && s.uid) || '', name: (s && s.name) || '' }; };
const canWrite = () => { const s = cloudStaffInfo(); return !!s && ['admin', 'manager'].includes(s.role); };
const fromLimit = (from) => { const s = cloudStaffInfo(); if (s && s.role === 'owner') return from; const lim = prevMonthStart(todayStr()); return from < lim ? lim : from; };
const amountHint = (inp) => { const o = h('small', { style: { color: 'var(--mut)' } }, ''); inp.addEventListener('input', () => { const k = parseTL(inp.value); o.textContent = inp.value.trim() ? (Number.isFinite(k) ? '= ' + tl(k) : 'Sayı yazın (örn. 4.500,00)') : ''; }); return o; };

const cache = new Map(); // anahtar -> veri
export function invalidateExtra() { cache.clear(); }
async function getData(key, loader, repaint) {
  if (cache.has(key)) { const v = cache.get(key); if (v && v.__loading) return null; return v; }
  cache.set(key, { __loading: true });
  loader().then((d) => { cache.set(key, d); repaint(); }).catch((e) => { cache.set(key, { __err: errMsg(e) }); repaint(); });
  return null;
}
const run = async (ops, okMsg, repaint) => { try { await cloudCommit(ops); if (okMsg) toast(okMsg); invalidateExtra(); repaint(); return true; } catch (e) { toast(errMsg(e), 'err'); return false; } };
const wrap = (d, build) => (!d ? h('div', { class: 'hint' }, 'Yükleniyor…') : d.__err ? h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, d.__err)) : build(d));
const rowCard = (left, right) => h('div', { class: 'card', style: { marginBottom: '8px', display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center' } }, left, right);

// ---------- Alış / Gider ----------
function expenseModal(repaint) {
  const today = todayStr(); const f = { date: today, cat: 'Hammadde', kdv: 10, amt: '', note: '' }; let busy = false; const body = h('div');
  const draw = () => { const isHam = f.cat === 'Hammadde'; const amtI = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '0,00', value: f.amt, oninput: (e) => { f.amt = e.target.value; } });
    body.replaceChildren(...[
      h('p', { class: 'hint' }, 'Aldığınız her hammaddeyi faturadaki KDV dahil tutarla girin. Kâr hesabında KDV hariç tutar gider sayılır; ödediğiniz KDV "ödenecek KDV"den düşülür. Kira, elektrik, su gibi sabit giderler her ay otomatik sayılır.'),
      h('div', { class: 'two' }, field('Tarih', h('input', { type: 'date', class: 'inp', value: f.date, max: today, onchange: (e) => { f.date = e.target.value; } })), field('Kategori', sel(CATS.map((c) => [c, c]), f.cat, (v) => { f.cat = v; draw(); }))),
      field(`Tutar (₺)${isHam ? ' — KDV dahil' : ''}`, amtI), amountHint(amtI),
      isHam ? field('KDV oranı', sel(KDV_OPTS.map((k) => [k, '%' + k]), f.kdv, (v) => { f.kdv = Number(v); })) : null,
      field('Not / satıcı', h('input', { class: 'inp', maxlength: 200, value: f.note, oninput: (e) => { f.note = e.target.value; } }))].filter(Boolean)); };
  draw();
  const mo = openModal({ title: 'Alış / gider ekle', body, footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
    if (busy) return; const v = parseTL(f.amt); if (!Number.isFinite(v) || v <= 0 || v > 5e9) { toast('Tutarı sayı olarak yazın (örn. 4.500,00).', 'err'); return; }
    if (!f.date || f.date > todayStr()) { toast('Geçerli bir tarih seçin (gelecek tarih olmaz).', 'err'); return; }
    const isHam = f.cat === 'Hammadde'; const s = staffNow(); const data = { date: f.date, category: f.cat, amountKurus: v, note: f.note.trim().slice(0, 200), createdBy: s.uid, createdByName: s.name }; if (isHam) data.kdvPct = f.kdv;
    busy = true; ev.target.disabled = true;
    const ok = await run([{ type: 'set', path: 'acctExpenses/' + newDocId(), data, time: ['createdAt'] }, auditOp(`${isHam ? 'Hammadde alışı (KDV dahil)' : 'Gider'}: ${f.cat} ${tl(v)} (${f.date})`)], 'Kaydedildi.', repaint);
    if (ok) mo.close(); else { busy = false; ev.target.disabled = false; } } }, 'Ekle')] });
}
export function viewExpense(ym, repaint) {
  const d = (() => { let res; getData('exp|' + ym, async () => { const [f, t] = monthRange(ym); const from = fromLimit(f); return { rows: await cloudQuery('acctExpenses', [['date', 'GREATER_THAN_OR_EQUAL', from], ['date', 'LESS_THAN_OR_EQUAL', t < from ? from : t]]) }; }, repaint).then(() => {}); res = cache.get('exp|' + ym); return res && !res.__loading ? res : null; })();
  return wrap(d, (x) => { const list = x.rows.slice().sort((a, b) => (a.date < b.date ? 1 : -1)); const ham = list.filter((r) => r.category === 'Hammadde').reduce((a, r) => a + r.amountKurus, 0);
    return h('div', null, h('div', { class: 'tools' }, canWrite() ? h('button', { class: 'btn primary', onclick: () => expenseModal(repaint) }, '+ Alış / gider ekle') : null, h('span', { class: 'tag' }, `Bu ay hammadde alışı (KDV dahil): ${tl(ham)}`), h('span', { class: 'tag' }, `Toplam: ${tl(list.reduce((a, r) => a + r.amountKurus, 0))}`)),
      list.length ? list.map((r) => rowCard(h('div', null, h('b', null, `${r.category} · ${tl(r.amountKurus)}${r.category === 'Hammadde' ? ` (KDV %${r.kdvPct == null ? 10 : r.kdvPct} dahil)` : ''}`), h('div', { class: 'hint', style: { margin: 0 } }, `${trDate(r.date)}${r.note ? ' · ' + r.note : ''} · ${r.createdByName || ''}`)),
        canWrite() ? h('button', { class: 'btn sm', onclick: async () => { if (!(await confirmBox(`${r.category} ${tl(r.amountKurus)} kaydı silinsin mi?`, { danger: true, okText: 'Sil' }))) return; await run([{ type: 'delete', path: 'acctExpenses/' + r.id }, auditOp(`Alış/gider silindi: ${r.category} ${tl(r.amountKurus)} (${r.date})`, r.id)], 'Silindi.', repaint); } }, 'Sil') : null)) : h('div', { class: 'hint' }, 'Bu ay için kayıt yok.')); });
}

// ---------- Cafe (toptan) satışı ----------
function saleModal(repaint) {
  const today = todayStr(); const f = { date: today, who: '', what: '', amt: '' }; let busy = false;
  const amtI = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '0,00', oninput: (e) => { f.amt = e.target.value; } });
  const mo = openModal({ title: 'Toptan satış ekle', body: h('div', null, h('p', { class: 'hint' }, 'Başka cafelere verdiğiniz ürünlerden aldığınız parayı KDV dahil tutarla girin. Ciroya ve kâra otomatik eklenir; adisyon ve ortalama sepeti etkilemez.'),
    h('div', { class: 'two' }, field('Tarih', h('input', { type: 'date', class: 'inp', value: today, max: today, onchange: (e) => { f.date = e.target.value; } })), field('Cafe', h('input', { class: 'inp', maxlength: 60, oninput: (e) => { f.who = e.target.value; } }))),
    field('Ürün (isteğe bağlı)', h('input', { class: 'inp', maxlength: 120, oninput: (e) => { f.what = e.target.value; } })), field('Alınan tutar (₺, KDV dahil)', amtI), amountHint(amtI)),
  footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
    if (busy) return; const v = parseTL(f.amt); if (!f.who.trim()) { toast('Cafe adını yazın.', 'err'); return; } if (!Number.isFinite(v) || v <= 0 || v > 5e9) { toast('Tutarı sayı olarak yazın (örn. 3.200,00).', 'err'); return; }
    if (!f.date || f.date > todayStr()) { toast('Geçerli bir tarih seçin (gelecek tarih olmaz).', 'err'); return; }
    const s = staffNow(); busy = true; ev.target.disabled = true;
    const ok = await run([{ type: 'set', path: 'acctSales/' + newDocId(), data: { date: f.date, customer: f.who.trim().slice(0, 60), item: f.what.trim().slice(0, 120), amountKurus: v, createdBy: s.uid, createdByName: s.name }, time: ['createdAt'] }, auditOp(`Toptan satış: ${f.who.trim()} ${tl(v)} (${f.date})`)], 'Kaydedildi.', repaint);
    if (ok) mo.close(); else { busy = false; ev.target.disabled = false; } } }, 'Ekle')] });
}
export function viewSales(ym, repaint) {
  const d = (() => { getData('sal|' + ym, async () => { const [f, t] = monthRange(ym); const from = fromLimit(f); return { rows: await cloudQuery('acctSales', [['date', 'GREATER_THAN_OR_EQUAL', from], ['date', 'LESS_THAN_OR_EQUAL', t < from ? from : t]]) }; }, repaint); const r = cache.get('sal|' + ym); return r && !r.__loading ? r : null; })();
  return wrap(d, (x) => { const list = x.rows.slice().sort((a, b) => (a.date < b.date ? 1 : -1)); const total = list.reduce((a, r) => a + r.amountKurus, 0);
    const by = Object.entries(list.reduce((m, r) => { m[r.customer] = (m[r.customer] || 0) + r.amountKurus; return m; }, {})).sort((a, b) => b[1] - a[1]);
    return h('div', null, h('div', { class: 'tools' }, canWrite() ? h('button', { class: 'btn primary', onclick: () => saleModal(repaint) }, '+ Toptan satış ekle') : null, h('span', { class: 'tag' }, `Bu ay toptan satış: ${tl(total)}`), ...by.slice(0, 6).map(([c, v]) => h('span', { class: 'tag' }, `${c}: ${tl(v)}`))),
      list.length ? list.map((r) => rowCard(h('div', null, h('b', null, `${r.customer} · ${tl(r.amountKurus)}`), h('div', { class: 'hint', style: { margin: 0 } }, `${trDate(r.date)}${r.item ? ' · ' + r.item : ''} · ${r.createdByName || ''}`)),
        canWrite() ? h('button', { class: 'btn sm', onclick: async () => { if (!(await confirmBox(`${r.customer} ${tl(r.amountKurus)} kaydı silinsin mi?`, { danger: true, okText: 'Sil' }))) return; await run([{ type: 'delete', path: 'acctSales/' + r.id }, auditOp(`Toptan satış silindi: ${r.customer} ${tl(r.amountKurus)} (${r.date})`, r.id)], 'Silindi.', repaint); } }, 'Sil') : null)) : h('div', { class: 'hint' }, 'Bu ay için toptan satış kaydı yok.')); });
}

// ---------- Çalışanlar ----------
function payroll(emps, rows, month) {
  const mine = rows.filter((x) => x.forMonth === month);
  const out = emps.map((e) => { const r = mine.filter((x) => x.employeeId === e.id); const sum = (k) => r.filter((x) => x.kind === k).reduce((a, x) => a + x.amountKurus, 0);
    const avans = sum('avans') - sum('iptal_avans'); const odenen = sum('maas') - sum('iptal_maas'); const salary = e.salaryKurus || 0; return { ...e, salary, avans, odenen, kalan: salary - avans - odenen }; });
  return { list: out, total: out.reduce((t, x) => ({ salary: t.salary + x.salary, avans: t.avans + x.avans, odenen: t.odenen + x.odenen, kalan: t.kalan + x.kalan }), { salary: 0, avans: 0, odenen: 0, kalan: 0 }) };
}
function employeeModal(e, repaint) {
  const f = { name: e ? e.name : '', position: e ? e.position : 'Garson', salary: e ? kt(e.salaryKurus || 0) : '', note: e ? e.note || '' : '' }; let busy = false;
  const mk = (k, ph, max) => h('input', { class: 'inp', value: f[k], placeholder: ph || '', maxlength: max || 60, oninput: (ev) => { f[k] = ev.target.value; } });
  const mo = openModal({ title: e ? `${e.name} — düzenle` : 'Yeni çalışan', body: h('div', null, h('div', { class: 'two' }, field('Ad soyad', mk('name')), field('Görevi', sel(POSITIONS.map((p) => [p, p]), f.position, (v) => { f.position = v; }))), h('div', { class: 'two' }, field('Aylık net maaş (₺)', mk('salary', '0,00')), field('Not', mk('note', '', 200))),
    e ? h('p', { class: 'hint' }, 'Maaşı değiştirirseniz yeni tutar tüm aylık hesaplarda kullanılır.') : null),
  footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
    if (busy) return; const sal = parseTL(f.salary); if (f.name.trim().length < 2) { toast('Ad soyad yazın.', 'err'); return; } if (!Number.isFinite(sal) || sal < 0 || sal > 5e9) { toast('Aylık maaşı sayı olarak yazın (örn. 25.000).', 'err'); return; }
    const s = staffNow(); const name = f.name.trim().slice(0, 60); const base = { name, position: f.position, salaryKurus: sal, note: f.note.trim().slice(0, 200) };
    busy = true; ev.target.disabled = true;
    const ops = e ? [{ type: 'update', path: 'employees/' + e.id, data: base, time: ['updatedAt'] }] : [{ type: 'set', path: 'employees/' + newDocId(), data: { ...base, active: true, createdBy: s.uid }, time: ['createdAt', 'updatedAt'] }];
    ops.push(auditOp(`${e ? 'Çalışan güncellendi' : 'Çalışan eklendi'}: ${name} · ${f.position} · maaş ${tl(sal)}`, e ? e.id : ''));
    const ok = await run(ops, 'Kaydedildi.', repaint); if (ok) mo.close(); else { busy = false; ev.target.disabled = false; } } }, 'Kaydet')] });
}
function advanceModal(emps, pre, repaint) {
  const today = todayStr(); const act = emps.filter((x) => x.active !== false); const f = { emp: pre.emp || '', kind: pre.kind || 'avans', amt: pre.amt || '', date: today, note: '' }; let busy = false;
  const amtI = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '0,00', value: f.amt, oninput: (e) => { f.amt = e.target.value; } });
  const mo = openModal({ title: 'Avans / maaş ödemesi', body: h('div', null, h('p', { class: 'hint' }, 'Avans yazıldığı ayın maaşından otomatik düşer ve o günün giderine eklenir. Günlük formdaki "Personel avans / ödemesi" alanına otomatik yansır.'),
    field('Çalışan', sel([['', 'Seçin…'], ...act.map((x) => [x.id, `${x.name} · ${x.position}`])], f.emp, (v) => { f.emp = v; })),
    h('div', { class: 'two' }, field('İşlem', sel(Object.entries(STAFF_KINDS), f.kind, (v) => { f.kind = v; })), field('Tarih', h('input', { type: 'date', class: 'inp', value: today, max: today, onchange: (e) => { f.date = e.target.value; } }))),
    field('Tutar (₺)', amtI), amountHint(amtI), field('Not', h('input', { class: 'inp', maxlength: 200, oninput: (e) => { f.note = e.target.value; } }))),
  footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
    if (busy) return; const em = act.find((x) => x.id === f.emp); if (!em) { toast('Çalışanı seçin.', 'err'); return; } const v = parseTL(f.amt); if (!Number.isFinite(v) || v <= 0 || v > 5e9) { toast('Tutarı sayı olarak yazın (örn. 2.500,00).', 'err'); return; }
    if (!f.date || f.date > todayStr()) { toast('Geçerli bir tarih seçin (gelecek tarih olmaz).', 'err'); return; }
    if (!(await confirmBox(`${em.name} · ${STAFF_KINDS[f.kind]} · ${tl(v)} · ${trDate(f.date)}\nKayıt silinemez; hata olursa düzeltme kaydı girilir. Kaydedilsin mi?`, { okText: 'Kaydet' }))) return;
    busy = true; ev.target.disabled = true; const s = staffNow(); const dl = staffDelta(f.kind, v);
    const ok = await run(advOps({ date: f.date, forMonth: f.date.slice(0, 7), emp: em, kind: f.kind, amountKurus: v, note: f.note, s, dl, detail: `${STAFF_KINDS[f.kind]}: ${em.name} ${tl(v)} (${f.date})` }), `${em.name}: ${tl(v)} kaydedildi.`, repaint);
    if (ok) mo.close(); else { busy = false; ev.target.disabled = false; } } }, 'Kaydet')] });
}
function advOps({ date, forMonth, emp, kind, amountKurus, note, s, dl, detail }) {
  return [
    { type: 'set', path: 'acctAdvances/' + newDocId(), data: { date, forMonth, employeeId: emp.id, employeeName: emp.name || emp.employeeName, kind, amountKurus, note: String(note || '').trim().slice(0, 200), createdBy: s.uid, createdByName: s.name }, time: ['createdAt'] },
    { type: 'set', path: 'acctStaffDays/' + date, data: { date }, merge: true, time: ['updatedAt'], inc: { avans: dl.avans, maas: dl.maas } },
    auditOp(detail, emp.id),
  ];
}
export function viewStaff(ym, repaint) {
  const d = (() => { getData('emp|' + ym, async () => { const [f] = monthRange(ym); const from = fromLimit(f); const emps = await cloudList('employees');
    const rows = await cloudQuery('acctAdvances', [['date', 'GREATER_THAN_OR_EQUAL', from], ['date', 'LESS_THAN_OR_EQUAL', addDays(f, 75)]]); return { emps, rows }; }, repaint); const r = cache.get('emp|' + ym); return r && !r.__loading ? r : null; })();
  return wrap(d, (x) => {
    const sorted = x.emps.slice().sort((a, b) => (a.active === false) - (b.active === false) || String(a.name).localeCompare(String(b.name), 'tr'));
    const p = payroll(sorted.filter((e) => e.active !== false), x.rows, ym); const monthRows = x.rows.filter((r) => r.forMonth === ym).sort((a, b) => (a.date < b.date ? 1 : -1));
    const stat = (v, l, bg) => h('div', { class: 'stat', style: { background: bg } }, h('b', { style: { fontSize: '19px' } }, v), h('small', null, l));
    return h('div', null, h('div', { class: 'stats' }, stat(tl(p.total.salary), 'Toplam maaş', '#3a5a8c'), stat(tl(p.total.avans), 'Verilen avans', '#8a6a1f'), stat(tl(p.total.kalan), 'Ödenecek kalan', '#b3402a')),
      h('div', { class: 'tools' }, canWrite() ? h('button', { class: 'btn primary', onclick: () => employeeModal(null, repaint) }, '+ Yeni çalışan') : null, canWrite() ? h('button', { class: 'btn', onclick: () => advanceModal(sorted, {}, repaint) }, 'Avans / maaş ödemesi gir') : null),
      p.list.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Çalışan', 'Maaş', 'Avans', 'Ödenen', 'Kalan', ''].map((t) => h('th', null, t)))),
        h('tbody', null, p.list.map((e) => h('tr', null, h('td', null, h('b', null, e.name), h('div', { class: 'hint', style: { margin: 0 } }, e.position)), h('td', null, tl(e.salary)), h('td', null, tl(e.avans)), h('td', null, tl(e.odenen)), h('td', { style: { color: e.kalan < 0 ? '#b3402a' : 'inherit' } }, h('b', null, tl(e.kalan))),
          h('td', null, canWrite() ? [h('button', { class: 'btn sm', onclick: () => advanceModal(sorted, { emp: e.id, kind: 'avans' }, repaint) }, 'Avans'), ' ', h('button', { class: 'btn sm', disabled: e.kalan <= 0, onclick: () => advanceModal(sorted, { emp: e.id, kind: 'maas', amt: kt(e.kalan) }, repaint) }, 'Maaş öde'), ' ', h('button', { class: 'btn sm', onclick: () => employeeModal(e, repaint) }, 'Düzenle'), ' ',
            h('button', { class: 'btn sm', onclick: () => run([{ type: 'update', path: 'employees/' + e.id, data: { active: false }, time: ['updatedAt'] }, auditOp(`Çalışan ${e.name} → pasif`, e.id)], null, repaint) }, 'Pasife al')] : null))))) : h('div', { class: 'hint' }, 'Henüz çalışan eklenmedi.'),
      h('p', { class: 'hint' }, 'Kalan = maaş − o ay verilen avanslar − o ay için ödenen maaş.'),
      sorted.some((e) => e.active === false) && canWrite() ? h('div', { class: 'tools' }, h('span', { class: 'tag' }, 'Pasif:'), ...sorted.filter((e) => e.active === false).map((e) => h('button', { class: 'btn sm', onclick: () => run([{ type: 'update', path: 'employees/' + e.id, data: { active: true }, time: ['updatedAt'] }, auditOp(`Çalışan ${e.name} → aktif`, e.id)], null, repaint) }, `${e.name} · aktif et`))) : null,
      h('b', null, 'Bu ayın avans ve ödemeleri'),
      monthRows.length ? monthRows.map((r) => rowCard(h('div', null, h('b', null, `${r.employeeName} · ${tl(r.amountKurus)}`), h('div', { class: 'hint', style: { margin: 0 } }, `${trDate(r.date)} · ${STAFF_KINDS[r.kind]}${r.note ? ' · ' + r.note : ''}`)),
        canWrite() && (r.kind === 'avans' || r.kind === 'maas') ? h('button', { class: 'btn sm', onclick: async () => { const kind = r.kind === 'avans' ? 'iptal_avans' : 'iptal_maas';
          if (!(await confirmBox(`${r.employeeName}: ${tl(r.amountKurus)} ${STAFF_KINDS[r.kind]} kaydı düzeltilsin mi? Kayıt silinmez, düzeltme hareketi eklenir.`, { okText: 'Düzelt' }))) return; const s = staffNow();
          await run(advOps({ date: todayStr(), forMonth: r.forMonth, emp: { id: r.employeeId, name: r.employeeName }, kind, amountKurus: r.amountKurus, note: `Düzeltme (${r.date})`, s, dl: staffDelta(kind, r.amountKurus), detail: `${STAFF_KINDS[kind]}: ${r.employeeName} ${tl(r.amountKurus)}` }), 'Düzeltme eklendi.', repaint); } }, 'Düzelt') : null)) : h('div', { class: 'hint' }, 'Kayıt yok.')); });
}
