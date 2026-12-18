// Masa / sipariş ekranı
import { h, uid, tl, tlShort, parseTL, norm, agoText, codeOf } from './util.js';
import { staffName } from './auth.js';
import { S, getData, mutate, logAct, ticketById, itemById, catById, sortedCats, lineTotal, ticketSub, ticketTotal, ticketPaid, ticketRemaining, openTickets, newTicket } from './store.js';
import { icon, toast, openModal, confirmBox, promptBox } from './ui.js';
import { printReceipt, sendKitchen } from './print.js';
import { askPrint } from './printask.js';
import { openPayment, closeTicket } from './payment.js';
import { go } from './main.js';
import { pickCariAccount } from './caripick.js';
import { can, can2 } from './auth.js';
import { deliveryModal, editCustomer } from './delivery.js';
import { cancelReason, recordCancel, askReason } from './reasons.js';
import { emit, ticketPayload } from './lan.js';

let mTab = 'prod'; // telefonda: 'prod' | 'order'
let curCat = null;
let query = '';
let favTab = false;
let openG; // açık kategori grubu
let sel = new Set(); let selTid = null; // seçili satırlar (lid)

const optSub = (l) => [...(l.options || []).map((o) => o.choice + (o.extraKurus ? ` (+${tlShort(o.extraKurus)})` : '')), l.note ? 'Not: ' + l.note : ''].filter(Boolean).join(' · ');

async function sendKitchenToast(id) {
  const r = await sendKitchen(id);
  if (!r.ok) toast('Mutfak fişi gönderilemedi: ' + r.errors.join('; '), 'err');
  else { const tt = ticketById(id); if (tt) emit('mutfaga_gonderildi', ticketPayload(tt)); }
  return r;
}

function addLine(tid, item, { qty = 1, options = [], note = '', extraKurus = 0 }) {
  if (!can2('yeni_siparis')) { toast('Sipariş ekleme yetkiniz yok.', 'err'); return; }
  mutate((d) => {
    const t = d.tickets.find((x) => x.id === tid);
    const extraOpt = options.reduce((a, o) => a + (o.extraKurus || 0), 0);
    const ex = extraKurus + extraOpt;
    const same = t.lines.find((l) => l.itemId === item.id && !options.length && !(l.options || []).length && !note && !l.note && !ex && !l.extraKurus);
    if (same) { same.qty += qty; return; }
    t.lines.push({ lid: uid(), itemId: item.id, name: item.name, qty, priceKurus: item.priceKurus, extraKurus: ex, note, options, sentQty: 0 });
  });
}

