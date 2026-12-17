// Muhasebe (Club ile ortak veri): Toptancı, Mal girişi, Gün sonu gelir-gider.
// Veri Club'taki acct* koleksiyonlarındadır; okuma/yazma Cloud Functions (muhOku / muhYaz) ile yapılır.
import { h, tl, parseTL } from './util.js';
import { viewExpense, viewSales, viewStaff, invalidateExtra } from './muh2.js';
import { toast, openModal, confirmBox, field } from './ui.js';
import { cloudFn, cloudOn } from './cloud.js';
import { can2, currentStaff } from './auth.js';
import { systemOf } from './gunsonu.js';
import { go } from './main.js';

const LEDGER_KINDS = {
  toptanci: 'Peşin alım (yerinde ödendi, borç oluşmaz)', vadeli: 'Vadeli alım (borç yazılır)', cari: 'Borç ödemesi (bakiyeden düşer)', acilis: 'Açılış bakiyesi (eski borç)',
  iptal_vadeli: 'Düzeltme: yanlış girilen vadeli alımı düş', iptal_cari: 'Düzeltme: yanlış girilen borç ödemesini düş', iptal_toptanci: 'Düzeltme: yanlış girilen peşin alımı düş',
};
const KIND_SHORT = { toptanci: 'Peşin alım', vadeli: 'Vadeli alım', cari: 'Borç ödemesi', acilis: 'Açılış', iptal_vadeli: 'Düzeltme', iptal_cari: 'Düzeltme', iptal_toptanci: 'Düzeltme' };

const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const monthRange = (ym) => { const [y, m] = ym.split('-').map(Number); return [`${ym}-01`, `${ym}-${String(new Date(y, m, 0).getDate()).padStart(2, '0')}`]; };
const trDate = (d) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? `${d.slice(8)}.${d.slice(5, 7)}.${d.slice(0, 4)}` : d || '');
const num = (s) => Number(String(s).trim().replace(',', '.'));
const tr = (s) => String(s || '').toLocaleLowerCase('tr');
const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: val === v }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
const errMsg = (e) => { const m = (e && e.message) || 'Hata'; return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.' : /not-found|NOT_FOUND/.test(m) && /muh/.test(m) ? 'Muhasebe sunucu fonksiyonu henüz yüklenmemiş (Club güncellemesi canlıya alınmalı).' : m; };

const M = { tab: 'top', ym: todayStr().slice(0, 7), data: null, err: '', loading: false, q: '', sid: '', stat: '', day: todayStr(), form: null, seq: 0 };
let root = null;

const sups = () => ((M.data && M.data.suppliers) || []).slice().sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
const balOf = (id) => { const b = ((M.data && M.data.balances) || []).find((x) => x.id === id); return b ? b.balanceKurus || 0 : 0; };
const canWrite = () => !!(M.data && M.data.canWrite);
const delta = (kind, a) => {
  const z = { balance: 0, toptanci: 0, vadeli: 0, cari: 0 };
  switch (kind) {
    case 'toptanci': return { ...z, toptanci: a }; case 'vadeli': return { ...z, balance: a, vadeli: a }; case 'cari': return { ...z, balance: -a, cari: a };
    case 'acilis': return { ...z, balance: a }; case 'iptal_vadeli': return { ...z, balance: -a, vadeli: -a }; case 'iptal_cari': return { ...z, balance: a, cari: -a };
    case 'iptal_toptanci': return { ...z, toptanci: -a }; default: return z;
  }
};

async function load(keepForm) {
  const my = ++M.seq; M.loading = true; M.err = ''; paint();
  try {
    const [from, to] = monthRange(M.ym);
    const r = await cloudFn('muhOku', { from, to });
    if (my !== M.seq) return;
    M.data = r;
    if (!keepForm) M.form = null;
  } catch (e) { if (my !== M.seq) return; M.err = errMsg(e); }
  M.loading = false; paint();
}
const write = async (payload) => { const r = await cloudFn('muhYaz', payload); return r; };

// ---------- ortak parçalar ----------
function monthBar(onchange) {
  const mi = h('input', { type: 'month', class: 'inp', value: M.ym, max: todayStr().slice(0, 7), style: { width: '170px' } });
  mi.addEventListener('change', () => { if (mi.value && /^\d{4}-\d{2}$/.test(mi.value)) { M.ym = mi.value; if (onchange) onchange(); load(); } });
  return mi;
}
const tag = (t) => h('span', { class: 'tag' }, t);
const amountHint = (inp) => { const o = h('small', { style: { color: 'var(--mut)' } }, ''); const up = () => { const k = parseTL(inp.value); o.textContent = inp.value.trim() ? (Number.isFinite(k) ? '= ' + tl(k) : 'Sayı yazın (örn. 8.500,00)') : ''; }; inp.addEventListener('input', up); return o; };

// ---------- Toptancı ----------
function supplierForm(s) {
  const f = { name: s ? s.name : '', category: s ? s.category || '' : '', contactName: s ? s.contactName || '' : '', phone: s ? s.phone || '' : '', address: s ? s.address || '' : '', note: s ? s.note || '' : '' };
  const inp = (k, ph, extra) => h('input', { class: 'inp', value: f[k], placeholder: ph || '', maxlength: extra || 60, oninput: (e) => { f[k] = e.target.value; } });
  const nameI = inp('name', 'Toptancı adı'); if (s) nameI.disabled = true;
  let busy = false;
  const mo = openModal({ title: s ? `${s.name} bilgileri` : 'Yeni toptancı', body: h('div', null,
    field('Toptancı adı', nameI, s ? 'Ad sonradan değiştirilemez (kayıtlar bu isimle tutulur). Silme yoktur.' : ''),
    h('div', { class: 'two' }, field('Kategori', inp('category', 'örn. Süt ürünleri', 30)), field('Yetkili kişi', inp('contactName'))),
    h('div', { class: 'two' }, field('Telefon', inp('phone', '', 25)), field('Adres', inp('address', '', 200))),
    field('Not', inp('note', '', 200))),
  footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
    if (busy) return; if (!s && f.name.trim().length < 2) { toast('Toptancı adını yazın.', 'err'); return; }
    busy = true; ev.target.disabled = true;
    try { await write({ op: 'tedarikci', id: s ? s.id : '', ...f }); mo.close(); toast('Toptancı kaydedildi.'); await load(true); }
    catch (e) { toast(errMsg(e), 'err'); busy = false; ev.target.disabled = false; }
  } }, 'Kaydet')] });
}

