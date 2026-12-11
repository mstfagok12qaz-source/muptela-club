// Paket Servis listesi (Resto tarzı): durum/kurye filtreleri, arama, yakınlaştırma, tablo/kart görünümü.
import { h, tl, agoText } from './util.js';
import { S, getData, mutate, openTickets, ticketTotal, ticketPaid, ticketById, logAct } from './store.js';
import { toast, confirmBox } from './ui.js';
import { askPrint } from './printask.js';
import { can2, currentStaff } from './auth.js';
import { go } from './main.js';
import { closeTicket } from './payment.js';
import { paketModal, courierOf, couriers, deliveryModal, PK, pkStatus, pkReady, pkSource } from './delivery.js';
import { isTgo } from './tgo.js';

const st = { status: 'hepsi', courier: 'hepsi', zoom: 100, view: 'tablo', q: '' };
const ST_KEYS = ['onay', 'hazir', 'yola', 'yolda', 'teslim'];
const minsOf = (t) => Math.max(0, Math.floor((Date.now() - t.openedAt) / 60000));
const payName = (t) => (isTgo(t) ? (t.tgo.paymentType || 'Trendyol Online Ödeme') : t.payments.length ? [...new Set(t.payments.map((p) => p.methodName))].join(', ') : 'Kapıda Ödeme');
const src = (t) => { const k = pkSource(t); return h('span', { class: 'pkl-src s-' + (k === 'Trendyol' ? 'ty' : k === 'Müptela Club' ? 'cl' : 'tel') }, k === 'Trendyol' ? 'trendyol' : k === 'Müptela Club' ? 'club' : '☎'); };

