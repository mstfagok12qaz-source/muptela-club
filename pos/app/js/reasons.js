// Açıklama (sebep) isteme: iptaller, sipariş notu ve ödeme yöntemine bağlı açıklamalar.
import { notify } from './notif.js';
import { uid } from './util.js';
import { S, mutate, logAct } from './store.js';
import { promptBox, toast } from './ui.js';
import { staffName } from './auth.js';

export const MODES = [['kapali', 'Sorma'], ['istege', 'Sor (boş geçilebilir)'], ['zorunlu', 'Zorunlu']];

// Açıklama ister. mode: 'kapali' | 'istege' | 'zorunlu'. Dönüş: metin ('' olabilir) veya vazgeçildiyse null.
export async function askReason(mode, { title, label }) {
  if (!mode || mode === 'kapali') return '';
  for (;;) {
    const v = await promptBox({ title, label: `${label} (${mode === 'zorunlu' ? 'zorunlu' : 'isteğe bağlı'})`, multiline: true, okText: 'Tamam' });
    if (v === null) return null;
    if (mode === 'zorunlu' && !v.trim()) { toast('Açıklama yazmalısınız.', 'err'); continue; }
    return v.trim();
  }
}
export const cancelReason = (what) => askReason(S().cancelReasonMode || 'kapali', { title: 'İptal açıklaması', label: `${what} neden iptal ediliyor?` });

// İptal kaydı (Loglar'da görünür; ayrıca d.cancels listesinde tutulur)
// Silinen/iptal edilen hesabın o andaki özeti (kayıt silinse bile kim ne kadarlık hesap sildi görülebilsin)
const snapOf = (t) => { const sub = (t.lines || []).reduce((a, l) => a + l.qty * (l.priceKurus + (l.extraKurus || 0)), 0); return { lines: (t.lines || []).map((l) => ({ name: l.name, qty: l.qty, total: l.qty * (l.priceKurus + (l.extraKurus || 0)) })), total: Math.max(0, sub - (t.discountKurus || 0)), paid: (t.payments || []).reduce((a, p) => a + p.amountKurus, 0), opener: t.staff || '', openedAt: t.openedAt || 0 }; };
export function recordCancel({ what, ticket, amountKurus = 0, reason = '' }) {
  mutate((d) => { (d.cancels ||= []).push({ id: uid(), at: Date.now(), staff: staffName(), what, ticketNo: ticket ? ticket.no : 0, ticketName: ticket ? ticket.name : '', amountKurus, reason, snap: ticket ? snapOf(ticket) : null }); if (d.cancels.length > 20000) d.cancels.splice(0, d.cancels.length - 20000); }, { silent: true });
  const logId = logAct('İptal: ' + what, [ticket && ticket.name, amountKurus ? (amountKurus / 100).toFixed(2).replace('.', ',') + ' ₺' : '', reason && 'Sebep: ' + reason].filter(Boolean).join(' · '));
  import('./bildirim.js').then((m) => m.emit('siparis_iptal', `İptal: ${what}`, [ticket && ticket.name, amountKurus ? (amountKurus / 100).toFixed(2).replace('.', ',') + ' ₺' : '', reason && 'Sebep: ' + reason].filter(Boolean).join(' · '))).catch(() => {});
  notify({ kind: 'iptal', title: `İptal: ${what}`, text: [staffName(), ticket && ticket.name, amountKurus ? (amountKurus / 100).toFixed(2).replace('.', ',') + ' ₺' : '', reason && 'Sebep: ' + reason].filter(Boolean).join(' · '), logId });
}

// Silinen kapanan hesaplar iptal değildir: ayrı listede (d.deletes) tutulur, yalnızca Üst Düzey Yönetici görür.
export function recordDelete({ ticket, amountKurus = 0, reason = '' }) {
  mutate((d) => { (d.deletes ||= []).push({ id: uid(), at: Date.now(), staff: staffName(), ticketNo: ticket ? ticket.no : 0, ticketName: ticket ? ticket.name : '', amountKurus, reason, snap: ticket ? snapOf(ticket) : null }); if (d.deletes.length > 20000) d.deletes.splice(0, d.deletes.length - 20000); }, { silent: true });
  const money = amountKurus ? (amountKurus / 100).toFixed(2).replace('.', ',') + ' ₺' : '';
  const logId = logAct('Silindi: Kapanan hesap', [ticket && ticket.name, money, reason && 'Sebep: ' + reason].filter(Boolean).join(' · '));
  notify({ kind: 'silme', title: 'Silindi: Kapanan hesap', text: [staffName(), ticket && ticket.name, money, reason && 'Sebep: ' + reason].filter(Boolean).join(' · '), logId });
}
// Eski sürümde iptal listesine yazılmış "geri açıldı / silindi" kayıtlarını ayıkla
export const realCancels = (d) => (d.cancels || []).filter((c) => !/^Kapanan hesap (geri açıldı|silindi)/.test(c.what || ''));
export const allDeletes = (d) => [...(d.deletes || []), ...(d.cancels || []).filter((c) => /^Kapanan hesap silindi/.test(c.what || ''))];