function productModal(sup) {
  const draw = () => {
    const list = ((M.data.products || []).filter((p) => p.supplierId === sup.id)).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
    const f = { name: '', unit: 'kg', kdv: '10', price: '' };
    const nameI = h('input', { class: 'inp', placeholder: 'Ürün adı', maxlength: 80, oninput: (e) => { f.name = e.target.value; } });
    const unitI = h('input', { class: 'inp', value: 'kg', maxlength: 12, oninput: (e) => { f.unit = e.target.value; } });
    const priceI = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '0,00', oninput: (e) => { f.price = e.target.value; } });
    let busy = false;
    const add = async (ev) => {
      if (busy) return; const k = f.price.trim() ? parseTL(f.price) : 0;
      if (f.name.trim().length < 2) { toast('Ürün adını yazın.', 'err'); return; } if (!f.unit.trim()) { toast('Birim yazın.', 'err'); return; }
      if (!Number.isFinite(k) || k < 0) { toast('Fiyatı sayı olarak yazın.', 'err'); return; }
      busy = true; ev.target.disabled = true;
      try { await write({ op: 'urun', supplierId: sup.id, name: f.name, unit: f.unit, kdvPct: Number(f.kdv), lastPriceKurus: k }); await load(true); mo.close(); productModal(sup); toast('Ürün eklendi.'); }
      catch (e) { toast(errMsg(e), 'err'); busy = false; ev.target.disabled = false; }
    };
    return h('div', null,
      list.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ürün', 'Birim', 'KDV', 'Son fiyat', ''].map((x) => h('th', null, x)))),
        h('tbody', null, list.map((p) => h('tr', { class: p.active === false ? 'off' : '' }, h('td', null, p.name), h('td', null, p.unit), h('td', null, '%' + p.kdvPct), h('td', null, p.lastPriceKurus ? tl(p.lastPriceKurus) : '—'),
          h('td', null, canWrite() ? h('button', { class: 'btn sm', onclick: async () => { try { await write({ op: 'urun', id: p.id, active: p.active === false }); await load(true); mo.close(); productModal(sup); } catch (e) { toast(errMsg(e), 'err'); } } }, p.active === false ? 'Aç' : 'Pasife al') : null))))) : h('div', { class: 'hint' }, 'Bu toptancıya ürün tanımlı değil.'),
      canWrite() ? h('div', { class: 'card', style: { marginTop: '12px' } }, h('b', null, 'Yeni ürün'),
        h('div', { class: 'two' }, field('Ürün adı', nameI), field('Birim', unitI)),
        h('div', { class: 'two' }, field('KDV', sel([['0', '%0'], ['1', '%1'], ['10', '%10'], ['20', '%20']], '10', (v) => { f.kdv = v; })), field('Son fiyat (₺)', priceI)),
        h('button', { class: 'btn primary', onclick: add }, 'Ürün ekle')) : null);
  };
  const mo = openModal({ title: `${sup.name} · Ürünler`, body: draw(), wide: true });
}

