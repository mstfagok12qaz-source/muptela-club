// "Açık Masalar" ekranı
import { h, tl, tlShort, agoText } from './util.js';
import { S, getData, mutate, openTickets, ticketTotal, ticketPaid, ticketRemaining, newTicket, ticketById } from './store.js';
import { icon, toast, promptBox } from './ui.js';
import { askPrint } from './printask.js';
import { openPayment } from './payment.js';
import { go } from './main.js';
import { can, can2, currentStaff } from './auth.js';
import { qrBar } from './qrguest.js';
import { timeBg } from './timecolors.js';
import { courierOf, DELIV, couriersMap } from './delivery.js';
import { paketPanel } from './paketlist.js';

const OPEN = 'Açık Masalar', PAKET = 'Paket Servis';

function color(t) { return t.kind === 'paket' || t.kind === 'hizli' ? 'p' : ''; }
const bgOf = (t) => (t.kind === 'paket' || t.kind === 'hizli' ? undefined : { background: timeBg((Date.now() - t.openedAt) / 60000) });

function card(t) {
  return h('div', { class: 'tcard ' + color(t), style: bgOf(t), onclick: () => go('#/ticket/' + t.id), 'data-ticket': t.no },
    h('div', { class: 't1' }, h('div', null, h('div', { class: 'name' }, t.name), h('div', { class: 'no' }, '#' + t.no)),
      h('span', { class: 'pill' }, icon('user'), t.staff)),
    h('div', { class: 'pills' }, h('span', { class: 'pill' }, agoText(t.openedAt)), t.kind === 'paket' ? h('span', { class: 'pill' }, icon('pack'), 'Paket') : null, t.kind === 'paket' && courierOf(t) ? h('span', { class: 'pill' }, '🛵 ' + courierOf(t).name + ' · ' + (DELIV[t.deliv] || 'Hazırlanıyor')) : null),
    (t.moves && t.moves.length) ? h('div', { class: 'pill', title: t.moves.map((v) => v.from + ' → ' + v.to).join('\n'), style: { background: '#111', color: '#fff', display: 'block', margin: '4px 0', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, '↪ ' + t.moves.map((v) => v.from + ' → ' + v.to).join('  ·  ')) : null,
    t.kind === 'paket' && t.customer && t.customer.address ? h('div', { class: 'addr' }, '📍 ' + t.customer.address) : null,
    h('div', { class: 'tot' }, tl(ticketTotal(t))),
    ticketPaid(t) > 0 ? h('div', { class: 'partial', style: { fontSize: '13px', fontWeight: 700, background: 'rgba(255,255,255,.22)', borderRadius: '8px', padding: '3px 8px', margin: '2px 0 6px' } }, `Ödenen ${tl(ticketPaid(t))} · Kalan ${tl(ticketRemaining(t))}`) : null,
    h('div', { class: 'acts' },
      can2('odeme_al') ? h('button', { class: 'btn-pay', onclick: (e) => { e.stopPropagation(); openPayment(t.id); } }, icon('card'), 'Öde') : null,
      h('button', { class: 'btn-prt', title: 'Adisyon yazdır', onclick: (e) => { e.stopPropagation(); askPrint(ticketById(t.id)); } }, icon('print'))));
}

export function renderTables(area) {
  const s = S(); const d = getData();
  // Boş bırakılmış (ürün eklenmemiş) hesapları temizle
  if (d.tickets.some((t) => t.status === 'open' && !t.lines.length && !t.payments.length)) mutate((x) => { x.tickets = x.tickets.filter((t) => !(t.status === 'open' && !t.lines.length && !t.payments.length)); const mx = Math.max(0, ...x.tickets.map((t) => t.no)); if (x.counters.ticket > mx) x.counters.ticket = mx; }, { silent: true });
  const tabs = [OPEN, ...s.areas, PAKET];
  if (!tabs.includes(area)) area = OPEN;
  const open = openTickets().sort((a, b) => a.openedAt - b.openedAt); const dine = open.filter((t) => t.kind !== 'paket');
  const count = (a) => (a === OPEN ? dine.length : a === PAKET ? open.filter((t) => t.kind === 'paket').length : open.filter((t) => { const tb = d.tables.find((x) => x.id === t.tableId); return tb && tb.area === a; }).length);
  const bar = h('div', { class: 'tabs' }, tabs.map((a) => h('button', { class: 'tab' + (a === area ? ' on' : ''), onclick: () => go('#/tables/' + encodeURIComponent(a)) }, a, count(a) ? h('span', { class: 'n' }, count(a)) : null)));

  const kids = [];
  if (area === OPEN) {
    if (!dine.length) kids.push(h('div', { class: 'hint' }, 'Açık hesap yok. Bir alan sekmesinden masa seçerek sipariş başlatın.'));
    else kids.push(h('div', { class: 'grid' }, dine.map(card)));
  } else if (area === PAKET) {
    kids.push(paketPanel());
  } else {
    const tbs = d.tables.filter((t) => t.area === area && t.active !== false).sort((a, b) => a.order - b.order);
    kids.push(h('div', { class: 'grid' }, tbs.map((tb) => {
      const ts = open.filter((x) => x.tableId === tb.id);
      if (ts.length) return ts.map(card);
      return h('div', { class: 'tcard empty', 'data-table': tb.name, onclick: () => { if (!can2('yeni_siparis')) { toast('Sipariş ekleme yetkiniz yok.', 'err'); return; } go('#/ticket/' + newTicket({ tableId: tb.id, name: tb.name })); } }, h('div', { class: 'name' }, tb.name), h('div', { class: 'no' }, 'Boş'));
    })));
  }
  if (area === PAKET && can2('kurye_ata')) kids.unshift(h('div', { class: 'tools', style: { marginBottom: '10px' } }, h('button', { class: 'btn', onclick: couriersMap }, '🗺 Kurye Haritası')));
  return [bar, h('div', { class: 'main' }, qrBar(), kids)];
}
void tlShort;
