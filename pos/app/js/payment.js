// Ödeme al penceresi
import { h, uid, tl, parseTL } from './util.js';
import { S, getData, mutate, ticketById, ticketTotal, ticketPaid, ticketRemaining, sortedMethods } from './store.js';
import { openModal, toast, promptBox } from './ui.js';
import { printReceipt, sendKitchen } from './print.js';
import { go } from './main.js';

export function closeTicket(id, { change = 0 } = {}) {
  if (S().autoKitchen) sendKitchen(id).then((r) => { if (r && r.errors && r.errors.length) toast('Mutfak fişi gönderilemedi: ' + r.errors.join('; '), 'err'); });
  mutate((d) => { const t = d.tickets.find((x) => x.id === id); if (t) { t.status = 'closed'; t.closedAt = Date.now(); } });
  const t = ticketById(id);
  if (S().autoReceipt && t && getData().printers.some((x) => x.active !== false)) printReceipt(t, { change }).then((r) => { if (!r.ok) toast('Fiş yazdırılamadı: ' + r.error, 'err'); });
}

async function pickCari(amount, ticket) {
  const d = getData();
  const names = d.cari.map((c) => c.name);
  const name = await promptBox({ title: 'Cariye yaz', label: 'Cari hesap adı' + (names.length ? ' (kayıtlı: ' + names.join(', ') + ')' : ''), placeholder: 'Örn. Ahmet Bey' });
  if (!name || !name.trim()) return null;
  const nm = name.trim();
  mutate((x) => {
    let c = x.cari.find((k) => k.name.toLocaleLowerCase('tr') === nm.toLocaleLowerCase('tr'));
    if (!c) { c = { id: uid(), name: nm, entries: [] }; x.cari.push(c); }
    c.entries.push({ id: uid(), at: Date.now(), ticketNo: ticket.no, amountKurus: amount });
  }, { silent: true });
  return nm;
}

export function openPayment(ticketId) {
  let t = ticketById(ticketId);
  if (!t) return;
  if (!t.lines.length) { toast('Hesapta ürün yok.', 'err'); return; }
  const methods = sortedMethods();
  let sel = methods[0] || null;
  let m;
  const body = h('div');
  const amt = h('input', { class: 'inp', inputmode: 'decimal', style: { textAlign: 'center', fontSize: '24px', fontWeight: '800' } });

  async function addPay(amountKurus, change) {
    if (!sel) return;
    let cariName = '';
    if (sel.kind === 'cari') { cariName = await pickCari(amountKurus, t); if (!cariName) return; }
    mutate((d) => { const x = d.tickets.find((k) => k.id === t.id); x.payments.push({ id: uid(), methodId: sel.id, methodName: sel.name + (cariName ? ' – ' + cariName : ''), kind: sel.kind, amountKurus, at: Date.now() }); });
    t = ticketById(ticketId);
    if (ticketRemaining(t) <= 0) { m.close(); closeTicket(ticketId, { change }); toast(change > 0 ? `Ödeme tamamlandı. Para üstü: ${tl(change)}` : 'Ödeme tamamlandı.'); go('#/tables'); }
    else { draw(); }
  }

  function submit() {
    const rem = ticketRemaining(t);
    let v = parseTL(amt.value);
    if (!(v > 0)) { toast('Geçerli bir tutar girin.', 'err'); return; }
    let change = 0;
    if (v > rem) { if (sel && sel.kind === 'nakit') { change = v - rem; v = rem; } else v = rem; }
    addPay(v, change);
  }

  function draw() {
    const rem = ticketRemaining(t);
    amt.value = (rem / 100).toFixed(2).replace('.', ',');
    body.replaceChildren(
      h('div', { class: 'kv' }, h('span', null, 'Toplam'), h('b', null, tl(ticketTotal(t)))),
      ...t.payments.map((p) => h('div', { class: 'kv', style: { color: 'var(--green)' } }, h('span', null, p.methodName), h('span', null, tl(p.amountKurus), ' ', h('button', { class: 'btn sm', title: 'Bu ödemeyi geri al', onclick: () => { mutate((d) => { const x = d.tickets.find((k) => k.id === t.id); x.payments = x.payments.filter((q) => q.id !== p.id); }); t = ticketById(ticketId); draw(); } }, '↩')))),
      h('div', { class: 'kv big' }, h('span', null, 'Kalan'), h('span', { 'data-rem': rem }, tl(rem))),
      h('div', { class: 'paygrid' }, methods.map((x) => h('button', { class: 'pm' + (sel && sel.id === x.id ? ' on' : ''), onclick: () => { sel = x; draw(); } }, x.name))),
      h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Alınan tutar'), amt),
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