function entryModal(sup0, kind0) {
  const today = todayStr(); const all = sups();
  if (!all.length) { toast('Önce "Yeni toptancı" ekleyin.', 'err'); return; }
  const f = { sid: sup0 ? sup0.id : '', kind: kind0 || 'toptanci', date: today, pid: '', qty: '', price: '', amt: '', note: '' };
  let busy = false;
  const body = h('div');
  const purchase = () => f.kind === 'vadeli' || f.kind === 'toptanci';
  const prods = () => (M.data.products || []).filter((p) => p.supplierId === f.sid && p.active !== false).sort((a, b) => String(a.name).localeCompare(String(b.name), 'tr'));
  const recalc = () => { const q = num(f.qty); const p = parseTL(f.price); if (f.qty.trim() && f.price.trim() && Number.isFinite(q) && q > 0 && Number.isFinite(p) && p >= 0) { f.amt = (Math.round(q * p) / 100).toFixed(2).replace('.', ','); const a = body.querySelector('[data-amt]'); if (a) { a.value = f.amt; a.dispatchEvent(new Event('input')); } } };
  const draw = () => {
    const supSel = sel([['', 'Toptancı seçin…'], ...all.map((s) => [s.id, s.name])], f.sid, (v) => { f.sid = v; f.pid = ''; draw(); });
    const kindSel = sel(Object.entries(LEDGER_KINDS), f.kind, (v) => { f.kind = v; f.pid = ''; draw(); });
    const dateI = h('input', { type: 'date', class: 'inp', value: f.date, max: today, onchange: (e) => { f.date = e.target.value; } });
    const amtI = h('input', { class: 'inp', 'data-amt': '1', inputmode: 'decimal', placeholder: '0,00', value: f.amt, oninput: (e) => { f.amt = e.target.value; } });
    const noteI = h('input', { class: 'inp', maxlength: 200, value: f.note, placeholder: 'İsteğe bağlı', oninput: (e) => { f.note = e.target.value; } });
    const ps = prods(); const pr = ps.find((p) => p.id === f.pid);
    const prodBlock = purchase() && f.sid && ps.length ? h('div', { class: 'card', style: { marginBottom: '10px' } },
      field('Ürün (isteğe bağlı)', sel([['', 'Ürün seçmeden tutar gireceğim'], ...ps.map((p) => [p.id, `${p.name} (${p.unit})`])], f.pid, (v) => { f.pid = v; const p = ps.find((x) => x.id === v); f.price = p && p.lastPriceKurus ? (p.lastPriceKurus / 100).toFixed(2).replace('.', ',') : ''; draw(); recalc(); })),
      pr ? h('div', { class: 'two' },
        field(`Miktar (${pr.unit})`, h('input', { class: 'inp', inputmode: 'decimal', value: f.qty, placeholder: '0', oninput: (e) => { f.qty = e.target.value; recalc(); } })),
        field('Birim fiyat (₺)', h('input', { class: 'inp', inputmode: 'decimal', value: f.price, oninput: (e) => { f.price = e.target.value; recalc(); } }))) : null) : null;
    const noProd = purchase() && f.sid && !ps.length ? h('div', { class: 'hint', style: { marginBottom: '10px' } }, 'Bu toptancıya tanımlı ürün yok. Ürünle girmek (miktar × fiyat) için önce ürün tanımlayın: ', h('button', { class: 'btn sm', onclick: () => { const sp = all.find((x) => x.id === f.sid); mo.close(); productModal(sp); } }, 'Ürün tanımla'), ' Ürün seçmeden doğrudan tutar da girebilirsiniz.') : null;
    body.replaceChildren(...[
      h('div', { class: 'two' }, field('Toptancı', supSel), field('Tarih', dateI)),
      field('Hareket türü', kindSel),
      h('p', { class: 'hint' }, f.kind === 'cari' ? 'Toptancıya olan borcunuzdan düşer.' : f.kind === 'vadeli' ? 'Toptancıya borcunuzu artırır.' : f.kind === 'toptanci' ? 'Ürün alırken yerinde ödendi; borç bakiyesi DEĞİŞMEZ. Eski borcu ödüyorsanız "Borç ödemesi" seçin.' : ''),
      f.kind.startsWith('iptal_') ? h('p', { class: 'hint', style: { color: 'var(--red,#c0392b)' } }, 'Düzeltmeyi, düzeltilen kaydın kendi tarihiyle girin. Başka günün tarihiyle girerseniz o günün toplamı eksiye düşebilir.') : null,
      prodBlock, noProd,
      field('Tutar (₺)', amtI, null), amountHint(amtI),
      field('Not', noteI)].filter(Boolean));
  };
  draw();
  const mo = openModal({ title: 'Toptancı hareketi', body, wide: true, footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async (ev) => {
    if (busy) return;
    const s = all.find((x) => x.id === f.sid); const v = parseTL(f.amt);
    if (!s) { toast('Toptancıyı seçin.', 'err'); return; }
    if (!Number.isFinite(v) || v <= 0 || v > 5e9) { toast('Tutarı sayı olarak yazın (örn. 8.500,00).', 'err'); return; }
    if (!f.date || f.date > todayStr()) { toast('Geçerli bir tarih seçin (gelecek tarih olmaz).', 'err'); return; }
    const p = { op: 'defter', date: f.date, supplierId: s.id, kind: f.kind, amountKurus: v, note: f.note };
    if (purchase() && f.pid) {
      const q = num(f.qty); const up = parseTL(f.price);
      if (!Number.isFinite(q) || q <= 0 || q > 1e7) { toast('Miktarı yazın (örn. 12,5).', 'err'); return; }
      if (!Number.isFinite(up) || up < 0) { toast('Birim fiyatı yazın.', 'err'); return; }
      Object.assign(p, { productId: f.pid, quantityMilli: Math.round(q * 1000), unitPriceKurus: up });
    }
    if (!(await confirmBox(`${s.name} · ${LEDGER_KINDS[f.kind]} · ${tl(v)} · ${trDate(f.date)}\nKayıt silinemez; hata olursa düzeltme hareketi girilir. Kaydedilsin mi?`, { okText: 'Kaydet' }))) return;
    busy = true; ev.target.disabled = true;
    try { await write(p); mo.close(); toast('Kaydedildi.'); await load(true); }
    catch (e) { toast(errMsg(e), 'err'); busy = false; ev.target.disabled = false; }
  } }, 'Kaydet')] });
}

