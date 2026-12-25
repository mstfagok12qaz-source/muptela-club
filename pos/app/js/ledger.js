// Ödeme kimliği bulutta da korunur. Cari hareketlerini ad veya değişebilen fiş numarasıyla eşleştirmeyin.
import { getData, mutate, ticketById, ticketRemaining, lineTotal } from './store.js';
import { uid } from './util.js';

export const isCollection = (entry) => entry.amountKurus < 0 && !entry.reversalOf;

// Modallar kapanana kadar veri değişebilir. Ödeme ve borcu son durum üzerinden tek seferde kaydet.
export function postPayment(ticketId, payment, accountName = '') {
  const t = ticketById(ticketId);
  const amount = payment.amountKurus;
  if (!t || t.status !== 'open' || !Number.isSafeInteger(amount) || amount <= 0 || amount > ticketRemaining(t)) {
    return 'Adisyon veya kalan tutar değişti. Ödemeyi tekrar kontrol edin.';
  }
  const lids = payment.lids || [];
  // Sunucu tek adisyonda 30 ödeme ve ödeme başına 40 satır saklıyor.
  if (t.payments.length >= 30) return 'Adisyon 30 ödeme sınırına ulaştı. Ödeme kaydedilmedi.';
  if (lids.length > 40) return 'Tek ödemede en fazla 40 satır seçilebilir.';
  const lines = lids.length ? t.lines.filter((l) => lids.includes(l.lid)) : t.lines;
  if (lids.length && (lines.length !== lids.length ||
      amount < Math.min(ticketRemaining(t), lines.reduce((a, l) => a + lineTotal(l), 0)) ||
      t.payments.some((p) => p.lids?.some((id) => lids.includes(id))))) {
    return 'Seçilen ürünler değişti veya ödendi. Adisyonu tekrar açın.';
  }

  const p = { ...payment, id: uid(), at: Date.now() };
  let account, entry;
  if (p.kind === 'cari') {
    const name = accountName.trim();
    if (!name) return 'Cari hesap seçin.';
    account = getData().cari.find((c) => c.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
    if (!account) account = { id: uid(), name, entries: [] };
    p.methodName += ' – ' + account.name;
    entry = {
      id: uid(), paymentId: p.id, ticketId, ticketNo: t.no, tname: t.name || '', at: p.at, amountKurus: amount,
      ...(amount < ticketRemaining(t) ? { note: 'Kısmi borç (hesap toplamının bir bölümü)' } : {}),
      lines: lines.map((l) => ({ name: l.name, qty: l.qty, priceKurus: (l.priceKurus || 0) + (l.extraKurus || 0), note: l.note || '' })),
    };
  }
  mutate((d) => {
    if (entry) {
      if (!d.cari.includes(account)) d.cari.push(account);
      account.entries.push(entry);
    }
    t.payments.push(p);
  });
  return null;
}

// Geri alma bir tahsilat değildir. Asıl borç ve ters kayıt cari geçmişinde birlikte kalır.
export function reversePayment(ticketId, paymentId) {
  const t = ticketById(ticketId);
  const p = t?.payments.find((x) => x.id === paymentId);
  if (t?.status !== 'open' || !p || !paymentId) return 'Ödeme artık bu açık adisyonda bulunmuyor.';
  let account, entry;
  if (p.kind === 'cari') {
    const matches = [];
    for (const c of getData().cari) {
      for (const e of c.entries) {
        if (e.paymentId === p.id && (e.mergedInto || e.ticketId) === t.id && !e.reversalOf) matches.push([c, e]);
      }
    }
    if (matches.length !== 1) {
      return 'Cari hareket bu cihazda eşleştirilemedi. Ödeme değişmedi. Kaydı açtığınız kasayı kontrol edin.';
    }
    [account, entry] = matches[0];
    if (!entry.id || entry.amountKurus !== p.amountKurus || account.entries.some((e) => e.reversalOf === entry.id)) {
      return 'Cari hareket değişmiş veya geri alınmış. Ödeme değişmedi.';
    }
  }
  mutate(() => {
    if (entry) account.entries.push({
      id: uid(), at: Date.now(), ticketId, ticketNo: t.no, paymentId, reversalOf: entry.id,
      amountKurus: -entry.amountKurus, tname: t.name || '', note: 'Cari borç geri alındı',
    });
    t.payments = t.payments.filter((x) => x.id !== p.id);
  });
  return null;
}

// Masa ve hızlı satış birleştirmelerinde ödeme, indirim ve cari bağlantısı birlikte taşınır.
export function mergeTickets(sourceId, targetId, by) {
  const source = ticketById(sourceId), target = ticketById(targetId);
  if (source === target || source?.status !== 'open' || target?.status !== 'open') {
    return 'Adisyonlar değişti. İki açık hesabı tekrar seçin.';
  }
  const payments = [...target.payments, ...source.payments];
  const lines = [...target.lines, ...source.lines];
  if (payments.length > 30 || lines.length > 200) {
    return 'Birleşen adisyon 30 ödeme veya 200 ürün satırı sınırını aşıyor.';
  }
  if (new Set(payments.map((p) => p.id)).size !== payments.length ||
      new Set(lines.map((l) => l.lid)).size !== lines.length) {
    return 'Aynı işlem iki hesapta da görünüyor. Hesapları kontrol edin.';
  }
  const linked = new Set(source.payments.filter((p) => p.kind === 'cari').map((p) => p.id));
  mutate((d) => {
    target.lines = lines;
    target.payments = payments;
    target.discountKurus = (target.discountKurus || 0) + (source.discountKurus || 0);
    (target.moves ||= []).push({ from: source.name, to: target.name, at: Date.now(), by, merge: true });
    if (linked.size) for (const c of d.cari) {
      for (const e of c.entries) {
        if ((e.mergedInto || e.ticketId) === sourceId && linked.has(e.paymentId)) e.mergedInto = targetId;
      }
    }
    d.tickets = d.tickets.filter((t) => t.id !== sourceId);
  });
  return null;
}