// Ürün / satır düzenleme penceresi. line verilirse düzenleme, yoksa yeni ekleme.
function openItemModal(tid, item, line) {
  let qty = line ? line.qty : 1; let portion = 1;
  const picks = {}; // grup adı -> seçilen seçenek adları
  (line ? line.options : []).forEach((o) => { (picks[o.group] ||= []).push(o.choice); });
  const note = h('textarea', { class: 'inp', rows: 2, placeholder: 'Örn. şekersiz, buz olmasın…' }, line ? line.note : '');
  const manual = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '0', value: line && line.manualExtra ? (line.manualExtra / 100).toString().replace('.', ',') : '' });
  const body = h('div');
  let m;
  function draw() {
    const put = (...k) => body.replaceChildren(...k.flat().filter(Boolean)); // null eleman "null" yazısı olmasın
    put(
      h('div', { class: 'qtyrow' }, [1, 2, 3, 4, 5].map((n) => h('button', { class: qty === n ? 'on' : '', onclick: () => { qty = n; draw(); } }, n))),
      h('div', { class: 'two', style: { marginBottom: '10px' } },
        h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Adet'), h('input', { type: 'number', min: 1, class: 'inp', value: qty, onchange: (e) => { qty = Math.max(1, parseInt(e.target.value) || 1); draw(); } })),
        h('div', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Birim fiyat'), h('div', { style: { padding: '9px 0', fontWeight: 800, fontSize: '18px' } }, tl(item.priceKurus)))),
      item.portions && !line ? h('div', { class: 'og' }, h('h4', null, 'Porsiyon'), h('div', { class: 'chs' }, [[1, '1 Porsiyon'], [1.5, '1,5 Porsiyon'], [0.5, 'Yarım']].map(([f, lab]) => h('button', { class: 'ch' + (portion === f ? ' on' : ''), onclick: () => { portion = f; draw(); } }, lab)))) : null,
      ...(item.options || []).map((g) => h('div', { class: 'og' }, h('h4', null, g.name + (g.required ? ' *' : '')),
        h('div', { class: 'chs' }, g.choices.map((c) => {
          const on = (picks[g.name] || []).includes(c.name);
          return h('button', { class: 'ch' + (on ? ' on' : ''), onclick: () => {
            const cur = picks[g.name] || [];
            picks[g.name] = g.multiple ? (on ? cur.filter((x) => x !== c.name) : [...cur, c.name]) : (on ? [] : [c.name]);
            draw();
          } }, c.name + (c.extraKurus ? ` +${tlShort(c.extraKurus)}` : ''));
        })))),
      S().lineNoteMode === 'kapali' ? null : h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Açıklama' + (S().lineNoteMode === 'zorunlu' ? ' (zorunlu)' : ' (isteğe bağlı)')), note),
      h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Ekstra ücret (₺)'), manual));
  }
  draw();
  function save() {
    if (S().lineNoteMode === 'zorunlu' && !note.value.trim()) { toast('Açıklama yazmalısınız.', 'err'); return; }
    for (const g of item.options || []) if (g.required && !(picks[g.name] || []).length) { toast(`"${g.name}" seçmelisiniz.`, 'err'); return; }
    const options = [];
    for (const g of item.options || []) for (const cn of picks[g.name] || []) { const c = g.choices.find((x) => x.name === cn); if (c) options.push({ group: g.name, choice: c.name, extraKurus: c.extraKurus || 0 }); }
    let man = manual.value.trim() ? parseTL(manual.value) : 0; if (!Number.isFinite(man)) man = 0;
    if (line) {
      mutate((d) => { const l = d.tickets.find((x) => x.id === tid).lines.find((x) => x.lid === line.lid); l.qty = qty; l.options = options; l.note = note.value.trim(); l.manualExtra = man; l.extraKurus = man + options.reduce((a, o) => a + o.extraKurus, 0); });
    } else addLine(tid, portion === 1 ? item : { ...item, priceKurus: Math.round(item.priceKurus * portion), name: item.name + (portion === 0.5 ? ' (Yarım)' : ' (1,5)') }, { qty, options, note: note.value.trim(), extraKurus: man });
    m.close();
  }
  const foot = [];
  foot.push(h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', id: 'item-save', onclick: save }, 'Kaydet'));
  const onKey = (e) => { if (e.key === 'Enter' && e.target.tagName !== 'TEXTAREA' && m && m.el.isConnected && document.querySelectorAll('.modal-bg').length === 1) { e.preventDefault(); save(); } };
  document.addEventListener('keydown', onKey);
  m = openModal({ title: item.name, body, footer: foot, onClose: () => document.removeEventListener('keydown', onKey) });
}

function moveTable(t) {
  const d = getData();
  const others = openTickets().filter((x) => x.id !== t.id);
  let m;
  const pick = async (tb) => {
    const target = others.find((x) => x.tableId === tb.id);
    if (target) {
      if (!can2('masa_birlestir')) { toast('Masa birleştirme yetkiniz yok.', 'err'); return; }
      if (!(await confirmBox(`${tb.name} masasında açık hesap var (${tl(ticketTotal(target))}). ${t.name} hesabı onunla birleştirilsin mi?`, { title: 'Masa birleştirme', okText: 'Evet, birleştir', cancelText: 'Vazgeç' }))) return;
      const from = t.name;
      mutate((x) => { const src = x.tickets.find((z) => z.id === t.id); const to = x.tickets.find((z) => z.id === target.id); if (!src || !to) return;
        to.lines.push(...JSON.parse(JSON.stringify(src.lines))); to.payments.push(...JSON.parse(JSON.stringify(src.payments)));
        to.discountKurus = (to.discountKurus || 0) + (src.discountKurus || 0);
        (to.moves ||= []).push({ from, to: tb.name, at: Date.now(), by: staffName(), merge: true });
        x.tickets = x.tickets.filter((z) => z.id !== t.id); });
      logAct('Masa birleştirildi', `${from} → ${tb.name}`); m.close(); toast(`${from} → ${tb.name} birleştirildi.`); go('#/ticket/' + target.id); return;
    }
    if (!can2('bos_masa_tasima')) { toast('Boş masaya taşıma yetkiniz yok.', 'err'); return; }
    const from = t.name; mutate((x) => { const k = x.tickets.find((z) => z.id === t.id); (k.moves ||= []).push({ from, to: tb.name, at: Date.now(), by: staffName() }); k.tableId = tb.id; k.name = tb.name; k.kind = 'masa'; });
    logAct('Masa taşındı', `${from} → ${tb.name}`); m.close(); toast(`${from} → ${tb.name} taşındı.`); go(location.hash);
  };
  const body = h('div', null, h('div', { class: 'hint', style: { marginBottom: '8px' } }, 'Boş masa seçerseniz hesap taşınır; ● işaretli dolu masayı seçerseniz hesaplar birleştirilir.'),
    S().areas.map((a) => h('div', null, h('div', { class: 'sect' }, a),
      h('div', { class: 'chs', style: { marginBottom: '10px' } }, d.tables.filter((x) => x.area === a && x.active !== false && x.id !== t.tableId).sort((p, q) => p.order - q.order).map((tb) => {
        const busy = others.some((x) => x.tableId === tb.id);
        return h('button', { class: 'ch', disabled: busy ? !can2('masa_birlestir') : !can2('bos_masa_tasima'), onclick: () => pick(tb) }, tb.name + (busy ? ' ●' : '')); })))));
  m = openModal({ title: 'Masayı taşı / birleştir', body, wide: true });
}


// ---- Taşı akışı: 1) ürün seç  2) neden  3) hedef ----
function doTransfer(t, lids, { target = null, tb = null }) {
  const src = ticketById(t.id); if (!src) return;
  const all = lids.size === src.lines.length;
  const paidSet = new Set(src.payments.flatMap((p) => p.lids || []));
  const occupied = !!target;
  if (all && target && !can2('masa_birlestir')) { toast('Masa birleştirme yetkiniz yok.', 'err'); return; }
  if (all && !target && !can2('bos_masa_tasima')) { toast('Boş masaya taşıma yetkiniz yok.', 'err'); return; }
  if (!all && !can2('urun_tasima')) { toast('Ürün taşıma yetkiniz yok.', 'err'); return; }
  const from = src.name;
  if (all && !target) { // tüm hesap boş masaya
    mutate((x) => { const k = x.tickets.find((z) => z.id === t.id); (k.moves ||= []).push({ from, to: tb.name, at: Date.now(), by: staffName() }); k.tableId = tb.id; k.name = tb.name; k.kind = 'masa'; });
    logAct('Masa taşındı', `${from} → ${tb.name}`); toast(`${from} → ${tb.name} taşındı.`); go(location.hash); return;
  }
  let tid = target ? target.id : null;
  if (!tid) tid = newTicket({ tableId: tb.id, name: tb.name });
  const toName = target ? target.name : tb.name;
  if (all) {
    mutate((x) => { const a = x.tickets.find((z) => z.id === t.id); const to = x.tickets.find((z) => z.id === tid); if (!a || !to) return;
      to.lines.push(...JSON.parse(JSON.stringify(a.lines))); to.payments.push(...JSON.parse(JSON.stringify(a.payments))); to.discountKurus = (to.discountKurus || 0) + (a.discountKurus || 0);
      (to.moves ||= []).push({ from, to: toName, at: Date.now(), by: staffName(), merge: true }); x.tickets = x.tickets.filter((z) => z.id !== t.id); });
    logAct('Masa birleştirildi', `${from} → ${toName}`); toast(`${from} → ${toName} birleştirildi.`); go('#/ticket/' + tid); return;
  }
  const mv = src.lines.filter((l) => lids.has(l.lid) && !paidSet.has(l.lid));
  if (!mv.length) { toast('Seçili ürünlerin ödemesi alınmış; taşınamaz.', 'err'); return; }
  const ids = new Set(mv.map((l) => l.lid));
  mutate((x) => { const a = x.tickets.find((z) => z.id === t.id); const to = x.tickets.find((z) => z.id === tid); to.lines.push(...JSON.parse(JSON.stringify(mv))); a.lines = a.lines.filter((l) => !ids.has(l.lid)); });
  logAct('Ürün taşındı', `${from} → ${toName}: ${mv.map((l) => l.qty + '× ' + l.name).join(', ')}`); toast(`${mv.length} ürün ${toName} hesabına taşındı.`);
  const rest = ticketById(t.id); if (rest && !rest.lines.length) { if (rest.payments.length) closeTicket(t.id); else mutate((x) => { x.tickets = x.tickets.filter((z) => z.id !== t.id); }); go('#/tables'); } else go(location.hash);
  void occupied;
}
function moveFlow(t) {
  const src = ticketById(t.id); if (!src || !src.lines.length) { moveTable(t); return; }
  const paidSet = new Set(src.payments.flatMap((p) => p.lids || []));
  const sel = new Set(src.lines.map((l) => l.lid)); let m;
  const body = h('div');
  const draw = () => body.replaceChildren(h('div', { class: 'hint', style: { marginBottom: '8px' } }, 'Taşınacak ürünleri seçin (hepsi seçiliyse tüm hesap taşınır).'),
    h('label', { style: { display: 'flex', gap: '8px', fontWeight: 700, marginBottom: '6px' } }, h('input', { type: 'checkbox', checked: sel.size === src.lines.length, onchange: (e) => { if (e.target.checked) src.lines.forEach((l) => sel.add(l.lid)); else sel.clear(); draw(); } }), 'Tümü'),
    ...src.lines.map((l) => h('label', { class: 'card', style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '6px', padding: '8px 12px' } }, h('input', { type: 'checkbox', checked: sel.has(l.lid), onchange: (e) => { if (e.target.checked) sel.add(l.lid); else sel.delete(l.lid); draw(); } }), h('span', { style: { flex: 1 } }, `${l.qty}× ${l.name}`, paidSet.has(l.lid) ? ' ✓ ödendi' : ''), h('b', null, tl(lineTotal(l))))),
    h('button', { class: 'btn primary', style: { width: '100%', marginTop: '8px' }, disabled: !sel.size, onclick: () => { m.close(); purpose(new Set(sel)); } }, 'Devam'));
  draw();
  m = openModal({ title: 'Taşı — ürün seç', body });
  function purpose(lids) {
    const m2 = openModal({ title: 'Neden taşıyorsunuz?', body: h('div', null,
      h('button', { class: 'btn', style: { display: 'block', width: '100%', marginBottom: '10px', padding: '16px', textAlign: 'left' }, onclick: () => { m2.close(); pickOpen(lids); } }, h('b', null, 'Hesabı kapatmak için'), h('div', { class: 'hint' }, 'Başka bir masanın açık hesabına eklenir (o masa ödeme yapıyor).')),
      h('button', { class: 'btn', style: { display: 'block', width: '100%', padding: '16px', textAlign: 'left' }, onclick: () => { m2.close(); pickTable(lids); } }, h('b', null, 'Başka masaya geçti'), h('div', { class: 'hint' }, 'Alanlardan (Salon vb.) masa seçin.'))) });
  }
  function pickOpen(lids) {
    const others = openTickets().filter((x) => x.id !== t.id && x.kind !== 'hizli');
    const m3 = openModal({ title: 'Hangi açık hesaba eklensin?', wide: true, body: others.length ? h('div', { class: 'chs' }, others.map((x) => h('button', { class: 'ch', onclick: () => { m3.close(); doTransfer(t, lids, { target: x }); } }, `${x.name} · ${tl(ticketTotal(x))}`))) : h('div', { class: 'hint' }, 'Başka açık hesap yok.') });
  }
  function pickTable(lids) {
    const d = getData(); const others = openTickets().filter((x) => x.id !== t.id);
    const m4 = openModal({ title: 'Hangi masaya geçti?', wide: true, body: h('div', null, S().areas.map((a) => h('div', null, h('div', { class: 'sect' }, a),
      h('div', { class: 'chs', style: { marginBottom: '10px' } }, d.tables.filter((x) => x.area === a && x.active !== false && x.id !== src.tableId).sort((p, q) => p.order - q.order).map((tb) => {
        const tg = others.find((x) => x.tableId === tb.id);
        return h('button', { class: 'ch', onclick: () => { m4.close(); doTransfer(t, lids, tg ? { target: tg } : { tb }); } }, tb.name + (tg ? ' ●' : '')); }))))) });
  }
}

async function otherMenu(t) {
  const body = h('div', { class: 'ogrid' });
  let m;
  const IC = { 'İndirim uygula': '％', 'Kampanya uygula': '🎁', 'Hesap notu': '💬', 'Hesabı yeniden adlandır': '✏️', 'Mutfağa / bara şimdi gönder': '🍳', 'Teslimat / Kurye': '🛵', 'Hesabı iptal et (sil)': '🗑' };
  const btn = (label, fn, cls = '', ic = '') => h('button', { class: 'otile ' + cls, onclick: async () => { m.close(); await fn(); } }, h('span', { class: 'oi' }, ic || IC[label] || '•'), h('span', null, label));
  body.append(...[
    can2('bos_masa_tasima') || can2('masa_birlestir') || can2('urun_tasima') ? btn('Masa Taşıma', () => moveFlow(t), '', '✥') : null,
    btn('Hesabı Böl', async () => {
      const v = await promptBox({ title: 'Hesabı böl', label: 'Kaç kişi?', placeholder: '2' }); const n = parseInt(v, 10); if (!n || n < 2) return;
      const rem = ticketRemaining(ticketById(t.id)); const per = Math.ceil(rem / n); let mm; const paidN = new Set();
      const bd = h('div'); const dr = () => bd.replaceChildren(h('div', { class: 'hint' }, `Kalan ${tl(rem)} · kişi başı ${tl(per)}`), ...Array.from({ length: n }, (_, i) => h('button', { class: 'btn' + (paidN.has(i) ? '' : ' primary'), style: { display: 'block', width: '100%', marginBottom: '8px' }, disabled: paidN.has(i) || !can2('odeme_al'), onclick: () => { mm.close(); paidN.add(i); openPayment(t.id, { amountKurus: Math.min(per, ticketRemaining(ticketById(t.id))) }); } }, `${i + 1}. kişi öde — ${tl(per)}`)));
      dr(); mm = openModal({ title: 'Hesabı böl', body: bd });
    }, '', '⑂'),
    can2('cariye_tasima') ? btn('Siparişleri Cariye Taşı', () => toCari(t), '', '🪪') : null,
    btn('Yazdır', () => askPrint(ticketById(t.id)), '', '🖨'),
    btn('Hesabı Göster', async () => { const x = ticketById(t.id); openModal({ title: `${x.name} · #${x.no}`, body: h('div', null, ...x.lines.map((l) => h('div', { class: 'pkd-row' }, h('span', { class: 'q' }, l.qty + 'x'), h('span', { class: 'n' }, l.name), h('b', null, tl(lineTotal(l))))), h('div', { class: 'sumrow' }, h('span', null, 'Toplam'), h('b', null, tl(ticketTotal(x)))), h('div', { class: 'sumrow' }, h('span', null, 'Ödenen'), h('b', null, tl(ticketPaid(x)))), h('div', { class: 'sumrow' }, h('span', null, 'Kalan'), h('b', null, tl(ticketRemaining(x)))))}); }, '', '🧾'),
    can2('yeni_siparis') ? btn('Servis Ücreti', async () => {
      const v = await promptBox({ title: 'Servis ücreti', label: 'Tutar (₺) veya yüzde için % ile yazın (ör. 10%)', placeholder: '10%' }); if (v === null) return; const sub = ticketSub(ticketById(t.id)); const s2 = v.trim(); let k = 0;
      if (s2.endsWith('%')) { const pc = parseFloat(s2.slice(0, -1).replace(',', '.')); k = Number.isFinite(pc) ? Math.round(sub * pc / 100) : 0; } else { k = parseTL(s2); if (!Number.isFinite(k)) k = 0; }
      if (k <= 0) return; mutate((d) => { d.tickets.find((x) => x.id === t.id).lines.push({ lid: uid(), itemId: '_servis', name: 'Servis Ücreti', qty: 1, priceKurus: k, extraKurus: 0, options: [], sentQty: 1, doneQty: 1, deliveredQty: 1 }); }); logAct('Servis ücreti', `${t.name}: ${tl(k)}`);
    }, '', '🛎') : null,
    btn('Kişi Sayısı', async () => { const v = await promptBox({ title: 'Kişi sayısı', label: 'Masadaki kişi sayısı', value: String(t.guests || '') }); if (v === null) return; const n = parseInt(v, 10); mutate((d) => { d.tickets.find((x) => x.id === t.id).guests = n > 0 ? n : 0; }); }, '', '👥'),
    btn('Grup Oluştur', async () => { const v = await promptBox({ title: 'Grup oluştur', label: 'Grup / etkinlik adı (hesap adının yanında görünür)', value: t.groupName || '' }); if (v === null) return; mutate((d) => { d.tickets.find((x) => x.id === t.id).groupName = v.trim(); }); }, '', '👫'),
    can2('urun_duzenle') ? btn('Stoğu biten ürünler', () => stockModal('stok'), '', '📦') : null,
    can2('urun_duzenle') ? btn('Satışa Kapalı Ürünler', () => stockModal('kapali'), '', '📦') : null,
    can2('fiyat_degistir') ? btn('İndirim uygula', async () => {
      const v = await promptBox({ title: 'İndirim', label: 'Tutar (₺) veya yüzde için % ile yazın (ör. 10%)', placeholder: '0' });
      if (v === null) return;
      const sub = ticketSub(ticketById(t.id));
      let k = 0; const s = v.trim();
      if (s.endsWith('%')) { const p = parseFloat(s.slice(0, -1).replace(',', '.')); k = Number.isFinite(p) ? Math.round(sub * p / 100) : 0; } else { k = parseTL(s); if (!Number.isFinite(k)) k = 0; }
      mutate((d) => { const q = d.tickets.find((x) => x.id === t.id); q.discountKurus = Math.min(Math.max(0, k), sub); q.discountName = q.discountKurus ? (s.endsWith('%') ? 'İndirim ' + s : 'İndirim') : ''; });
    }) : null,
    can2('fiyat_degistir') ? btn('Kampanya uygula', async () => {
      const cs = getData().campaigns.filter((c) => c.active !== false); if (!cs.length) { toast('Tanımlı kampanya yok (Ayarlar › Kampanyalar).', 'err'); return; }
      const sub = ticketSub(ticketById(t.id)); const body2 = h('div'); let m2;
      cs.forEach((c) => body2.append(h('button', { class: 'btn', style: { display: 'block', width: '100%', marginBottom: '8px', textAlign: 'left' }, onclick: () => { if (c.minKurus && sub < c.minKurus) { toast('Asgari tutar: ' + tl(c.minKurus), 'err'); return; } const k = c.type === 'yuzde' ? Math.round(sub * c.value / 100) : c.value; mutate((d) => { const q = d.tickets.find((x) => x.id === t.id); q.discountKurus = Math.min(k, sub); q.discountName = 'Kampanya: ' + c.name; }); logAct('Kampanya', c.name); m2.close(); } }, c.name + ' — ' + (c.type === 'yuzde' ? '%' + c.value : tl(c.value)))));
      m2 = openModal({ title: 'Kampanya seç', body: body2 });
    }) : null,
    btn('Hesap notu', async () => { const v = await promptBox({ title: 'Hesap notu', label: 'Mutfak fişinde görünür', value: t.note || '', multiline: true }); if (v !== null) mutate((d) => { d.tickets.find((x) => x.id === t.id).note = v.trim(); }); }),
    btn('Hesabı yeniden adlandır', async () => { const v = await promptBox({ title: 'Hesap adı', label: 'Ad', value: t.name }); if (v && v.trim()) mutate((d) => { d.tickets.find((x) => x.id === t.id).name = v.trim(); }); }),
    btn('Mutfağa / bara şimdi gönder', async () => { const r = await sendKitchenToast(t.id); if (r.ok) toast(r.noPrinter ? 'Tanımlı yazıcı yok; satırlar gönderildi sayıldı.' : 'Gönderildi.'); }),
    t.kind === 'paket' ? btn('Teslimat / Kurye', () => deliveryModal(t.id)) : null,
    t.kind === 'paket' ? btn('Adres / Müşteri düzenle', () => editCustomer(t.id, () => go(location.hash)), '', '📍') : null,
    can2('siparis_iptal') ? btn('Hesabı iptal et (sil)', async () => { if (await confirmBox('Bu hesap tamamen silinsin mi? Geri alınamaz.', { danger: true, okText: 'Sil' })) { const reason = await cancelReason('Hesap'); if (reason === null) return; const tt = ticketById(t.id); recordCancel({ what: 'Hesap silindi', ticket: tt, amountKurus: tt ? ticketTotal(tt) : 0, reason }); mutate((d) => { if (d.cloudMeta && d.cloudMeta[t.id]) d.cloudMeta[t.id].cancelReason = reason; d.tickets = d.tickets.filter((x) => x.id !== t.id); }); go('#/tables'); } }, 'danger') : null].filter(Boolean));
  m = openModal({ title: 'Diğer işlemler', body, wide: true });
}


// Hızlı siparişte aynı adla açık hesap varsa önce sorulur: var olana ekle ya da "Ad (1)" olarak yeni aç.
const QUICK_FREE = ['personel', 'ikram'];
async function setQuickName(t, name) {
  const norm = (x) => String(x || '').trim().toLocaleLowerCase('tr');
  const others = getData().tickets.filter((x) => x.status === 'open' && x.id !== t.id);
  const dup = QUICK_FREE.includes(norm(name)) ? null : others.find((x) => norm(x.name) === norm(name));
  if (!dup) { mutate((d) => { d.tickets.find((x) => x.id === t.id).name = name; }); return; }
  const add = await confirmBox(`"${dup.name}" adında açık hesap zaten var (${tl(ticketTotal(dup))}). Var olan hesaba mı eklemek istiyorsunuz?`, { title: 'Aynı isimde hesap var', okText: 'Evet, var olana ekle', cancelText: 'Hayır, yeni aç' });
  if (add) {
    const cur = ticketById(t.id);
    go('#/ticket/' + dup.id);
    mutate((d) => { const src = d.tickets.find((z) => z.id === t.id); const to = d.tickets.find((z) => z.id === dup.id); if (!src || !to) return; if (src.lines.length) { to.lines.push(...JSON.parse(JSON.stringify(src.lines))); } d.tickets = d.tickets.filter((z) => z.id !== t.id); });
    logAct('Aynı isimli hesaba eklendi', `${name}${cur && cur.lines.length ? ' · ' + cur.lines.length + ' satır' : ''}`);
    setTimeout(() => go('#/ticket/' + dup.id), 0); return;
  }
  let n = 1; while (others.some((x) => norm(x.name) === norm(`${name} (${n})`))) n++;
  mutate((d) => { d.tickets.find((x) => x.id === t.id).name = `${name} (${n})`; });
  toast(`"${name} (${n})" olarak açıldı.`); go(location.hash);
}

async function toCari(t) {
  const rem = ticketRemaining(t);
  if (rem <= 0) { toast('Kalan tutar yok.', 'err'); return; }
  const cm = getData().payMethods.find((x) => x.kind === 'cari' && x.active !== false);
  if (!cm) { toast('Ödeme yöntemlerinde "Cari" türünde yöntem yok.', 'err'); return; }
  const pk = await pickCariAccount({ title: 'Cariye yaz', label: `Kalan ${tl(rem)}. Tamamını ya da bir kısmını cariye yazabilirsiniz.`, askAmount: true, maxKurus: rem, defaultKurus: rem });
  if (!pk) return;
  const nm = pk.name; const amt = pk.amountKurus;
  mutate((d) => {
    let c = d.cari.find((k) => k.name.toLocaleLowerCase('tr') === nm.toLocaleLowerCase('tr'));
    if (!c) { c = { id: uid(), name: nm, entries: [] }; d.cari.push(c); }
    c.entries.push({ id: uid(), at: Date.now(), ticketNo: t.no, amountKurus: amt, ...(amt < rem ? { note: 'Kısmi borç (hesap toplamının bir bölümü)' } : {}), lines: (t.lines || []).map((l) => ({ name: l.name, qty: l.qty, priceKurus: (l.priceKurus || 0) + (l.extraKurus || 0), note: l.note || '' })), tname: t.name || '' });
    d.tickets.find((x) => x.id === t.id).payments.push({ id: uid(), methodId: cm.id, methodName: cm.name + ' – ' + nm, kind: 'cari', amountKurus: amt, at: Date.now() });
  });
  if (amt < rem) { logAct('Kısmi cari', `${t.name} → ${nm}: ${tl(amt)}`); toast(`${tl(amt)} cariye yazıldı (${nm}). Kalan ${tl(rem - amt)}.`); go(location.hash); return; }
  await sendKitchenToast(t.id);
  closeTicket(t.id);
  toast('Cariye yazıldı.'); go('#/tables');
}

export function renderTicket(id) {
  const t = ticketById(id);
  if (!t || t.status !== 'open') { setTimeout(() => go('#/tables'), 0); return h('div'); }
  if (t.reopenBackup && !t.reopenTouched) setTimeout(() => mutate((d) => { const k = d.tickets.find((x) => x.id === id); if (k) k.reopenTouched = true; }, { silent: true }), 0); // geri açılan hesaba girildi: otomatik kapanma iptal
  const cats = sortedCats();
  if (!curCat || !cats.some((c) => c.id === curCat)) curCat = cats[0] ? cats[0].id : null;
  const d = getData();

  const back = async () => {
    const unsent = t.lines.filter((l) => l.qty > (l.sentQty || 0));
    if (S().autoKitchen && unsent.length) {
      const n = unsent.reduce((a, l) => a + l.qty - (l.sentQty || 0), 0);
      if (!(await confirmBox(`${n} ürün mutfağa / bara gönderilecek. Siparişleri onaylıyor musunuz?`, { title: 'Sipariş onayı', okText: 'Evet', cancelText: 'Hayır' }))) return;
      sendKitchenToast(id); // arka planda: yazıcıyı beklemeden masalara dön
    }
    go('#/tables');
  };

  const hasFav = d.items.some((i) => i.fav && i.active !== false);
  const favBtn = hasFav ? h('button', { class: 'cat' + (favTab && !query ? ' on' : ''), style: { background: 'linear-gradient(135deg,#C8A24A,#8f6f1f)' }, onclick: () => { favTab = true; query = ''; go(location.hash); } }, h('span', { class: 'cd' }, '★'), h('span', null, 'Favoriler')) : null;
  // Kategorileri gruplara ayır (ilk kullanımda ada göre otomatik önerilir; Ayarlar › Kategoriler'den değiştirilir)
  const guess = (n) => { const x = (n || '').toLocaleLowerCase('tr'); if (/tatl|pasta|cheesecake|waffle|dondurma|kek/.test(x)) return 'Tatlılar'; if (/yemek|burger|tost|makarna|pizza|kahvaltı|salata|çorba|menü|sandviç/.test(x)) return 'Yemekler'; if (/kahve|çay|içecek|ice|süt|çikolata|meşrubat|limonata|coffee|smoothie|salep|bitki/.test(x)) return 'İçecekler'; return 'Diğer'; };
  if (d.categories.some((c) => c.group === undefined)) mutate((x) => { x.categories.forEach((c) => { if (c.group === undefined) c.group = guess(c.name); }); }, { silent: true });
  const gname = (c) => (c.group || '').trim();
  const groups = []; cats.forEach((c) => { const g = gname(c); if (!groups.includes(g)) groups.push(g); });
  const curGroup = (cats.find((c) => c.id === curCat) || {}).group;
  const activeG = openG === undefined ? gname({ group: curGroup }) : openG;
  const catBtn = (c) => h('button', { class: 'cat' + (c.id === curCat && !query && !favTab ? ' on' : ''), style: { background: `linear-gradient(135deg,${c.c1},${c.c2})` }, onclick: () => { favTab = false; curCat = c.id; query = ''; openG = gname(c); go(location.hash); } },
    h('span', { class: 'cd' }, c.image ? h('img', { src: c.image }) : c.code), h('span', null, c.name));
  const grpBtn = (g) => { const mine = cats.filter((c) => gname(c) === g); const on = g === activeG && !query && !favTab; return h('button', { class: 'cat catg2' + (on ? ' on' : ''), style: { background: on ? 'linear-gradient(135deg,#1f8a52,#14623a)' : 'linear-gradient(135deg,#3a3f3d,#222)' }, onclick: () => { favTab = false; query = ''; openG = g; const cur = mine.find((c) => c.id === curCat); if (!cur && mine[0]) curCat = mine[0].id; go(location.hash); } }, h('span', null, g || 'Diğer'), h('small', null, mine.length)); };
  const catCol = h('div', { class: 'cats' }, favBtn, groups.length <= 1 ? cats.map(catBtn) : groups.map(grpBtn));
  const subCats = groups.length > 1 && !query && !favTab ? cats.filter((c) => gname(c) === activeG) : [];
  const subBar = subCats.length ? h('div', { class: 'subcats' }, subCats.map((c) => h('button', { class: 'subcat' + (c.id === curCat ? ' on' : ''), style: c.id === curCat ? { background: `linear-gradient(135deg,${c.c1},${c.c2})`, color: '#fff' } : undefined, onclick: () => { curCat = c.id; go(location.hash); } }, c.name))) : null;

  const q = norm(query);
  const items = d.items.filter((i) => i.active !== false && (q ? (norm(i.name).includes(q) || (i.barcode && i.barcode === query.trim())) : favTab ? i.fav : i.categoryId === curCat)).sort((a, b) => (a.order || 0) - (b.order || 0));
  const search = h('input', { class: 'inp', placeholder: 'Ürün ara…', value: query, style: { marginBottom: '12px', maxWidth: '360px' }, onkeydown: (e) => { if (e.key === 'Enter') { const it = d.items.find((i) => i.active !== false && i.barcode && i.barcode === e.target.value.trim()); if (it && it.available !== false) { addLine(id, it, { qty: 1 }); query = ''; go(location.hash); } } }, oninput: (e) => { query = e.target.value; const pos = e.target.selectionStart; go(location.hash); const n = document.querySelector('.prods .inp'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } } });
  const prods = h('div', { class: 'prods' }, search, subBar, h('div', { class: 'pgrid' + (S().listView ? ' plist' : '') + (S().coloredTiles === false ? ' plain' : '') }, items.map((it) => {
    const c = catById(it.categoryId) || { c1: '#888', c2: '#555', code: '' };
    return h('button', { class: 'prod' + (it.available === false ? ' off' : ''), 'data-item': it.name, style: { background: `linear-gradient(135deg,${c.c1},${c.c2})` }, onclick: () => { if (it.available === false) { toast('Bu ürün şu an kapalı.', 'err'); return; } if (S().confirmPopup === false && !(it.options || []).length && !it.portions) { addLine(id, it, { qty: 1 }); } else openItemModal(id, it); } },
      h('div', { class: 'pi', style: it.image ? { backgroundImage: `url(${it.image})`, fontSize: 0 } : {} }, it.image ? '' : codeOf(it.name)),
      h('span', { class: 'pp' }, tlShort(it.priceKurus)), h('span', { class: 'pn' }, it.name));
  })));

  if (selTid !== id) { sel = new Set(); selTid = id; }
  sel = new Set([...sel].filter((x) => t.lines.some((l) => l.lid === x)));
  const redraw = () => go(location.hash);
  const allSel = t.lines.length > 0 && t.lines.every((l) => sel.has(l.lid));
  const delSel = async () => {
    const del = t.lines.filter((l) => sel.has(l.lid)); if (!del.length) return;
    if (!(await confirmBox(`${del.length} satır silinsin mi? ${del.map((l) => l.qty + '× ' + l.name).join(', ')}`, { danger: true, okText: 'Seçilenleri sil' }))) return;
    const reason = await cancelReason(del.length + ' satır'); if (reason === null) return;
    recordCancel({ what: 'Satırlar silindi: ' + del.map((l) => l.qty + '× ' + l.name).join(', '), ticket: ticketById(id), amountKurus: del.reduce((a, l) => a + lineTotal(l), 0), reason });
    mutate((d) => { const tt = d.tickets.find((x) => x.id === id); tt.lines = tt.lines.filter((x) => !sel.has(x.lid)); }); sel = new Set(); };
  const paidSet = new Set(t.payments.flatMap((p) => p.lids || []));
  const selLines = () => t.lines.filter((l) => sel.has(l.lid));
  const selUnpaid = () => selLines().filter((l) => !paidSet.has(l.lid));
  const selSum = (ls) => ls.reduce((a, l) => a + lineTotal(l), 0);
  const removeLines = (lids) => { mutate((d) => { const tt = d.tickets.find((x) => x.id === id); tt.lines = tt.lines.filter((x) => !lids.has(x.lid)); }); sel = new Set(); };
  const afterMove = () => { const tt = ticketById(id); if (tt && !tt.lines.length) { if (tt.payments.length) closeTicket(id); else mutate((d) => { d.tickets = d.tickets.filter((x) => x.id !== id); }); go('#/tables'); } else if (tt && tt.payments.length && ticketRemaining(tt) <= 0) { closeTicket(id); toast('Hesap tamamen ödendiği için kapandı.'); go('#/tables'); } else redraw(); };
  const paySel = () => { const ls = selUnpaid(); if (!ls.length) { toast(selLines().length ? 'Seçili ürünlerin ödemesi zaten alınmış.' : 'Ürün seçin.', 'err'); return; } openPayment(id, { amountKurus: Math.min(selSum(ls), ticketRemaining(t)), lids: ls.map((l) => l.lid) }); };
  const toCariSel = async () => {
    const ls = selUnpaid(); if (!ls.length) { toast('Ödenmemiş ürün seçin.', 'err'); return; }
    const sum = selSum(ls);
    const pk = await pickCariAccount({ title: 'Seçilenleri cariye taşı', label: `${ls.map((l) => l.qty + '× ' + l.name).join(', ')} — ${tl(sum)}`, defaultKurus: sum });
    if (!pk) return; const nm = pk.name;
    mutate((d) => { let c = d.cari.find((k) => k.name.toLocaleLowerCase('tr') === nm.toLocaleLowerCase('tr')); if (!c) { c = { id: uid(), name: nm, entries: [] }; d.cari.push(c); }
      c.entries.push({ id: uid(), at: Date.now(), ticketNo: t.no, amountKurus: sum, note: ls.map((l) => l.qty + '× ' + l.name).join(', '), lines: ls.map((l) => ({ name: l.name, qty: l.qty, priceKurus: (l.priceKurus || 0) + (l.extraKurus || 0), note: l.note || '' })), tname: t.name || '' }); });
    logAct('Cariye taşındı', `${t.name} → ${nm}: ${ls.map((l) => l.qty + '× ' + l.name).join(', ')} (${tl(sum)})`);
    removeLines(new Set(ls.map((l) => l.lid))); toast(`${tl(sum)} cariye yazıldı (${nm}).`); afterMove();
  };
  const moveSel = () => {
    const ls = selUnpaid(); if (!ls.length) { toast('Ödenmemiş ürün seçin.', 'err'); return; }
    const d = getData(); const open = openTickets().filter((x) => x.id !== id);
    let m;
    const go2 = async (tb) => {
      let target = open.find((x) => x.tableId === tb.id);
      if (target && !(await confirmBox(`Emin misiniz? ${tb.name} masasında zaten açık hesap var (${tl(ticketTotal(target))}). Seçili ürünler o hesabın üzerine eklenecek.`, { title: 'Bu masa dolu', okText: 'Evet, ekle', cancelText: 'Vazgeç' }))) return; let tid = target ? target.id : newTicket({ tableId: tb.id, name: tb.name });
      const moved = ls.map((l) => JSON.parse(JSON.stringify(l)));
      mutate((x) => { const to = x.tickets.find((z) => z.id === tid); to.lines.push(...moved); });
      logAct('Ürün taşındı', `${t.name} → ${tb.name}: ${moved.map((l) => l.qty + '× ' + l.name).join(', ')}`);
      removeLines(new Set(ls.map((l) => l.lid))); m.close(); toast(`${moved.length} satır ${tb.name} masasına taşındı.`); afterMove();
    };
    const body = h('div', null, h('div', { class: 'hint', style: { marginBottom: '8px' } }, `${ls.map((l) => l.qty + '× ' + l.name).join(', ')} — dolu masa seçerseniz o hesaba eklenir.`),
      S().areas.map((a) => h('div', null, h('div', { class: 'sect' }, a),
        h('div', { class: 'chs', style: { marginBottom: '10px' } }, d.tables.filter((x) => x.area === a && x.active !== false && x.id !== t.tableId).sort((p, q) => p.order - q.order).map((tb) =>
          h('button', { class: 'ch', onclick: () => go2(tb) }, tb.name + (open.some((x) => x.tableId === tb.id) ? ' ●' : '')))))));
    m = openModal({ title: 'Seçilenleri başka masaya taşı', body, wide: true });
  };
  const rem = ticketRemaining(t);
  const side = h('div', { class: 'ticket-side' },
    h('div', { class: 'ts-head' }, h('button', { class: 'icon-btn', title: 'Geri', id: 'back', onclick: back }, icon('back')),
      h('div', { class: 'tt' }, t.name + (t.groupName ? ' · ' + t.groupName : ''), h('small', null, `#${t.no} · ${t.staff}${t.guests ? ' · ' + t.guests + ' kişi' : ''} · ${agoText(t.openedAt)}`), (t.moves && t.moves.length) ? h('small', { style: { display: 'block', color: 'var(--gold,#C8A24A)' } }, '↪ ' + t.moves.map((v) => `${v.from} → ${v.to}`).join('  ·  ')) : null),
      t.lines.length ? h('label', { class: 'selall', title: 'Tüm ürünleri seç', style: { display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto', cursor: 'pointer', fontWeight: 700, fontSize: '13px' } },
        h('input', { type: 'checkbox', id: 'selall', checked: allSel, style: { width: '20px', height: '20px' }, onchange: (e) => { sel = e.target.checked ? new Set(t.lines.map((l) => l.lid)) : new Set(); redraw(); } }), 'Tümü') : null),
    sel.size ? h('div', { class: 'selbar', style: { display: 'flex', flexWrap: 'wrap', gap: '6px', alignItems: 'center', padding: '6px 4px', background: 'var(--cream)', borderRadius: '8px', margin: '4px 0' } },
      h('b', { style: { flex: 1 } }, `${sel.size} seçili`),
      can2('odeme_al') ? h('button', { class: 'btn', id: 'paysel', style: { background: 'var(--green)', color: '#fff' }, onclick: paySel }, `Seçilenleri öde (${tl(selSum(selUnpaid()))})`) : null,
      can2('cariye_tasima') ? h('button', { class: 'btn', id: 'carisel', onclick: toCariSel }, 'Cariye taşı') : null,
      can2('urun_tasima') ? h('button', { class: 'btn', id: 'movesel', onclick: moveSel }, 'Başka masaya taşı') : null,
      can2('siparis_iptal') ? h('button', { class: 'btn danger', id: 'delsel', onclick: async () => { await delSel(); redraw(); } }, 'Seçilenleri sil') : null,
      h('button', { class: 'btn', onclick: () => { sel = new Set(); redraw(); } }, 'Seçimi kaldır')) : null,
    h('div', { class: 'lines' }, t.lines.length ? t.lines.filter((l) => !paidSet.has(l.lid)).map((l) => h('div', { class: 'line' + (l.qty > (l.sentQty || 0) ? ' new' : '') + (sel.has(l.lid) ? ' sel' : '') },
      h('input', { type: 'checkbox', class: 'lsel', checked: sel.has(l.lid), style: { width: '20px', height: '20px', marginTop: '4px' }, onchange: (e) => { if (e.target.checked) sel.add(l.lid); else sel.delete(l.lid); redraw(); } }),
      h('span', { class: 'q' }, l.qty), h('div', { class: 'nm' }, h('b', null, l.name, paidSet.has(l.lid) ? h('span', { style: { marginLeft: '6px', fontSize: '11px', background: 'var(--green)', color: '#fff', borderRadius: '6px', padding: '1px 6px' } }, '✓ Ödendi') : null), optSub(l) ? h('span', { class: 'sub' }, optSub(l)) : null),
      h('span', { class: 'pr' }, tlShort(lineTotal(l))),
      h('div', { class: 'qty', style: { display: 'flex', alignItems: 'center', gap: '2px' } },
        h('button', { class: 'icon-btn qminus', title: 'Azalt', style: { fontWeight: 800, fontSize: '18px', width: '30px' }, onclick: () => { if (l.qty <= 1 || l.qty <= (l.sentQty || 0)) { toast(l.qty <= 1 ? 'Ürünü silmek için kutusunu işaretleyip "Seçilenleri sil"i kullanın.' : 'Gönderilmiş ürün azaltılamaz; seçip sil (sebep sorulur).', 'err'); return; } mutate((x) => { x.tickets.find((k) => k.id === id).lines.find((k) => k.lid === l.lid).qty -= 1; }); } }, '−'),
        h('button', { class: 'icon-btn qplus', title: 'Artır', style: { fontWeight: 800, fontSize: '18px', width: '30px' }, onclick: () => { mutate((x) => { x.tickets.find((k) => k.id === id).lines.find((k) => k.lid === l.lid).qty += 1; }); } }, '+')),
      h('button', { class: 'icon-btn', title: 'Düzenle', onclick: () => { const it = itemById(l.itemId) || { id: l.itemId, name: l.name, priceKurus: l.priceKurus, options: [] }; openItemModal(id, it, l); } }, icon('edit')))) : h('div', { class: 'hint' }, 'Soldan ürün seçin.')),
    t.payments.length ? h('div', { class: 'pays' }, h('b', null, 'Ödemeler'), t.payments.map((p) => {
      const pl = (p.lids || []).map((lid) => t.lines.find((x) => x.lid === lid)).filter(Boolean);
      return h('div', { style: { borderBottom: '1px solid var(--line, #eee)', padding: '4px 0' } },
        h('div', { class: 'pr', style: { alignItems: 'center' } }, h('span', null, p.methodName + (p.reason ? ' — ' + p.reason : '')), h('span', { style: { display: 'flex', alignItems: 'center', gap: '6px' } }, tl(p.amountKurus),
          can2('odeme_al') ? h('button', { class: 'icon-btn', title: 'Ödemeyi iptal et', style: { color: 'var(--red, #b3382c)', fontWeight: 800 }, onclick: async () => {
            if (!(await confirmBox(`${p.methodName} ${tl(p.amountKurus)} ödemesi iptal edilsin mi?` + (pl.length ? ' (' + pl.map((l) => l.qty + '× ' + l.name).join(', ') + ' tekrar ödenmemiş olur)' : ''), { title: 'Ödemeyi iptal et', okText: 'Evet, iptal et', danger: true }))) return;
            mutate((d) => { const q = d.tickets.find((x) => x.id === id); q.payments = q.payments.filter((x) => x.id !== p.id); });
            logAct('Ödeme iptal edildi', `${t.name} · ${p.methodName} ${tl(p.amountKurus)}` + (pl.length ? ' · ' + pl.map((l) => l.qty + '× ' + l.name).join(', ') : '')); toast('Ödeme iptal edildi.');
          } }, '✕') : null)),
        pl.map((l) => h('div', { class: 'pr', style: { fontSize: '13px', color: 'var(--mut)', paddingLeft: '8px' } }, h('span', null, l.qty + '× ' + l.name), h('span', null, tl(lineTotal(l))))));
    })) : null,
    h('div', { class: 'ts-foot' },
      t.kind === 'hizli' ? h('div', { class: 'qname', style: { marginBottom: '8px' } },
        h('input', { class: 'inp', id: 'qname', placeholder: 'Hesap adı (örn. PERSONEL, Ahmet)', value: t.name, maxlength: 40, style: { width: '100%', marginBottom: '6px' },
          onchange: (e) => { setQuickName(t, e.target.value.trim() || 'Hızlı Satış'); } }),
        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } }, ['PERSONEL', 'İKRAM', 'Hızlı Satış'].map((n) => h('button', { class: 'btn', style: { padding: '4px 10px', fontSize: '12px' }, onclick: () => { mutate((d) => { d.tickets.find((x) => x.id === t.id).name = n; }); go(location.hash); } }, n)).concat([h('button', { class: 'btn', style: { padding: '4px 10px', fontSize: '12px', fontWeight: '700' }, onclick: () => moveTable(t) }, 'Masa seç')]))) : null,
      t.discountKurus ? h('div', { class: 'sumrow', style: { alignItems: 'center', gap: '8px' } }, h('span', { style: { flex: 1 } }, t.discountName || 'İndirim'), h('span', null, '-' + tl(t.discountKurus)),
        can2('fiyat_degistir') ? h('button', { class: 'icon-btn', title: 'İndirimi iptal et', style: { color: 'var(--red, #b3382c)' }, onclick: async () => { if (await confirmBox('İndirim iptal edilsin mi?', { okText: 'İptal et' })) { const old = t.discountKurus; mutate((d) => { const q = d.tickets.find((x) => x.id === t.id); q.discountKurus = 0; q.discountName = ''; }); logAct('İndirim iptal edildi', `${t.name} · ${tl(old)}`); toast('İndirim kaldırıldı.'); } } }, icon('trash')) : null) : null,
      ((S().autoClose === false || t.reopenedAt) && t.lines.length && rem <= 0 && can2('hesap_kapat')) ? h('button', { class: 'btn-take', id: 'closebtn', style: { background: 'var(--green)', marginBottom: '8px', width: '100%' }, onclick: () => { closeTicket(id); go('#/tables'); } }, 'Hesabı Kapat') : null,
      h('div', { style: { display: 'flex', gap: '8px' } },
        (() => { const un = t.lines.filter((l) => l.qty > (l.sentQty || 0)); if (!un.length) return null;
          const dq = (l) => l.qty - (l.sentQty || 0);
          const n = un.reduce((a, l) => a + dq(l), 0);
          const sum = un.reduce((a, l) => a + dq(l) * ((l.priceKurus || 0) + (l.extraKurus || 0)), 0);
          return h('button', { class: 'btn-take', id: 'confirmord', style: { flex: 1, background: 'var(--blue, #2563eb)' }, onclick: async () => {
            const list = un.map((l) => `${dq(l)} × ${l.name}`).join(', ');
            if (!(await confirmBox(`Yeni eklenenler mutfağa / bara gönderilecek: ${list}. Siparişleri onaylıyor musunuz?`, { title: 'Sipariş onayı', okText: 'Evet', cancelText: 'Hayır' }))) return;
            go('#/tables'); sendKitchenToast(id).then((r) => { if (r && r.ok && !r.busy) toast(r.noPrinter ? 'Tanımlı yazıcı yok; sipariş kaydedildi.' : 'Sipariş onaylandı ve gönderildi.'); }); } }, `✓ Siparişleri Onayla: ${tl(sum)}`); })() ||
        (can2('odeme_al') ? h('button', { class: 'btn-take', id: 'take', style: { flex: 1 }, disabled: !t.lines.length || rem <= 0, onclick: () => openPayment(id) }, icon('card'), `Ödeme Al: ${tl(rem || ticketTotal(t))}`) : h('div', { class: 'btn-take', style: { flex: 1, background: '#8a948e', cursor: 'default' } }, `Toplam: ${tl(ticketTotal(t))}`)),
        can2('siparis_iptal') ? h('button', { class: 'btn-trash', title: 'Tüm satırları temizle', onclick: async () => { if (t.lines.length && await confirmBox('Tüm ürünler silinsin mi?', { danger: true, okText: 'Sil' })) { const reason = await cancelReason('Tüm ürünler'); if (reason === null) return; recordCancel({ what: 'Tüm satırlar silindi', ticket: t, amountKurus: ticketSub(t), reason }); mutate((x) => { x.tickets.find((k) => k.id === id).lines = []; }); } } }, icon('trash')) : null),
      h('div', { class: 'row4' }, ...[
        h('button', { onclick: () => otherMenu(t) }, icon('more'), 'Diğer'),
        (can2('bos_masa_tasima') || can2('masa_birlestir') || can2('urun_tasima')) ? h('button', { onclick: () => moveFlow(t) }, icon('move'), 'Taşı') : null,
        can2('cariye_tasima') ? h('button', { onclick: () => toCari(t) }, icon('user2'), 'Cariye') : null,
        h('button', { onclick: () => askPrint(ticketById(id)) }, icon('print'), 'Yazdır')].filter(Boolean))));
  const cnt = t.lines.reduce((a, l) => a + l.qty, 0);
  const mbar = h('div', { class: 'mbar' }, mTab === 'prod'
    ? h('button', { class: 'btn-take', id: 'm-order', onclick: () => { mTab = 'order'; go(location.hash); } }, icon('card'), `Sipariş (${cnt}) · ${tl(ticketTotal(t))}`)
    : h('button', { class: 'btn-take', id: 'm-prod', style: { background: 'var(--or)' }, onclick: () => { mTab = 'prod'; go(location.hash); } }, icon('plus'), 'Ürün ekle'));
  return h('div', { class: 'tview', 'data-m': mTab }, catCol, prods, side, mbar);
}

function stockModal(kind) {
  const d = getData(); let m; const bd = h('div'); let q = '';
  const dr = () => { const its = d.items.filter((i) => i.active !== false && norm(i.name).includes(norm(q))).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
    list.replaceChildren(...its.map((i) => { const cur = getData().items.find((x) => x.id === i.id); const off = cur.available === false; return h('label', { class: 'card', style: { display: 'flex', alignItems: 'center', gap: '10px', padding: '8px 12px', marginBottom: '6px' } }, h('span', { style: { flex: 1 } }, i.name), h('small', null, off ? 'Satışa kapalı' : 'Satışta'), h('input', { type: 'checkbox', checked: !off, style: { width: '22px', height: '22px' }, onchange: (e) => { mutate((x) => { x.items.find((k) => k.id === i.id).available = e.target.checked; }); logAct(kind === 'stok' ? 'Stok durumu' : 'Satış durumu', `${i.name}: ${e.target.checked ? 'satışta' : 'kapalı'}`); dr(); } })); })); };
  const list = h('div');
  bd.append(h('input', { class: 'inp', placeholder: 'Ürün ara…', style: { marginBottom: '8px' }, oninput: (e) => { q = e.target.value; dr(); } }), list); dr();
  m = openModal({ title: kind === 'stok' ? 'Stoğu biten ürünler' : 'Satışa kapalı ürünler', body: bd, wide: true });
  void m;
}