function supplierDetail(s) {
  const mine = ((M.data.ledger || []).filter((x) => x.supplierId === s.id)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const sm = { toptanci: 0, vadeli: 0, cari: 0 }; mine.forEach((x) => { const d = delta(x.kind, x.amountKurus || 0); sm.toptanci += d.toptanci; sm.vadeli += d.vadeli; sm.cari += d.cari; });
  const bal = balOf(s.id);
  const rows = mine.map((x) => {
    const d = delta(x.kind, x.amountKurus || 0); const odeme = d.balance < 0 ? -d.balance : Math.max(0, d.toptanci);
    return h('tr', null, h('td', null, trDate(x.date)), h('td', null, KIND_SHORT[x.kind] || x.kind),
      h('td', null, x.productName ? `${x.productName}: ${(x.quantityMilli / 1000).toLocaleString('tr-TR')} ${x.unit} × ${tl(x.unitPriceKurus)}` : (x.note || '—')),
      h('td', { style: { textAlign: 'right' } }, tl(x.amountKurus)), h('td', null, x.kind === 'cari' ? 'Borçtan düştü' : x.kind === 'toptanci' ? 'Peşin (borca etkisi yok)' : d.balance > 0 ? 'Borç' : ''));
  });
  const mo = openModal({ title: s.name, wide: true, body: h('div', null,
    h('div', { class: 'tools' }, tag(s.category || 'Kategori yok'), s.contactName ? tag(s.contactName) : null, s.phone ? tag(s.phone) : null),
    s.address || s.note ? h('p', { class: 'hint' }, [s.address, s.note].filter(Boolean).join(' · ')) : null,
    h('div', { class: 'stats' },
      h('div', { class: 'stat', style: { background: bal > 0 ? '#b3402a' : '#2f7d4f' } }, h('b', { style: { fontSize: '20px' } }, tl(Math.abs(bal))), h('small', null, bal > 0 ? 'Güncel borcumuz' : bal < 0 ? 'Alacağımız (fazla ödeme)' : 'Borç yok')),
      h('div', { class: 'stat', style: { background: '#3a5a8c' } }, h('b', { style: { fontSize: '20px' } }, tl(sm.toptanci + sm.cari)), h('small', null, 'Bu ay ödenen')),
      h('div', { class: 'stat', style: { background: '#8a6a1f' } }, h('b', { style: { fontSize: '20px' } }, tl(sm.vadeli)), h('small', null, 'Bu ay vadeli alım'))),
    h('div', { class: 'tools' },
      canWrite() ? h('button', { class: 'btn primary', onclick: () => { mo.close(); entryModal(s, 'cari'); } }, '+ Borç ödemesi yap') : null,
      canWrite() ? h('button', { class: 'btn', onclick: () => { mo.close(); entryModal(s, 'vadeli'); } }, '+ Vadeli alım (borç)') : null,
      canWrite() ? h('button', { class: 'btn', onclick: () => { mo.close(); entryModal(s, 'toptanci'); } }, '+ Peşin alım') : null,
      h('button', { class: 'btn', onclick: () => { mo.close(); productModal(s); } }, 'Ürünler'),
      canWrite() ? h('button', { class: 'btn', onclick: () => { mo.close(); supplierForm(s); } }, 'Bilgileri düzenle') : null),
    rows.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Tarih', 'Tür', 'Ayrıntı', 'Tutar', ''].map((x, i) => h('th', { style: i === 3 ? { textAlign: 'right' } : null }, x)))), h('tbody', null, rows)) : h('div', { class: 'hint' }, `${M.ym} ayında bu toptancıyla kayıt yok.`)) });
}

function viewTop() {
  const list = sups(); const q = tr(M.q.trim());
  const shown = list.filter((s) => !q || tr(`${s.name} ${s.category || ''} ${s.contactName || ''}`).includes(q));
  const debt = list.reduce((a, s) => a + Math.max(0, balOf(s.id)), 0); const dc = list.filter((s) => balOf(s.id) > 0).length;
  const led = M.data.ledger || []; let paid = 0; let vad = 0; led.forEach((x) => { const d = delta(x.kind, x.amountKurus || 0); paid += d.toptanci + d.cari; vad += d.vadeli; });
  const qi = h('input', { class: 'inp', placeholder: 'Toptancı ara…', value: M.q, style: { maxWidth: '260px' } });
  qi.addEventListener('input', () => { M.q = qi.value; const pos = qi.selectionStart; paint(); const n = root.querySelector('input[placeholder="Toptancı ara…"]'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } });
  return h('div', null,
    h('div', { class: 'stats' },
      h('div', { class: 'stat', style: { background: '#b3402a' } }, h('b', { style: { fontSize: '20px' } }, tl(debt)), h('small', null, `Toplam borcumuz (${dc} toptancı)`)),
      h('div', { class: 'stat', style: { background: '#3a5a8c' } }, h('b', { style: { fontSize: '20px' } }, tl(paid)), h('small', null, `${M.ym} ödenen`)),
      h('div', { class: 'stat', style: { background: '#8a6a1f' } }, h('b', { style: { fontSize: '20px' } }, tl(vad)), h('small', null, `${M.ym} vadeli alım`)),
      h('div', { class: 'stat', style: { background: '#2f7d4f' } }, h('b', { style: { fontSize: '20px' } }, String(list.length)), h('small', null, 'Kayıtlı toptancı'))),
    h('div', { class: 'tools' }, qi,
      canWrite() ? h('button', { class: 'btn primary', onclick: () => supplierForm(null) }, '+ Yeni toptancı') : null,
      canWrite() ? h('button', { class: 'btn', onclick: () => entryModal(null, 'cari') }, '+ Borç ödemesi') : null),
    shown.length ? h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(230px,1fr))', gap: '12px' } }, shown.map((s) => { const b = balOf(s.id);
      return h('div', { class: 'card', style: { cursor: 'pointer', marginBottom: 0 }, onclick: () => supplierDetail(s) },
        h('b', { style: { fontSize: '16px' } }, s.name), h('div', { class: 'hint', style: { margin: '2px 0 8px' } }, s.category || '—'),
        h('div', { style: { fontSize: '18px', fontWeight: '700', color: b > 0 ? '#b3402a' : b < 0 ? '#2f7d4f' : 'inherit' } }, b > 0 ? 'Borç ' + tl(b) : b < 0 ? 'Alacak ' + tl(-b) : 'Borç yok'));
    })) : h('div', { class: 'hint' }, list.length ? 'Aramaya uyan toptancı yok.' : 'Henüz toptancı yok. "Yeni toptancı" ile ekleyin.'));
}

