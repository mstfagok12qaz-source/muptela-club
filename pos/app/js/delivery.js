// Paket Servis: müşteri kaydı, kurye atama, teslimat durumu, kurye konumu (harita).
import { h, uid, tl, dateText, timeText, agoText } from './util.js';
import { S, getData, mutate, logAct, newTicket, ticketTotal, ticketById } from './store.js';
import { toast, openModal } from './ui.js';
import { can2 } from './auth.js';
import { closeTicket } from './payment.js';

// ---------- Müşteri kaydı (telefon numarasına göre) ----------
export const normPhone = (p) => { let d = String(p || '').replace(/\D/g, ''); if (d.startsWith('90') && d.length > 10) d = d.slice(2); if (d.startsWith('0')) d = d.slice(1); return d; };
export const findCustomer = (phone) => { const n = normPhone(phone); return n.length >= 7 ? (getData().customers || []).find((c) => c.phone === n) : null; };
export const searchCustomers = (q) => { const s = String(q || '').toLocaleLowerCase('tr').trim(); if (s.length < 2) return []; const d = normPhone(s); return (getData().customers || []).filter((c) => c.name.toLocaleLowerCase('tr').includes(s) || (d.length >= 3 && c.phone.includes(d))).slice(0, 6); };
export function saveCustomer({ phone, name, address, note }, { count = false } = {}) {
  const n = normPhone(phone); if (n.length < 7) return null;
  mutate((d) => { d.customers ||= []; let c = d.customers.find((x) => x.phone === n); if (!c) { c = { id: uid(), phone: n, name: '', address: '', note: '', orders: 0, createdAt: Date.now() }; d.customers.push(c); }
    if (name) c.name = name; if (address) c.address = address; if (note !== undefined) c.note = note; if (count) { c.orders++; c.lastAt = Date.now(); } }, { silent: true });
  return findCustomer(n);
}

// ---------- Kuryeler ----------
export const couriers = () => (getData().staff || []).filter((s) => s.active !== false && s.role === 'kurye');
export const courierOf = (t) => (t.courierId ? (getData().staff || []).find((s) => s.id === t.courierId) : null);
export const DELIV = { bekliyor: 'Hazırlanıyor', yolda: 'Yolda', teslim: 'Teslim edildi' };
export function courierToken(id) {
  const s = (getData().staff || []).find((k) => k.id === id); if (!s) return '';
  if (!s.courierToken) mutate((d) => { d.staff.find((k) => k.id === id).courierToken = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); }, { silent: true });
  return (getData().staff.find((k) => k.id === id) || {}).courierToken || '';
}
export const lastLoc = (id) => (getData().courierLoc || {})[id] || null;
export function setLoc(id, lat, lng, acc, at) { mutate((d) => { (d.courierLoc ||= {})[id] = { lat, lng, acc, at }; }, { silent: true }); }
export function setDeliv(tid, st, byName) {
  const t = ticketById(tid); if (!t) return;
  mutate((d) => { const k = d.tickets.find((x) => x.id === tid); k.deliv = st; k.delivAt = Date.now(); });
  logAct('Teslimat durumu: ' + DELIV[st], `${t.name}${byName ? ' · ' + byName : ''}`);
  if (st === 'teslim') {
    // Teslim edilen paket otomatik kapanır (Kapanan Hesaplar'a düşer). Ödenmemişse kalan tutar kapıda nakit tahsil edilmiş sayılır.
    const x = ticketById(tid); if (!x || x.status !== 'open' || !x.lines.length) return;
    const rest = ticketTotal(x) - x.payments.reduce((a, p) => a + p.amountKurus, 0);
    if (rest > 0) { const pm = (getData().payMethods || []).find((m) => m.kind === 'nakit') || (getData().payMethods || [])[0]; if (pm) mutate((d) => { d.tickets.find((k) => k.id === tid).payments.push({ id: uid(), methodId: pm.id, methodName: pm.name + ' – Kapıda', kind: pm.kind, amountKurus: rest, at: Date.now(), reason: '' }); }); }
    closeTicket(tid);
    if (byName) mutate((d) => { const k = d.tickets.find((q) => q.id === tid); if (k) k.closedBy = byName; }, { silent: true });
  }
}

