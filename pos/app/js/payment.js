// Ödeme al penceresi
import { pickCariAccount } from './caripick.js';
import { postPayment, reversePayment } from './ledger.js';
import { h, tl, parseTL } from './util.js';
import { S, getData, mutate, logAct, ticketById, ticketTotal, ticketPaid, ticketRemaining, sortedMethods, payNoRev } from './store.js';
import { openModal, toast, promptBox } from './ui.js';
import { printReceipt, sendKitchen } from './print.js';
import { go } from './main.js';
import { playSound } from './sound.js';
import { emit, ticketPayload } from './lan.js';
import { askReason, recordCancel, cancelReason } from './reasons.js';
import { staffName, can, currentStaff } from './auth.js';
import { notify } from './notif.js';

export function closeTicket(id, { change = 0 } = {}) {
  if (ticketById(id)?.status !== 'open') return;
  if (S().autoKitchen) sendKitchen(id).then((r) => { if (r && r.errors && r.errors.length) toast('Mutfak fişi gönderilemedi: ' + r.errors.join('; '), 'err'); });
  { const t0 = ticketById(id); if (t0 && t0.reopenSnap != null) { const nowTot = ticketTotal(t0); const was = t0.reopenSnap; mutate((d) => { delete d.tickets.find((x) => x.id === id).reopenSnap; }, { silent: true }); if (nowTot !== was) { const f = (k) => (k / 100).toFixed(2).replace('.', ',') + ' ₺'; const lid = logAct('Geri açılan hesapta fiyat değişti', `${t0.name}: ${f(was)} → ${f(nowTot)}`); notify({ kind: 'fiyat', title: 'Geri açılan hesapta fiyat değişti', text: `${staffName()} · ${t0.name}: ${f(was)} → ${f(nowTot)}`, logId: lid }); } } }
  mutate((d) => { const t = d.tickets.find((x) => x.id === id); if (t) { const rb = t.reopenBackup; t.status = 'closed'; t.closedAt = (rb && rb.closedAt) || Date.now(); t.closedBy = (staffName() || ''); delete t.reopenBackup; delete t.reopenSig; delete t.reopenTouched; // geri açılan hesap ilk kapanış gününe yazılır, stok tekrar düşülmez
    if (!t.reopenedAt) for (const l of t.lines) { const it = d.items.find((i) => i.id === l.itemId); if (it && it.stock != null) { it.stock = Math.max(0, it.stock - l.qty); if (it.stock === 0) it.available = false; } } } });
  logAct('Hesap kapatıldı', (ticketById(id) || {}).name || '');
  try { playSound('odeme'); } catch (e) {}
  { const tt = ticketById(id); if (tt) emit('hesap_kapandi', ticketPayload(tt)); }
  const t = ticketById(id);
  if (S().autoReceipt && t && getData().printers.some((x) => x.active !== false)) printReceipt(t, { change }).then((r) => { if (!r.ok) toast('Fiş yazdırılamadı: ' + r.error, 'err'); });
}