// ---------- Mal girişi ----------
function viewEntries() {
  const list = sups();
  const rows = ((M.data.ledger || []).filter((x) => !String(x.kind).startsWith('iptal_') && x.kind !== 'acilis' && (!M.sid || x.supplierId === M.sid))
    .filter((x) => !M.stat || (M.stat === 'vadeli' ? x.kind === 'vadeli' : M.stat === 'odendi' ? x.kind === 'toptanci' : x.kind === 'cari'))).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const alim = rows.filter((x) => x.kind === 'toptanci' || x.kind === 'vadeli').reduce((t, x) => t + (x.amountKurus || 0), 0);
  const cari = rows.filter((x) => x.kind === 'cari').reduce((t, x) => t + (x.amountKurus || 0), 0);
  const ST = { toptanci: 'Peşin', vadeli: 'Borç', cari: 'Borç ödemesi' };
  return h('div', null,
    h('div', { class: 'tools' },
      (() => { const e = sel([['', 'Tüm toptancılar'], ...list.map((s) => [s.id, s.name])], M.sid, (v) => { M.sid = v; paint(); }); e.style.width = 'auto'; e.style.minWidth = '200px'; return e; })(),
      (() => { const e = sel([['', 'Tüm durumlar'], ['odendi', 'Peşin alım'], ['vadeli', 'Vadeli alım (borç)'], ['cari', 'Borç ödemesi']], M.stat, (v) => { M.stat = v; paint(); }); e.style.width = 'auto'; e.style.minWidth = '180px'; return e; })(),
      canWrite() ? h('button', { class: 'btn primary', onclick: () => entryModal(null, 'vadeli') }, '+ Mal girişi') : null),
    rows.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Tarih', 'Toptancı', 'Ürün / not', 'Durum', 'Tutar'].map((x, i) => h('th', { style: i === 4 ? { textAlign: 'right' } : null }, x)))),
      h('tbody', null, rows.map((x) => h('tr', null, h('td', null, trDate(x.date)), h('td', null, x.supplier),
        h('td', null, x.productName ? `${(x.quantityMilli / 1000).toLocaleString('tr-TR')} ${x.unit} ${x.productName}` : (x.note || KIND_SHORT[x.kind])),
        h('td', null, h('span', { class: 'tag', style: { background: x.kind === 'vadeli' ? '#f5d9d3' : '#d6ecdc' } }, ST[x.kind] || '—')), h('td', { style: { textAlign: 'right' } }, tl(x.amountKurus)))))) : h('div', { class: 'hint' }, 'Bu aralıkta kayıt yok.'),
    h('div', { class: 'tools', style: { marginTop: '10px' } }, tag('Listelenen alımlar: ' + tl(alim)), tag('Listelenen borç ödemeleri: ' + tl(cari))));
}

