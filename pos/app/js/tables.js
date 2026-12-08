// "Açık Masalar" ekranı
import { h, tl, tlShort, agoText } from './util.js';
import { S, getData, mutate, openTickets, ticketTotal, newTicket, ticketById } from './store.js';
import { icon, toast, promptBox } from './ui.js';
import { printReceipt } from './print.js';
import { openPayment } from './payment.js';
import { go } from './main.js';

const OPEN = 'Açık Masalar', PAKET = 'Paket Servis';

function color(t) {
  if (t.kind === 'paket') return 'p';
  const m = (Date.now() - t.openedAt) / 60000;
  return m >= S().alertMin ? 'r' : m >= S().warnMin ? 'o' : 'g';
}

function card(t) {
  return h('div', { class: 'tcard ' + color(t), onclick: () => go('#/ticket/' + t.id), 'data-ticket': t.no },
    h('div', { class: 't1' }, h('div', null, h('div', { class: 'name' }, t.name), h('div', { class: 'no' }, '#' + t.no)),
      h('span', { class: 'pill' }, icon('user'), t.staff)),
    h('div', { class: 'pills' }, h('span', { class: 'pill' }, agoText(t.openedAt)), t.kind === 'paket' ? h('span', { class: 'pill' }, icon('pack'), 'Paket') : null),
    h('div', { class: 'tot' }, tl(ticketTotal(t))),
    h('div', { class: 'acts' },
      h('button', { class: 'btn-pay', onclick: (e) => { e.stopPropagation(); openPayment(t.id); } }, icon('card'), 'Öde'),
      h('button', { class: 'btn-prt', title: 'Adisyon yazdır', onclick: async (e) => { e.stopPropagation(); const r = await printReceipt(ticketById(t.id)); toast(r.ok ? 'Adisyon gönderildi' : r.error, r.ok ? 'ok' : 'err'); } }, icon('print'))));
}

export function renderTables(area) {
  const s = S(); const d = getData();
  // Boş bırakılmış (ürün eklenmemiş) hesapları temizle
  if (d.tickets.some((t) => t.status === 'open' && !t.lines.length && !t.payments.length)) mutate((x) => { x.tickets = x.tickets.filter((t) => !(t.status === 'open' && !t.lines.length && !t.payments.length)); const mx = Math.max(0, ...x.tickets.map((t) => t.no)); if (x.counters.ticket > mx) x.counters.ticket = mx; }, { silent: true });
  const tabs = [OPEN, ...s.areas, PAKET];
  if (!tabs.includes(area)) area = OPEN;
  const open = openTickets().sort((a, b) => a.openedAt - b.openedAt);
  const count = (a) => (a === OPEN ? open.length : a === PAKET ? open.filter((t) => t.kind === 'paket').length : open.filter((t) => { const tb = d.tables.find((x) => x.id === t.tableId); return tb && tb.area === a; }).length);
  const bar = h('div', { class: 'tabs' }, tabs.map((a) => h('button', { class: 'tab' + (a === area ? ' on' : ''), onclick: () => go('#/tables/' + encodeURIComponent(a)) }, a, count(a) ? h('span', { class: 'n' }, count(a)) : null)));

  const kids = [];
  if (area === OPEN) {
    if (!open.length) kids.push(h('div', { class: 'hint' }, 'Açık hesap yok. Bir alan sekmesinden masa seçerek sipariş başlatın.'));
    else kids.push(h('div', { class: 'grid' }, open.map(card)));
  } else if (area === PAKET) {
    const list = open.filter((t) => t.kind === 'paket');
    kids.push(h('div', { class: 'grid' },
      h('div', { class: 'tcard empty', onclick: async () => { const n = await promptBox({ title: 'Yeni paket siparişi', label: 'Müşteri adı / not', placeholder: 'Örn. Ahmet - 0532…' }); if (n === null) return; go('#/ticket/' + newTicket({ name: n.trim() || 'PAKET', kind: 'paket' })); } }, icon('plus'), h('div', { class: 'name' }, 'Yeni paket')),
      list.map(card)));
  } else {
    const tbs = d.tables.filter((t) => t.area === area && t.active !== false).sort((a, b) => a.order - b.order);
    kids.push(h('div', { class: 'grid' }, tbs.map((tb) => {
      const t = open.find((x) => x.tableId === tb.id);
      if (t) return card(t);
      return h('div', { class: 'tcard empty', 'data-table': tb.name, onclick: () => go('#/ticket/' + newTicket({ tableId: tb.id, name: tb.name })) }, h('div', { class: 'name' }, tb.name), h('div', { class: 'no' }, 'Boş'));
    })));
  }
  const link = (label, ic, hash, on) => h('button', { class: 'sn' + (on ? ' on' : ''), onclick: () => go(hash) }, icon(ic), label);
  const nav = h('div', { class: 'sidenav' },
    h('div', { class: 'sn-h' }, 'GENEL'),
    link('Açık Masalar', 'menu', '#/tables', area !== PAKET), link('Paket Servis', 'pack', '#/tables/' + encodeURIComponent(PAKET), area === PAKET),
    link('Cari Hesaplar', 'user2', '#/settings/cari'), link('Kapanan Hesaplar', 'check', '#/settings/kapanan'), link('Gün Sonu Özeti', 'star', '#/settings/ozet'),
    h('div', { class: 'sn-h' }, 'YÖNETİM'),
    link('Kategoriler', 'edit', '#/settings/kategoriler'), link('Ürünler', 'plus', '#/settings/urunler'), link('Ödeme Yöntemleri', 'card', '#/settings/odeme'), link('Yazıcılar', 'print', '#/settings/yazicilar'), link('Ayarlar', 'gear', '#/settings/genel'));
  return h('div', { class: 'shell' }, nav, h('div', { class: 'content' }, bar, h('div', { class: 'main' }, kids)));
}
void tlShort;