// ---------- Paket Servis girişi ----------
export function paketModal(onCreate) {
  const f = { phone: '', name: '', address: '', note: '', courierId: '' };
  const body = h('div'); let m; const sug = h('div');
  const inp = (key, ph, type = 'text') => h('input', { class: 'inp', type, placeholder: ph, value: f[key], oninput: (e) => { f[key] = e.target.value; if (key === 'phone') lookup(); if (key === 'name') suggest(); } });
  const phone = inp('phone', '05xx xxx xx xx', 'tel'); const name = inp('name', 'Müşteri adı'); const addr = h('textarea', { class: 'inp', rows: 2, placeholder: 'Adres', oninput: (e) => { f.address = e.target.value; } }, f.address);
  const info = h('div', { class: 'hint' });
  function fill(c) { f.name = c.name; f.address = c.address; name.value = c.name; addr.value = c.address; if (!f.phone) { f.phone = c.phone; phone.value = c.phone; } info.textContent = `Kayıtlı müşteri · ${c.orders} sipariş${c.lastAt ? ' · son: ' + dateText(c.lastAt) : ''}${c.note ? ' · Not: ' + c.note : ''}`; sug.replaceChildren(); }
  function lookup() { const c = findCustomer(f.phone); if (c) fill(c); else info.textContent = normPhone(f.phone).length >= 7 ? 'Yeni müşteri — sipariş sonrası kaydedilecek.' : ''; }
  function suggest() { sug.replaceChildren(...searchCustomers(f.name).map((c) => h('button', { type: 'button', class: 'notif', onclick: () => { f.phone = c.phone; phone.value = c.phone; fill(c); } }, h('b', null, c.name), ' · ', c.phone, h('div', { class: 'hint' }, c.address)))); }
  const cs = couriers();
  const sel = h('select', { class: 'inp', onchange: (e) => { f.courierId = e.target.value; } }, h('option', { value: '' }, 'Kurye sonra atanır'), ...cs.map((c) => h('option', { value: c.id }, c.name)));
  const L = (t, el) => h('label', { class: 'field' }, h('span', null, t), el);
  body.append(L('Telefon', phone), info, L('Müşteri adı', name), sug, L('Adres', addr), L('Sipariş notu', h('input', { class: 'inp', placeholder: 'İsteğe bağlı', oninput: (e) => { f.note = e.target.value; } })), can2('kurye_ata') ? L('Kurye', sel) : null);
  m = openModal({ title: 'Yeni paket siparişi', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => {
    if (!f.name.trim() && !normPhone(f.phone)) { toast('Telefon veya müşteri adı yazın.', 'err'); return; }
    const c = normPhone(f.phone).length >= 7 ? saveCustomer({ phone: f.phone, name: f.name.trim(), address: f.address.trim() }, { count: true }) : null;
    const id = newTicket({ name: f.name.trim() || 'PAKET', kind: 'paket' });
    mutate((d) => { const t = d.tickets.find((x) => x.id === id); t.customer = { id: c ? c.id : '', phone: normPhone(f.phone), name: f.name.trim(), address: f.address.trim() }; t.note = [f.address.trim(), f.note.trim()].filter(Boolean).join(' | '); t.courierId = f.courierId || ''; t.deliv = 'bekliyor'; });
    if (f.courierId) logAct('Kurye atandı', `${f.name || 'PAKET'} → ${(getData().staff.find((s) => s.id === f.courierId) || {}).name}`);
    m.close(); onCreate(id);
  } }, 'Siparişe başla')] });
}