// ---------- Gün sonu (gelir-gider) ----------
function cashDay(s, led) {
  const g = (k) => (s && s[k]) || 0; const by = (kind) => led.filter((x) => x.kind === kind).reduce((a, x) => a + x.amountKurus, 0);
  const cafe = by('cafe'); const hasStaff = led.some((x) => x.kind === 'pAvans' || x.kind === 'pMaas'); const personelEff = hasStaff ? by('pAvans') + by('pMaas') : g('personel');
  const tp = by('toptanci') + by('cari'); const km = g('kasaMasraf') + tp; // toptancıya ödemeler günlük kasa masrafına otomatik eklenir
  const kasaGirilen = g('kasaNakit') > 0 ? g('kasaNakit') : g('sistemNakit'); const giderNakit = km + personelEff;
  const nakitFark = s ? kasaGirilen + km - g('sistemNakit') : 0; const krediFark = g('pos') - g('sistemKredi');
  const gelir = kasaGirilen + giderNakit + g('pos') + g('havale') + g('trendyol') + g('odeal') + g('kappGelir') + cafe; const gider = giderNakit + g('fatura');
  return { gelir, gider, net: gelir - gider, nakitFark, krediFark, kasaGirilen, kasaToplamNakit: kasaGirilen + g('kappKurye'), cebe: kasaGirilen + g('kappKurye'), cafe, personelEff, hasStaff, giderNakit, tp };
}
const dayLed = (day) => [...(M.data.ledgerDays || []).filter((x) => x.date === day).flatMap((x) => ['toptanci', 'vadeli', 'cari'].map((k) => ({ kind: k, amountKurus: x[k] || 0 }))), ...(M.data.cafe || []).filter((x) => x.date === day).map((x) => ({ kind: 'cafe', amountKurus: x.amountKurus })),
  ...(M.data.staffDays || []).filter((x) => x.date === day).flatMap((x) => [{ kind: 'pAvans', amountKurus: x.avans }, { kind: 'pMaas', amountKurus: x.maas }])];
