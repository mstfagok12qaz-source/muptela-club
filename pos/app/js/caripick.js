// Cari seçici: kayıtlı carilerden seç (arama + güncel borç) ya da yeni cari oluştur. İsteğe bağlı tutar (kısmi borç).
import { h, tl, parseTL } from './util.js';
import { getData } from './store.js';
import { openModal, toast } from './ui.js';

export const cariBalance = (c) => (c.entries || []).reduce((a, e) => a + e.amountKurus, 0);

// opts: { title, label, askAmount, maxKurus, defaultKurus } -> { name, amountKurus } | null
export function pickCariAccount(opts = {}) {
  return new Promise((resolve) => {
    let done = false; let m;
    const fin = (v) => { if (!done) { done = true; m.close(); resolve(v); } };
    const max = opts.maxKurus || 0;
    const amt = opts.askAmount ? h('input', { class: 'inp', inputmode: 'decimal', value: String((opts.defaultKurus || max) / 100).replace('.', ','), style: { textAlign: 'center', fontSize: '20px', fontWeight: '800' } }) : null;
    const readAmount = () => {
      if (!amt) return opts.defaultKurus || 0;
      const k = parseTL(amt.value);
      if (!(k > 0)) { toast('Geçerli bir tutar yazın.', 'err'); return null; }
      if (max && k > max) { toast('Tutar kalan tutarı (' + tl(max) + ') aşamaz.', 'err'); return null; }
      return k;
    };
    const choose = (name) => { const k = readAmount(); if (k == null) return; fin({ name, amountKurus: k }); };
    const q = h('input', { class: 'inp', placeholder: 'Cari ara…' });
    const list = h('div', { style: { display: 'grid', gap: '6px', maxHeight: '38vh', overflowY: 'auto', margin: '8px 0' } });
    const draw = () => {
      const f = q.value.trim().toLocaleLowerCase('tr');
      const cs = getData().cari.filter((c) => !f || c.name.toLocaleLowerCase('tr').includes(f)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
      list.replaceChildren(...(cs.length ? cs.map((c) => h('button', { class: 'btn', style: { display: 'flex', justifyContent: 'space-between', textAlign: 'left' }, onclick: () => choose(c.name) }, h('b', null, c.name), h('span', null, 'borç ' + tl(Math.max(0, cariBalance(c)))))) : [h('div', { class: 'hint' }, f ? 'Eşleşen cari yok. Aşağıdan yeni oluşturabilirsiniz.' : 'Kayıtlı cari yok. Aşağıdan yeni oluşturun.')]));
    };
    q.addEventListener('input', draw);
    const nn = h('input', { class: 'inp', placeholder: 'Yeni cari adı' });
    const create = () => { const nm = nn.value.trim(); if (!nm) { toast('Cari adı yazın.', 'err'); return; } choose(nm); };
    nn.addEventListener('keydown', (e) => { if (e.key === 'Enter') create(); });
    const body = h('div', null,
      opts.label ? h('div', { class: 'hint', style: { textAlign: 'left' } }, opts.label) : null,
      amt ? h('div', null, h('b', null, 'Cariye yazılacak tutar'), amt, h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Kalan tutarın bir kısmını yazabilirsiniz; geri kalanı başka ödemeyle alınır.')) : null,
      h('b', null, 'Kayıtlı cariler'), q, list,
      h('b', null, 'Yeni cari'), h('div', { class: 'tools', style: { margin: '6px 0 0' } }, nn, h('button', { class: 'btn primary', onclick: create }, 'Oluştur ve seç')));
    m = openModal({ title: opts.title || 'Cari hesap seç', body, wide: true, onClose: () => { if (!done) { done = true; resolve(null); } } });
    draw(); setTimeout(() => q.focus(), 30);
  });
}