export function paketPanel() {
  const me = currentStaff(); const onlyMine = me && me.role === 'kurye' && !can2('kurye_ata');
  const wrap = h('div', { class: 'pkl' });
  const base = () => openTickets().filter((t) => t.kind === 'paket' && (!onlyMine || t.courierId === me.id)).sort((a, b) => a.openedAt - b.openedAt);
  function fits(t, skip) {
    if (skip !== 'status' && st.status !== 'hepsi' && pkStatus(t) !== st.status) return false;
    if (skip !== 'courier' && st.courier !== 'hepsi' && (st.courier === 'yok' ? !!t.courierId : t.courierId !== st.courier)) return false;
    return true;
  }
  const matchQ = (t) => { const q = st.q.toLocaleLowerCase('tr').trim(); if (!q) return true; const c = t.customer || {}; return [String(t.no), t.name, c.name, c.phone, c.address, t.tgo && t.tgo.orderCode].some((v) => String(v || '').toLocaleLowerCase('tr').includes(q)); };
  const chip = (label, n, on, fn) => h('button', { class: 'pkl-chip' + (on ? ' on' : ''), onclick: fn }, label, h('span', { class: 'n' }, n));
  function row(t) {
    const s = pkStatus(t); const c = courierOf(t); const due = Math.max(0, ticketTotal(t) - ticketPaid(t)); const m = minsOf(t);
    return h('div', { class: 'pkl-row' + (st.view === 'kart' ? ' card' : '') },
      src(t), h('div', { class: 'no' }, h('b', null, '#' + (t.tgo ? t.tgo.orderCode : t.no))),
      h('div', { class: 'cu' }, h('b', null, (t.customer && t.customer.name) || t.name), h('small', null, (t.customer && t.customer.phone) || '')),
      h('div', { class: 'co' }, h('small', null, 'KURYE'), h('b', null, c ? c.name : 'Atanmadı')),
      h('span', { class: 'pkst st-' + s }, '● ' + PK[s]),
      h('div', { class: 'am' }, h('b', null, tl(ticketTotal(t))), h('small', null, due > 0 ? 'Kalan ' + tl(due) : 'Ödendi')),
      h('div', { class: 'py' }, h('small', null, 'ÖDEME'), h('b', null, payName(t))),
      h('div', { class: 'tm' }, h('small', null, agoText(t.openedAt)), h('span', { class: 'mb ' + (m >= 45 ? 'r' : m >= 25 ? 'o' : 'g') }, m + ' dk')),
      h('div', { class: 'ac' },
        s === 'hazir' && can2('siparis_hazirla') ? h('button', { class: 'btn pkgreen sm', onclick: async () => { await pkReady(t.id); draw(); } }, 'Siparişler Hazır ✓') : null,
        due <= 0 && t.lines.length && can2('hesap_kapat') ? h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Hesap kapatılsın mı?', { okText: 'Evet', cancelText: 'Hayır' })) { closeTicket(t.id); toast('Hesap kapatıldı.'); draw(); } } }, 'Hesabı Kapat') : null,
        h('button', { class: 'btn sm', onclick: () => askPrint(ticketById(t.id)) }, '🖨 Yazdır'),
        h('button', { class: 'btn sm primary', onclick: () => deliveryModal(t.id) }, 'Detay')));
  }
  const list = h('div', { class: 'pkl-list' });
  function fillList() {
    const rows = base().filter((t) => fits(t) && matchQ(t));
    list.className = 'pkl-list v-' + st.view; list.style.fontSize = st.zoom + '%';
    list.replaceChildren(...(rows.length ? rows.map(row) : [h('div', { class: 'hint' }, 'Bu filtrede paket sipariş yok.')]));
  }
  const bar = h('div', { class: 'pkl-bar' });
  function drawBar() {
    const b = base(); const cs = couriers();
    const nSt = (k) => b.filter((t) => fits(t, 'status') && (k === 'hepsi' || pkStatus(t) === k)).length;
    const nCo = (k) => b.filter((t) => fits(t, 'courier') && (k === 'hepsi' ? true : k === 'yok' ? !t.courierId : t.courierId === k)).length;
    const paid = b.filter((t) => t.lines.length && ticketPaid(t) >= ticketTotal(t) && t.deliv === 'teslim');
    bar.replaceChildren(
      h('div', { class: 'pkl-top' },
        can2('yeni_siparis') ? h('button', { class: 'btn primary', onclick: () => paketModal((id) => go('#/ticket/' + id)) }, '+ Yeni Sipariş Oluştur') : null,
        can2('hesap_kapat') ? h('button', { class: 'btn', disabled: !paid.length, onclick: async () => { if (await confirmBox(`${paid.length} ödenmiş ve teslim edilmiş paket kapatılsın mı?`, { okText: 'Evet', cancelText: 'Hayır' })) { paid.forEach((t) => closeTicket(t.id)); logAct('Ödenen paketler kapatıldı', String(paid.length)); draw(); } } }, 'Ödenenleri Kapat' + (paid.length ? ` (${paid.length})` : '')) : null,
        h('span', { class: 'sp' }),
        h('div', { class: 'zm' }, h('button', { class: 'btn sm', onclick: () => { st.zoom = Math.max(70, st.zoom - 10); draw(); } }, '−'), h('b', null, st.zoom + '%'), h('button', { class: 'btn sm', onclick: () => { st.zoom = Math.min(150, st.zoom + 10); draw(); } }, '+')),
        h('div', { class: 'vw' }, h('small', null, 'GÖRÜNÜM'), ['tablo', 'kart'].map((v) => h('button', { class: 'btn sm' + (st.view === v ? ' primary' : ''), onclick: () => { st.view = v; draw(); } }, v === 'tablo' ? 'Tablo' : 'Kart'))),
        h('input', { class: 'inp pkl-q', placeholder: 'Sipariş no, müşteri veya telefon ara…', value: st.q, oninput: (e) => { st.q = e.target.value; fillList(); } })),
      h('div', { class: 'pkl-flt' }, h('small', null, 'DURUM'), chip('Hepsi', nSt('hepsi'), st.status === 'hepsi', () => { st.status = 'hepsi'; draw(); }), ST_KEYS.map((k) => chip(PK[k], nSt(k), st.status === k, () => { st.status = k; draw(); }))),
      h('div', { class: 'pkl-flt' }, h('small', null, 'KURYE'), chip('Hepsi', nCo('hepsi'), st.courier === 'hepsi', () => { st.courier = 'hepsi'; draw(); }), cs.map((c) => chip(c.name, nCo(c.id), st.courier === c.id, () => { st.courier = c.id; draw(); })), chip('Kuryesiz', nCo('yok'), st.courier === 'yok', () => { st.courier = 'yok'; draw(); })));
  }
  function draw() { drawBar(); fillList(); }
  draw();
  wrap.append(bar, list);
  return wrap;
}
void S; void getData; void mutate;