const SAVED_FIELDS = [['kasaNakit', 'Kasa nakit'], ['pos', 'POS cihazı kredi'], ['kasaMasraf', 'Kasa masrafları'], ['havale', 'Havale / EFT'], ['kappKurye', 'Kapp kurye nakit'], ['trendyol', 'Trendyol'], ['odeal', 'Ödeal'], ['kappGelir', 'Kapp geliri'], ['fatura', 'Faturalar'], ['personel', 'Personel avans/ödeme'], ['ikram', 'İkram / zayi / fire'], ['birakilan', 'Ertesi güne bırakılan nakit']];
// Gün sonu: rakamlar yalnızca Finans > Gün Sonu formundan girilir (tek giriş yeri, çakışma olmaz).
// Bu sekme kaydı gösterir ve POS satışlarıyla sağlamasını yapar.
function viewDay() {
  const day = M.day; const rec = (M.data.days || []).find((x) => x.date === day);
  const [yy, mm, dd] = day.split('-').map(Number); const sys = systemOf(new Date(yy, mm - 1, dd).getTime());
  const led = dayLed(day); const c = cashDay(rec, led);
  const row = (l, v, cls) => h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '5px 0', borderBottom: '1px solid #eee', color: cls || 'inherit' } }, h('span', null, l), h('b', null, v));
  const check = (label, saved, now) => { const ok = saved === now; return row(label, ok ? `✓ ${tl(now)}` : `⚠ Kayıt ${tl(saved)} · şimdi ${tl(now)}`, ok ? '#2f7d4f' : '#b3402a'); };
  const dif = (x) => (x === 0 ? 'Tutuyor' : x > 0 ? `Fazla ${tl(x)}` : `Eksik ${tl(-x)}`);
  const di = h('input', { type: 'date', class: 'inp', value: day, max: todayStr(), style: { width: '170px' } });
  di.addEventListener('change', () => { if (!di.value) return; M.day = di.value; const ym = di.value.slice(0, 7); if (ym !== M.ym) { M.ym = ym; load(); } else paint(); });
  const warn = rec && (rec.sistemNakit !== sys.sistemNakit || rec.sistemKredi !== sys.sistemKredi || (rec.tickets || 0) !== sys.tickets);
  return h('div', null,
    h('div', { class: 'tools' }, di, tag(rec ? 'Kayıtlı gün' : 'Bu gün için kayıt yok'),
      h('button', { class: 'btn sm', onclick: () => { M.day = todayStr(); const ym = M.day.slice(0, 7); if (ym !== M.ym) { M.ym = ym; load(); } else paint(); } }, 'Bugün'),
      h('button', { class: 'btn primary', onclick: () => go('#/dayend') }, 'Gün sonu formunu aç (Finans)')),
    h('p', { class: 'hint' }, 'Rakamlar tek yerden, Finans → Gün Sonu formundan girilir. Burası o kaydı gösterir ve POS satışlarıyla karşılaştırır (sağlama). Kapp ve ikram/zayi alanları Club panelinden girilir.'),
    (() => { const by = (k) => led.filter((x) => x.kind === k).reduce((t, x) => t + x.amountKurus, 0); const tp = by('toptanci'); const vd = by('vadeli'); const cr = by('cari'); const cf = by('cafe'); const st = by('pAvans') + by('pMaas');
      return h('div', { class: 'card' }, h('b', null, 'O güne işlenen diğer kayıtlar'),
        row('Toptancıya peşin alım', tl(tp)), row('Toptancıya borç ödemesi', tl(cr)), row('Vadeli alım (borç yazıldı)', tl(vd)), row('Cafe satışı', tl(cf)), row('Personel avans / maaş', tl(st)),
        h('div', { class: 'hint' }, 'Toptancıya peşin alım ve borç ödemeleri o günün kasa masrafına otomatik eklenir (aylık kâr hesabında ayrıca hammadde sayılır, çift sayılmaz). Vadeli alım para çıkışı olmadığı için gidere girmez.')); })(),
    h('div', { class: 'card' }, h('b', null, 'POS satışlarından şimdi hesaplanan'),
      row('Nakit', tl(sys.sistemNakit)), row('Kart (Ödeal ve Trendyol hariç)', tl(sys.sistemKredi)), row('Havale / diğer', tl(sys.havale)), row('Trendyol', tl(sys.trendyol)), row('Ödeal', tl(sys.odeal)), row('Kapanan hesap', String(sys.tickets))),
    rec ? h('div', { class: 'card' }, h('b', null, 'Gün sonu kaydı'), h('div', { class: 'hint' }, `Kaydeden: ${rec.updatedByName || '—'}${rec.note ? ' · ' + rec.note : ''}`),
      ...SAVED_FIELDS.filter(([k]) => rec[k]).map(([k, l]) => row(l, tl(rec[k]))), SAVED_FIELDS.every(([k]) => !rec[k]) ? h('div', { class: 'hint' }, 'Kayıtta tutar yok.') : null) : null,
    rec ? h('div', { style: { padding: '12px 14px', borderRadius: '12px', marginBottom: '12px', fontWeight: '700', fontSize: '16px', background: !warn && c.nakitFark === 0 && c.krediFark === 0 ? '#d6ecdc' : '#f5d9d3', color: !warn && c.nakitFark === 0 && c.krediFark === 0 ? '#1f6a3d' : '#9a2f1b' } },
      !warn && c.nakitFark === 0 && c.krediFark === 0 ? '✓ Hesap tutuyor' : '⚠ Hesap tutmuyor: ' + [c.nakitFark !== 0 ? 'nakit ' + dif(c.nakitFark).toLocaleLowerCase('tr') : '', c.krediFark !== 0 ? 'kart ' + dif(c.krediFark).toLocaleLowerCase('tr') : '', warn ? 'kayıtlı sistem rakamı POS ile farklı' : ''].filter(Boolean).join(' · ')) : null,
    rec ? h('div', { class: 'card' }, h('b', null, 'Sağlama'),
      check('Sistem nakit', rec.sistemNakit || 0, sys.sistemNakit), check('Sistem kart', rec.sistemKredi || 0, sys.sistemKredi), (() => { const ok = (rec.tickets || 0) === sys.tickets; return row('Kapanan hesap sayısı', ok ? `✓ ${sys.tickets}` : `⚠ Kayıt ${rec.tickets || 0} · şimdi ${sys.tickets}`, ok ? '#2f7d4f' : '#b3402a'); })(),
      row('Nakit farkı (kasa nakit + masraflar − sistem nakit)', dif(c.nakitFark), c.nakitFark < 0 ? '#b3402a' : c.nakitFark > 0 ? '#2f7d4f' : null),
      row('Kart farkı (POS cihazı − sistem kart)', dif(c.krediFark), c.krediFark < 0 ? '#b3402a' : c.krediFark > 0 ? '#2f7d4f' : null),
      c.tp ? row('Toptancı ödemeleri (kasa masrafına otomatik eklendi)', tl(c.tp)) : null,
      row('Toplam gelir', tl(c.gelir) + (c.cafe ? ` (cafe satışı ${tl(c.cafe)} dahil)` : ''), '#2f7d4f'), row('Toplam gider', tl(c.gider), '#b3402a'), row('Günlük net', tl(c.net), c.net < 0 ? '#b3402a' : null),
      warn ? h('p', { class: 'hint', style: { color: '#b3402a' } }, 'Kayıttaki sistem rakamları şimdiki POS satışlarından farklı: kayıttan sonra hesap eklenmiş, değiştirilmiş veya iptal edilmiş olabilir. Gün sonu formunu açıp tekrar kaydedin.') : null) : null);
}