// ---------- Teslimat penceresi (hesap içinden) ----------
export function deliveryModal(tid) {
  const t = ticketById(tid); if (!t) return; const body = h('div'); let m;
  function draw() {
    const x = ticketById(tid); const cur = courierOf(x); const loc = cur && lastLoc(cur.id); const cs = couriers();
    body.replaceChildren(...[
      h('div', { class: 'card' }, h('b', null, x.customer && x.customer.name || x.name), x.customer && x.customer.phone ? h('div', null, '📞 ' + x.customer.phone) : null, h('div', { class: 'hint' }, (x.customer && x.customer.address) || x.note || 'Adres yok')),
      h('div', { class: 'card' }, h('b', null, 'Kurye'), h('select', { class: 'inp', disabled: !can2('kurye_ata'), onchange: (e) => { const v = e.target.value; mutate((d) => { const k = d.tickets.find((q) => q.id === tid); k.courierId = v; k.deliv = 'bekliyor'; }); logAct('Kurye atandı', `${x.name} → ${(cs.find((c) => c.id === v) || {}).name || '—'}`); draw(); } },
        h('option', { value: '' }, 'Atanmadı'), ...cs.map((c) => h('option', { value: c.id, selected: c.id === x.courierId }, c.name))),
        h('div', { class: 'hint' }, 'Durum: ' + (DELIV[x.deliv] || 'Hazırlanıyor')),
        h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => { setDeliv(tid, 'yolda', cur && cur.name); draw(); } }, '🛵 Yola çıktı'), h('button', { class: 'btn primary', onclick: () => { setDeliv(tid, 'teslim', cur && cur.name); draw(); } }, '✓ Teslim edildi'))),
      cur ? h('div', { class: 'card' }, h('b', null, 'Kurye konumu'), loc ? [h('div', { class: 'hint' }, `${cur.name} · ${agoText(loc.at)} (${dateText(loc.at)} ${timeText(loc.at)})`), mapFrame(loc.lat, loc.lng)] : h('div', { class: 'hint' }, 'Kurye henüz konum paylaşmadı.')) : null].filter(Boolean));
  }
  draw();
  m = openModal({ title: `Teslimat — ${t.name}`, wide: true, body, footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Kapat')] });
}
export const mapFrame = (lat, lng) => { const d = 0.006; return h('iframe', { class: 'mapf', src: `https://www.openstreetmap.org/export/embed.html?bbox=${(lng - d).toFixed(5)},${(lat - d).toFixed(5)},${(lng + d).toFixed(5)},${(lat + d).toFixed(5)}&layer=mapnik&marker=${lat.toFixed(5)},${lng.toFixed(5)}`, loading: 'lazy' }); };

// ---------- Kurye haritası (tüm kuryeler) ----------
export function couriersMap() {
  const body = h('div'); let m; let selId = null;
  function draw() {
    const cs = couriers(); const pick = cs.find((c) => c.id === selId) || cs.find((c) => lastLoc(c.id)) || cs[0];
    body.replaceChildren(...[
      !cs.length ? h('div', { class: 'hint' }, 'Kurye rolünde çalışan yok. Personel ekranından "Kurye" rolüyle çalışan ekleyin.') : null,
      ...cs.map((c) => { const l = lastLoc(c.id); const n = getData().tickets.filter((t) => t.status === 'open' && t.courierId === c.id).length; return h('button', { class: 'notif' + (pick && pick.id === c.id ? ' unread' : ''), onclick: () => { selId = c.id; draw(); } }, h('b', null, '🛵 ' + c.name), ` · ${n} aktif sipariş · `, l ? `son konum ${agoText(l.at)}` : 'konum yok'); }),
      pick && lastLoc(pick.id) ? mapFrame(lastLoc(pick.id).lat, lastLoc(pick.id).lng) : null].filter(Boolean));
  }
  draw(); const t = setInterval(() => { if (document.body.contains(body)) draw(); else clearInterval(t); }, 8000);
  m = openModal({ title: 'Kuryeler — Konum', wide: true, body, footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Kapat')] });
}
void S; void tl; void ticketTotal;
