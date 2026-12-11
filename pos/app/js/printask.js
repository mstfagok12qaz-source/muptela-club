// "Yazdır" düğmesi: hangi yazıcıdan hangi fişin çıkacağını sorar (tek yazıcı varsa doğrudan basar).
import { h } from './util.js';
import { getData, S } from './store.js';
import { openModal, toast } from './ui.js';
import { printReceipt, printKitchenNew } from './print.js';

export async function askPrint(t) {
  const ps = getData().printers.filter((p) => p.active !== false);
  const done = (r, ok) => toast(r && r.ok ? ok : (r && (r.error || (r.errors || []).join('; '))) || 'Yazdırılamadı.', r && r.ok ? 'ok' : 'err');
  if (!ps.length) return toast('Tanımlı yazıcı yok. Ayarlar › Yazıcılar bölümünden ekleyin.', 'err');
  if (ps.length === 1) return done(await printReceipt(t, { printerId: ps[0].id }), 'Adisyon gönderildi');
  let m;
  const run = async (fn, okText) => { m.close(); done(await fn(), okText); };
  const rid = S().receiptPrinterId;
  const body = h('div', null,
    h('p', { class: 'lead', style: { marginTop: 0 } }, 'Adisyon (müşteri fişi) hangi yazıcıdan çıksın?'),
    ...ps.map((p) => h('button', { class: 'btn' + (p.id === rid ? ' primary' : ''), style: { display: 'block', width: '100%', margin: '0 0 8px', padding: '12px', textAlign: 'left' }, onclick: () => run(() => printReceipt(t, { printerId: p.id }), `Adisyon gönderildi: ${p.name}`) }, '🖨 ' + p.name + (p.id === rid ? '  (varsayılan fiş yazıcısı)' : ''))),
    h('hr'),
    h('p', { class: 'lead' }, 'Mutfak / bar fişi (kategoriye bağlı yazıcılara, içecekler bar, tatlılar kasa gibi):'),
    h('button', { class: 'btn', style: { display: 'block', width: '100%', padding: '12px', textAlign: 'left' }, onclick: () => run(() => printKitchenNew(t, { all: true }), 'Mutfak / bar fişleri gönderildi') }, '🍽 Tüm ürünleri kategori yazıcılarına yeniden gönder'));
  m = openModal({ title: 'Yazdır', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç')] });
}