// ---------- sayfa ----------
function paint() {
  if (!root) return;
  // Kasiyer "Gün Sonu Sağlama"yı (kasa açık/fazla karşılaştırması) görmez; bunu yönetim görür.
  const cs = currentStaff(); const hideSaglama = !!cs && cs.role === 'cashier';
  const TABS = [['top', 'Toptancı'], ['giris', 'Mal girişi'], ['gider', 'Alış / Gider'], ['cafe', 'Cafe satışı'], ['calisan', 'Çalışanlar'], ...(hideSaglama ? [] : [['gun', 'Gün Sonu Sağlama']])];
  if (hideSaglama && M.tab === 'gun') M.tab = 'top';
  const head = h('div', { class: 'tools' }, h('h2', { style: { margin: 0, flex: 1 } }, 'Muhasebe'), monthBar(() => { M.form = null; M.day = M.ym === todayStr().slice(0, 7) ? todayStr() : monthRange(M.ym)[1]; }), h('button', { class: 'btn sm', onclick: () => load() }, '↻ Yenile'));
  const tabs = h('div', { class: 'tools' }, TABS.map(([id, l]) => h('button', { class: 'btn' + (M.tab === id ? ' primary' : ''), onclick: () => { M.tab = id; paint(); } }, l)));
  let body;
  if (!cloudOn()) body = h('div', { class: 'hint' }, 'Muhasebe için Müptela Club bağlantısı gerekir. Önce Club hesabınızla giriş yapın.');
  else if (['gider', 'cafe', 'calisan'].includes(M.tab)) body = M.tab === 'gider' ? viewExpense(M.ym, paint) : M.tab === 'cafe' ? viewSales(M.ym, paint) : viewStaff(M.ym, paint);
  else if (M.err) body = h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, M.err), h('div', null, h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => load() }, 'Tekrar dene')));
  else if (!M.data) body = h('div', { class: 'hint' }, M.loading ? 'Yükleniyor…' : '');
  else body = h('div', null, M.loading ? h('div', { class: 'hint' }, 'Güncelleniyor…') : null, M.tab === 'top' ? viewTop() : M.tab === 'giris' ? viewEntries() : viewDay());
  root.replaceChildren(head, tabs, body);
}

export function renderMuhasebe() {
  if (!can2('muhasebe')) return h('div', { class: 'main' }, h('div', { class: 'hint' }, 'Bu bölüme erişim yetkiniz yok.'));
  const fresh = !root || !root.isConnected;
  if (!root) root = h('div', { class: 'main' });
  if (fresh) { M.data = null; M.err = ''; M.form = null; M.ym = todayStr().slice(0, 7); M.day = todayStr(); paint(); if (cloudOn()) load(); }
  return root;
}