export function openPayment(ticketId, opts = {}) {
  let t = ticketById(ticketId);
  if (!t) return;
  if (!t.lines.length) { toast('Hesapta ürün yok.', 'err'); return; }
  const meSt = currentStaff(); const meKey = meSt ? (meSt.uid || meSt.id) : '';
  const methods = sortedMethods().filter((m) => !(Array.isArray(m.staffIds) && m.staffIds.length) || m.staffIds.includes(meKey)); // "Hangi çalışan yapabilir" kuralı
  let sel = methods[0] || null;
  let pre = opts.amountKurus > 0 ? opts.amountKurus : 0; let payLids = Array.isArray(opts.lids) && opts.lids.length ? opts.lids.slice() : null; // seçili ürünlerin ödemesi
  let m; let splitLeft = 0; // Böl: kaç kişi daha ödeyecek
  const body = h('div');
  const amt = h('input', { class: 'inp', inputmode: 'decimal', style: { textAlign: 'center', fontSize: '24px', fontWeight: '800' } });

  let pending = false;
  async function addPay(amountKurus, change) {
    const method = sel;
    if (!method) return;
    let cariName = '';
    if (method.kind === 'cari') {
      const pk = await pickCariAccount({ title: 'Cariye yaz', label: 'Tutar: ' + tl(amountKurus) + ' — hangi cari hesaba yazılsın?', defaultKurus: amountKurus });
      if (!pk) return;
      cariName = pk.name;
    }
    let reason = '';
    const rm = method.reasonMode || (method.kind === 'ikram' ? 'istege' : 'yok');
    if (rm !== 'yok') {
      const r = await askReason(rm, { title: method.name + ' açıklaması', label: method.name + ' için açıklama' });
      if (r === null) return;
      reason = r;
    }
    const error = postPayment(ticketId, {
      methodId: method.id, methodName: method.name, kind: method.kind, amountKurus, reason, noRevenue: payNoRev(method),
      ...(payLids && pre && amountKurus >= pre ? { lids: payLids } : {}),
    }, cariName);
    if (error) { toast(error, 'err'); m.close(); return; }
    const wasSel = !!(payLids && pre && amountKurus >= pre); pre = 0; payLids = null;
    if (splitLeft > 0) splitLeft--;
    if (reason) logAct(method.name + ' açıklaması', `${t.name} ${tl(amountKurus)}: ${reason}`);
    t = ticketById(ticketId);
    if (ticketRemaining(t) <= 0 && S().autoClose === false) { m.close(); toast('Ödeme alındı. Hesabı kapatmak için siparişte "Hesabı Kapat"a basın.'); go(location.hash); }
    else if (ticketRemaining(t) <= 0) { m.close(); closeTicket(ticketId, { change }); toast(change > 0 ? `Ödeme tamamlandı. Para üstü: ${tl(change)}` : 'Ödeme tamamlandı.'); go('#/tables'); }
    else if (wasSel) { m.close(); toast(`Seçili ürünlerin ödemesi alındı. Kalan: ${tl(ticketRemaining(t))}`); go(location.hash); }
    else { draw(); }
  }

  async function submit() {
    if (pending) return;
    const rem = ticketRemaining(t);
    let v = parseTL(amt.value);
    if (!(v > 0)) { toast('Geçerli bir tutar girin.', 'err'); return; }
    let change = 0;
    if (v > rem) { if (sel && sel.kind === 'nakit') { change = v - rem; v = rem; } else v = rem; }
    pending = true;
    try { await addPay(v, change); } finally { pending = false; }
  }

  function draw() {
    const rem = ticketRemaining(t);
    const share = splitLeft > 1 ? Math.ceil(rem / splitLeft) : rem; // son kişi kalanı öder
    amt.value = ((splitLeft > 0 ? Math.min(share, rem) : pre ? Math.min(pre, rem) : rem) / 100).toFixed(2).replace('.', ',');
    body.replaceChildren(
      h('div', { class: 'kv' }, h('span', null, 'Toplam'), h('b', null, tl(ticketTotal(t)))),
      ...t.payments.map((p) => h('div', { class: 'kv', style: { color: 'var(--green)' } }, h('span', null, p.methodName + (p.reason ? ' — ' + p.reason : '')), h('span', null, tl(p.amountKurus), ' ', h('button', { class: 'btn sm', title: 'Bu ödemeyi geri al', onclick: () => {
        const error = reversePayment(ticketId, p.id);
        if (error) { toast(error, 'err'); return; }
        logAct('Ödeme geri alındı (iptal sayılmaz)', `${t.name} · ${p.methodName} ${tl(p.amountKurus)}`);
        t = ticketById(ticketId); draw();
      } }, '↩')))),
      h('div', { class: 'kv big' }, h('span', null, 'Kalan'), h('span', { 'data-rem': rem }, tl(rem))),
      h('div', { class: 'paygrid' }, methods.map((x) => h('button', { class: 'pm' + (sel && sel.id === x.id ? ' on' : ''), onclick: () => { sel = x; draw(); } }, x.name))),
      h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Alınan tutar'), amt),
      rem > 0 ? h('div', { class: 'quick' }, h('b', { style: { alignSelf: 'center', marginRight: '6px' } }, 'Böl:'),
        [1, 2, 3, 4, 5].map((n) => h('button', { style: splitLeft && splitLeft === n ? { background: 'var(--green, #2e7d32)', color: '#fff' } : {}, onclick: () => { splitLeft = n === 1 ? 0 : n; draw(); } }, n === 1 ? '1 (tamamı)' : n + ' kişi')),
        h('button', { onclick: async () => { const v = await promptBox({ title: 'Kaç kişiye bölünsün?', label: 'Kişi sayısı', inputmode: 'numeric', placeholder: '6' }); const n = parseInt(v, 10); if (n >= 1 && n <= 50) { splitLeft = n === 1 ? 0 : n; draw(); } } }, 'Diğer')) : null,
      splitLeft > 1 ? h('div', { class: 'hint', style: { margin: '2px 0 6px' } }, `Kişi başı ${tl(Math.ceil(rem / splitLeft))} · kalan ${splitLeft} kişi ödeyecek (son kişi kalanı öder).`) : null,
      h('div', { class: 'quick' },
        h('button', { onclick: () => { amt.value = (rem / 100).toFixed(2).replace('.', ','); } }, 'Tamamı'),
        h('button', { onclick: () => { amt.value = (Math.floor(rem / 2) / 100).toFixed(2).replace('.', ','); } }, 'Yarısı'),
        [5, 10, 20, 50, 100, 200].map((n) => h('button', { onclick: () => { amt.value = String(n); } }, n + ' ₺'))),
      sel && sel.kind === 'nakit' ? h('small', { style: { color: 'var(--mut)' } }, 'Tutar kalandan büyükse fazlası para üstü olarak gösterilir.') : null);
  }
  amt.addEventListener('keydown', (e) => { if (e.key === 'Enter') submit(); });
  draw();
  m = openModal({ title: `Ödeme Al — ${t.name} #${t.no}`, body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Kapat'), h('button', { class: 'btn primary', id: 'pay-ok', onclick: submit }, 'Ödemeyi Ekle')] });
  setTimeout(() => { amt.focus(); amt.select(); }, 40);
}
