// Paket Servis: müşteri kaydı, kurye atama, teslimat durumu, kurye konumu (harita).
import { h, uid, tl, dateText, timeText, agoText } from './util.js';
import { S, getData, mutate, logAct, newTicket, ticketTotal, ticketById } from './store.js';
import { toast, openModal } from './ui.js';
import { can2 } from './auth.js';
import { closeTicket } from './payment.js';
import { go } from './main.js';
import { isTgo, tgoNotifyStatus, tgoCancel, TGO_REASONS } from './tgo.js';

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
export function autoCourierId() {
  const s = S(); if (s.autoCourier === false) return '';
  const cs = (getData().staff || []).filter((x) => x.active !== false && x.role === 'kurye');
  if (s.defaultCourier && cs.some((c) => c.id === s.defaultCourier)) return s.defaultCourier;
  return cs.length === 1 ? cs[0].id : '';
}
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
// Kuryenin kapıda aldığı ödeme türleri (raporlarda ayrı satır olarak görünür)
export const PAYS = { nakit: { name: 'Kapıda Nakit', kind: 'nakit' }, pos: { name: 'Ödeal POS', kind: 'kart' }, havale: { name: 'Havale', kind: 'havale' } };
export const dueOf = (t) => Math.max(0, ticketTotal(t) - t.payments.reduce((a, p) => a + p.amountKurus, 0));
export function payChoose(cb) {
  let m; const pick = (k) => { m.close(); cb(k); };
  m = openModal({ title: 'Ödeme nasıl alındı?', body: h('div', null, ...Object.entries(PAYS).map(([k, v]) => h('button', { class: 'btn' + (k === 'nakit' ? ' primary' : ''), style: { display: 'block', width: '100%', marginBottom: '8px', padding: '14px' }, onclick: () => pick(k) }, (k === 'nakit' ? '💵 ' : k === 'pos' ? '💳 ' : '🏦 ') + v.name))), footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç')] });
}
export function setDeliv(tid, st, byName, pay) {
  const t = ticketById(tid); if (!t) return;
  mutate((d) => { const k = d.tickets.find((x) => x.id === tid); k.deliv = st; k.delivAt = Date.now(); });
  logAct('Teslimat durumu: ' + DELIV[st], `${t.name}${byName ? ' · ' + byName : ''}`);
  if (isTgo(t) && (st === 'yolda' || st === 'teslim')) tgoNotifyStatus(tid, st === 'yolda' ? 'shipped' : 'delivered');
  if (st === 'teslim') {
    // Teslim edilen paket otomatik kapanır (Kapanan Hesaplar'a düşer). Ödenmemişse kalan tutar kapıda nakit tahsil edilmiş sayılır.
    const x = ticketById(tid); if (!x || x.status !== 'open' || !x.lines.length) return;
    const rest = ticketTotal(x) - x.payments.reduce((a, p) => a + p.amountKurus, 0);
    if (rest > 0) { const P = PAYS[pay] || PAYS.nakit; const pm = (getData().payMethods || []).find((m) => m.kind === P.kind); mutate((d) => { d.tickets.find((k) => k.id === tid).payments.push({ id: uid(), methodId: pm ? pm.id : '', methodName: P.name, kind: P.kind, amountKurus: rest, at: Date.now(), reason: '', byCourier: byName || '' }); }); logAct('Kapıda ödeme', `${x.name} · ${P.name} · ${(rest / 100).toFixed(2).replace('.', ',')} ₺${byName ? ' · ' + byName : ''}`); }
    closeTicket(tid);
    if (byName) mutate((d) => { const k = d.tickets.find((q) => q.id === tid); if (k) k.closedBy = byName; }, { silent: true });
  }
}

// ---------- Paket Servis girişi ----------
export function paketModal(onCreate) {
  const f = { phone: '', name: '', address: '', note: '', courierId: autoCourierId() };
  const body = h('div'); let m; const sug = h('div');
  const inp = (key, ph, type = 'text') => h('input', { class: 'inp', type, placeholder: ph, value: f[key], oninput: (e) => { f[key] = e.target.value; if (key === 'phone') lookup(); if (key === 'name') suggest(); } });
  const phone = inp('phone', '05xx xxx xx xx', 'tel'); const name = inp('name', 'Müşteri adı'); const addr = h('textarea', { class: 'inp', rows: 2, placeholder: 'Adres', oninput: (e) => { f.address = e.target.value; } }, f.address);
  const info = h('div', { class: 'hint' });
  function fill(c) { f.name = c.name; f.address = c.address; name.value = c.name; addr.value = c.address; if (!f.phone) { f.phone = c.phone; phone.value = c.phone; } info.textContent = `Kayıtlı müşteri · ${c.orders} sipariş${c.lastAt ? ' · son: ' + dateText(c.lastAt) : ''}${c.note ? ' · Not: ' + c.note : ''}`; sug.replaceChildren(); }
  const callBtn = h('a', { class: 'btn', style: { display: 'none', whiteSpace: 'nowrap' }, href: '#', title: 'Numarayı ara' }, '📞 Ara');
  function lookup() {
    const n = normPhone(f.phone); callBtn.style.display = n.length >= 7 ? '' : 'none'; callBtn.href = 'tel:+90' + n;
    if (n.length < 3) { sug.replaceChildren(); info.textContent = ''; return; }
    const l = (getData().customers || []).filter((c) => c.phone.includes(n)).slice(0, 5);
    sug.replaceChildren(...l.map((c) => h('div', { class: 'notif', style: { display: 'flex', gap: '8px', alignItems: 'center' } },
      h('button', { type: 'button', style: { flex: 1, textAlign: 'left', background: 'none', border: 0, cursor: 'pointer', font: 'inherit', color: 'inherit' }, onclick: () => { fill(c); sug.replaceChildren(); } }, h('b', null, c.name || 'İsimsiz'), ' · ', c.phone, h('div', { class: 'hint' }, '📍 ' + (c.address || 'Adres kayıtlı değil') + (c.orders ? ` · ${c.orders} sipariş` : ''))),
      h('a', { class: 'btn', href: 'tel:+90' + c.phone, title: 'Ara' }, '📞'))));
    info.textContent = !l.length && n.length >= 7 ? 'Yeni müşteri — sipariş sonrası kaydedilecek.' : (l.length ? 'Müşteriye dokunursanız bilgileri otomatik dolar.' : '');
  }
  function suggest() { sug.replaceChildren(...searchCustomers(f.name).map((c) => h('button', { type: 'button', class: 'notif', onclick: () => { f.phone = c.phone; phone.value = c.phone; fill(c); } }, h('b', null, c.name), ' · ', c.phone, h('div', { class: 'hint' }, c.address)))); }
  const cs = couriers();
  const sel = h('select', { class: 'inp', onchange: (e) => { f.courierId = e.target.value; } }, h('option', { value: '' }, 'Kurye sonra atanır'), ...cs.map((c) => h('option', { value: c.id }, c.name))); sel.value = f.courierId;
  const L = (t, el) => h('label', { class: 'field' }, h('span', null, t), el);
  body.append(L('Telefon', h('div', { style: { display: 'flex', gap: '8px' } }, phone, callBtn)), info, sug, L('Müşteri adı', name), L('Adres', addr), L('Sipariş notu', h('input', { class: 'inp', placeholder: 'İsteğe bağlı', oninput: (e) => { f.note = e.target.value; } })), can2('kurye_ata') ? L('Kurye', sel) : null);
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
        h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => { setDeliv(tid, 'yolda', cur && cur.name); draw(); } }, '🛵 Yola çıktı'), h('button', { class: 'btn primary', onclick: () => { const go2 = (p) => { setDeliv(tid, 'teslim', cur && cur.name, p); m.close(); }; if (dueOf(ticketById(tid)) > 0) payChoose(go2); else go2(); } }, '✓ Teslim edildi'))),
      isTgo(x) ? h('div', { class: 'card' }, h('b', null, '🟠 Trendyol siparişi · ' + x.tgo.orderCode), h('div', { class: 'hint' }, `${x.tgo.deliveryType === 'GO' ? 'Trendyol kuryesi' : 'Kendi kuryemiz'} · ${x.tgo.accepted ? 'kabul edildi' : 'kabul bekliyor'}${x.tgo.ready ? ' · hazır bildirildi' : ''}${x.tgo.pin ? ' · PIN ' + x.tgo.pin : ''}`),
        h('div', { class: 'tools' }, !x.tgo.accepted ? h('button', { class: 'btn', onclick: async () => { const r = await import('./tgo.js').then((n) => n.act({ action: 'accept', packageId: x.tgo.packageId })); if (r.ok) { mutate((k) => { k.tickets.find((q) => q.id === tid).tgo.accepted = true; }); draw(); } else toast('Kabul edilemedi: ' + r.error, 'err'); } }, '✓ Siparişi kabul et') : null,
          h('button', { class: 'btn', disabled: !!x.tgo.ready, onclick: async () => { const r = await tgoNotifyStatus(tid, 'ready'); if (r.ok) toast('Trendyol\'a "hazır" bildirildi.'); draw(); } }, '🍽 Hazırlandı (Trendyol\'a bildir)'),
          h('button', { class: 'btn', style: { color: '#B3382C' }, onclick: () => { const rs = h('select', { class: 'inp' }, ...TGO_REASONS.map(([i, t2]) => h('option', { value: i }, t2))); let mm; mm = openModal({ title: 'Trendyol siparişini iptal et', body: h('div', null, h('p', null, 'Sipariş Trendyol\'da iptal edilir ve hesaptan silinir (iptal kaydı tutulur).'), rs), footer: [h('button', { class: 'btn ghost', onclick: () => mm.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async () => { const rid = +rs.value; const txt = rs.options[rs.selectedIndex].text; mm.close(); const r = await tgoCancel(tid, rid, txt); if (r.ok) { m.close(); toast('Trendyol siparişi iptal edildi.'); go('#/tables'); } } }, 'İptal et')] }); } }, '✕ İptal et'))) : null,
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
