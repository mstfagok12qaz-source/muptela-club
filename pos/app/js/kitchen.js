// Hazırlanacaklar / Teslim edilecekler ekranı (mutfak-bar ekranı)
import { h, agoText } from './util.js';
import { S, getData, mutate, openTickets, isKitchenLine, itemById, catById, sortedCats } from './store.js';
import { icon, toast } from './ui.js';
import { go } from './main.js';
import { timeColor } from './timecolors.js';
import { can2 } from './auth.js';

let tab = 'hazirla';
let catFilter = '';
const optText = (l) => [...(l.options || []).map((o) => o.choice), l.note ? 'Not: ' + l.note : ''].filter(Boolean).join(' · ');
const lineCat = (l) => { const it = itemById(l.itemId); return it ? it.categoryId : ''; };

export const setKitchenTab = (t) => { tab = t; };
export const kitchenTab = () => tab;

export function pendingCount() {
  return openTickets().reduce((a, t) => a + t.lines.filter((l) => isKitchenLine(t, l) && l.qty - (l.doneQty || 0) > 0).length, 0);
}

function cardFor(t, lines, mode) {
  const picked = new Set();
  const key = mode === 'hazirla' ? 'doneQty' : 'deliveredQty';
  const apply = (list) => {
    if (!can2(mode === 'hazirla' ? 'siparis_hazirla' : 'siparis_teslim')) { toast('Bu işlem için yetkiniz yok.', 'err'); return; }
    mutate((d) => { const x = d.tickets.find((k) => k.id === t.id); x.lines.forEach((l) => { if (list.some((p) => p.lid === l.lid)) { l[key] = mode === 'hazirla' ? l.qty : (l.doneQty || 0); if (mode === 'hazirla' && !l.sentQty) l.sentQty = 0; } }); });
  };
  const mins = Math.floor((Date.now() - t.openedAt) / 60000);
  const cls = '';
  return h('div', { class: 'kcard ' + (t.kind === 'paket' ? 'p' : cls), style: t.kind === 'paket' ? undefined : { borderTopColor: timeColor(mins) }, 'data-ticket': t.no },
    h('div', { class: 'k-head' }, h('b', null, t.name), h('span', null, '#' + t.no), h('span', { class: 'pill' }, agoText(t.openedAt)), h('span', { class: 'pill' }, icon('user'), t.staff)),
    h('div', { class: 'k-lines' }, lines.map((l) => {
      const q = mode === 'hazirla' ? l.qty - (l.doneQty || 0) : (l.doneQty || 0) - (l.deliveredQty || 0);
      const cb = h('input', { type: 'checkbox', onchange: (e) => { if (e.target.checked) picked.add(l.lid); else picked.delete(l.lid); } });
      return h('label', { class: 'k-line' }, cb, h('div', null, h('b', null, `${q} x ${l.name}`), optText(l) ? h('small', null, optText(l)) : null));
    })),
    t.note ? h('div', { class: 'k-note' }, 'Hesap notu: ' + t.note) : null,
    h('div', { class: 'k-acts' },
      h('button', { class: 'btn sm', onclick: () => { if (!picked.size) { toast('Önce ürün işaretleyin.', 'err'); return; } apply(lines.filter((l) => picked.has(l.lid))); } }, mode === 'hazirla' ? 'Seçilenler hazırlandı' : 'Seçilenler teslim edildi'),
      h('button', { class: 'btn sm primary', onclick: () => apply(lines) }, mode === 'hazirla' ? 'Hepsi hazırlandı' : 'Hepsi teslim edildi')));
}

export function renderKitchen() {
  const open = openTickets().sort((a, b) => a.openedAt - b.openedAt);
  const cards = [];
  for (const t of open) {
    const lines = t.lines.filter((l) => isKitchenLine(t, l) && (tab === 'hazirla' ? l.qty - (l.doneQty || 0) > 0 : (l.doneQty || 0) - (l.deliveredQty || 0) > 0) && (!catFilter || lineCat(l) === catFilter));
    if (lines.length) cards.push(cardFor(t, lines, tab));
  }
  const countH = open.reduce((a, t) => a + t.lines.filter((l) => isKitchenLine(t, l) && l.qty - (l.doneQty || 0) > 0).length, 0);
  const countT = open.reduce((a, t) => a + t.lines.filter((l) => isKitchenLine(t, l) && (l.doneQty || 0) - (l.deliveredQty || 0) > 0).length, 0);
  const tabs = h('div', { class: 'tabs' },
    h('button', { class: 'tab' + (tab === 'hazirla' ? ' on' : ''), onclick: () => { tab = 'hazirla'; go(location.hash); } }, 'Hazırlanacaklar', countH ? h('span', { class: 'n' }, countH) : null),
    h('button', { class: 'tab' + (tab === 'teslim' ? ' on' : ''), onclick: () => { tab = 'teslim'; go(location.hash); } }, 'Teslim Edilecekler', countT ? h('span', { class: 'n' }, countT) : null));
  const chips = h('div', { class: 'chs', style: { marginBottom: '12px' } },
    h('button', { class: 'ch' + (!catFilter ? ' on' : ''), onclick: () => { catFilter = ''; go(location.hash); } }, 'Tümü'),
    sortedCats().map((c) => h('button', { class: 'ch' + (catFilter === c.id ? ' on' : ''), onclick: () => { catFilter = c.id; go(location.hash); } }, c.name)));
  return [tabs, h('div', { class: 'main' }, chips, cards.length ? h('div', { class: 'kgrid' }, cards) : h('div', { class: 'hint' }, tab === 'hazirla' ? 'Hazırlanacak ürün yok. 🎉' : 'Teslim edilecek ürün yok.'))];
}
void getData; void catById;
