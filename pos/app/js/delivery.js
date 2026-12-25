// Paket Servis: müşteri kaydı, kurye atama, teslimat durumu, kurye konumu (harita).
import { h, uid, tl, dateText, timeText, agoText } from './util.js';
import { S, getData, mutate, logAct, newTicket, ticketTotal, ticketById, isKitchenLine } from './store.js';
import { cancelReason, recordCancel } from './reasons.js';
import { toast, openModal, confirmBox } from './ui.js';
import { can2, currentStaff } from './auth.js';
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
  function fill(c) { f.name = c.name; f.address = c.address; name.value = c.name; addr.value = c.address; if (c.phone) { f.phone = c.phone; phone.value = c.phone; } info.textContent = `Kayıtlı müşteri · ${c.orders} sipariş${c.lastAt ? ' · son: ' + dateText(c.lastAt) : ''}${c.note ? ' · Not: ' + c.note : ''}`; sug.replaceChildren(); }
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

// ---------- Paket durumu (Resto tarzı) ----------
export const PK = { onay: 'Onay Bekliyor', hazir: 'Hazırlanmayı Bekliyor', yola: 'Yola Çıkmayı Bekliyor', yolda: 'Yolda', teslim: 'Teslim Edildi' };
export function pkStatus(t) {
  if (t.deliv === 'teslim') return 'teslim'; if (t.deliv === 'yolda') return 'yolda';
  if (isTgo(t) && !t.tgo.accepted) return 'onay';
  const items = t.lines.filter((l) => isKitchenLine(t, l));
  const allDone = items.length && items.every((l) => (l.doneQty || 0) >= l.qty);
  return t.pkReady || allDone ? 'yola' : 'hazir';
}
const dueSum = (t) => Math.max(0, ticketTotal(t) - t.payments.reduce((a, p) => a + p.amountKurus, 0));
export async function pkReady(tid) {
  const t = ticketById(tid); if (!t) return;
  mutate((d) => { const k = d.tickets.find((q) => q.id === tid); k.pkReady = true; k.lines.forEach((l) => { l.doneQty = l.qty; }); });
  logAct('Paket hazır', t.name);
  if (isTgo(t) && !t.tgo.ready) { const r = await tgoNotifyStatus(tid, 'ready'); if (r && r.ok) toast('Trendyol\'a "hazır" bildirildi.'); }
}
export function pkDeliver(tid, after) {
  const t = ticketById(tid); if (!t) return; const cur = courierOf(t);
  const go2 = (p) => { setDeliv(tid, 'teslim', cur && cur.name, p); if (after) after(); };
  if (dueSum(t) > 0) payChoose(go2); else go2();
}
export async function pkCancel(tid, after) {
  const t = ticketById(tid); if (!t) return;
  if (isTgo(t)) {
    if (!can2('paket_onay')) { toast('Bu işlem için yetkiniz yok.', 'err'); return; }
    const rs = h('select', { class: 'inp' }, ...TGO_REASONS.map(([i, t2]) => h('option', { value: i }, t2))); let mm;
    mm = openModal({ title: 'Trendyol siparişini iptal et', body: h('div', null, h('p', null, 'Sipariş Trendyol\'da iptal edilir ve hesaptan silinir (iptal kaydı tutulur).'), rs), footer: [h('button', { class: 'btn ghost', onclick: () => mm.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async () => { const rid = +rs.value; const txt = rs.options[rs.selectedIndex].text; mm.close(); const r = await tgoCancel(tid, rid, txt); if (r.ok) { toast('Trendyol siparişi iptal edildi.'); if (after) after(); } else toast('İptal edilemedi: ' + (r.error || ''), 'err'); } }, 'İptal et')] });
    return;
  }
  if (!can2('siparis_iptal') && !can2('paket_onay')) { toast('Bu işlem için yetkiniz yok.', 'err'); return; }
  if (!(await confirmBox('Bu paket siparişi iptal edilsin mi? Geri alınamaz.', { danger: true, okText: 'İptal et', cancelText: 'Vazgeç' }))) return;
  const reason = await cancelReason('Paket'); if (reason === null) return;
  if (ticketById(tid)?.payments.some((p) => p.kind === 'cari')) { toast('Önce cari ödemeyi geri alın.', 'err'); return; }
  recordCancel({ what: 'Paket iptal edildi', ticket: ticketById(tid), amountKurus: ticketTotal(t), reason });
  mutate((d) => { d.tickets = d.tickets.filter((x) => x.id !== tid); });
  toast('Paket iptal edildi.'); if (after) after();
}
export function pkTake(tid) { const me = currentStaff(); if (!me) return; mutate((d) => { const k = d.tickets.find((q) => q.id === tid); k.courierId = me.id; }); logAct('Kurye atandı', `${(ticketById(tid) || {}).name} → ${me.name}`); }
export function editCustomer(tid, after) {
  const t = ticketById(tid); if (!t) return; const c = t.customer || {}; const f = { name: c.name || '', phone: c.phone || '', address: c.address || '', note: t.note || '' };
  const inp = (k, ph) => h('input', { class: 'inp', value: f[k], placeholder: ph, oninput: (e) => { f[k] = e.target.value; } });
  const L = (a, el) => h('label', { class: 'field' }, h('span', null, a), el); let m;
  m = openModal({ title: 'Müşteri / adres düzenle', body: h('div', null, L('Müşteri adı', inp('name', 'Ad')), L('Telefon', inp('phone', '05xx')), L('Adres', h('textarea', { class: 'inp', rows: 3, oninput: (e) => { f.address = e.target.value; } }, f.address)), L('Sipariş notu', inp('note', 'İsteğe bağlı'))),
    footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => {
      mutate((d) => { const k = d.tickets.find((q) => q.id === tid); k.customer = { ...(k.customer || {}), name: f.name.trim(), phone: f.phone.trim(), address: f.address.trim() }; if (f.name.trim()) k.name = f.name.trim(); k.note = f.note.trim(); });
      if (normPhone(f.phone).length >= 7) saveCustomer({ phone: f.phone, name: f.name.trim(), address: f.address.trim(), note: undefined });
      logAct('Paket adresi düzenlendi', `${f.name} · ${f.address}`); m.close(); toast('Kaydedildi.'); if (after) after(); } }, 'Kaydet')] });
}
export const pkSource = (t) => (isTgo(t) ? 'Trendyol' : t.club || t.source === 'club' ? 'Müptela Club' : 'Telefon');

// ---------- Sipariş Detayı (Resto tarzı) ----------
export function deliveryModal(tid) {
  if (!ticketById(tid)) return; let m; let zoom = 100; const body = h('div', { class: 'pkd' });
  const after = () => { if (m) m.close(); go('#/tables/' + encodeURIComponent('Paket Servis')); };
  const sec = (ic, title, right, ...kids) => h('div', { class: 'pkd-sec' }, h('div', { class: 'pkd-h' }, h('span', null, ic + ' ' + title), right || null), ...kids);
  const cell = (lab, val, cls = '') => h('div', { class: 'pkd-i ' + cls }, h('small', null, lab), h('b', null, val || '—'));
  function draw() {
    const x = ticketById(tid); if (!x) { if (m) m.close(); return; }
    const cur = courierOf(x); const loc = cur && lastLoc(cur.id); const cs = couriers(); const cu = x.customer || {};
    const st = pkStatus(x); const total = ticketTotal(x); const paid = x.payments.reduce((a, p) => a + p.amountKurus, 0);
    const me = currentStaff(); const canTake = me && me.role === 'kurye' && (!x.courierId || x.courierId !== me.id);
    const hist = (getData().tickets || []).filter((q) => q.kind === 'paket' && q.id !== x.id && cu.phone && q.customer && q.customer.phone === cu.phone).length;
    const fz = (n) => { zoom = Math.max(70, Math.min(150, zoom + n)); body.style.fontSize = zoom + '%'; draw(); };
    body.style.fontSize = zoom + '%';
    body.replaceChildren(...[
      h('div', { class: 'pkd-top' }, h('span', { class: 'pkst st-' + st }, '● ' + PK[st]), h('span', { class: 'sp' }), h('span', { class: 'pkno' }, '#' + (x.tgo ? x.tgo.orderCode : x.no)), h('button', { class: 'btn sm', onclick: () => import('./printask.js').then((n) => n.askPrint(ticketById(tid))) }, '🖨 Yazdır')),
      sec('👤', 'Sipariş Bilgileri', h('span', { class: 'zm' }, h('button', { class: 'btn sm', onclick: () => editCustomer(tid, draw) }, '✏️ Düzenle'), h('small', null, 'YAZI BOYUTU'), h('button', { class: 'btn sm', onclick: () => fz(-10) }, '−'), h('b', null, zoom + '%'), h('button', { class: 'btn sm primary', onclick: () => fz(10) }, '+'))
        , h('div', { class: 'pkd-grid' },
          cell('SİPARİŞ KODU', (x.tgo ? x.tgo.orderCode : String(x.no)) + ' · ' + pkSource(x)), cell('MÜŞTERİ ADI', cu.name || x.name), cell('TELEFON', cu.phone || ''),
          cell('ADRES TARİFİ', cu.address || x.note || '', 'wide'), cell('TESLİMAT TİPİ', x.tgo && x.tgo.pickup ? 'Gel-Al' : 'Teslimat', 'dark'),
          cell('ÖDEME YÖNTEMİ', x.tgo ? (x.tgo.paymentType || 'Trendyol Online Ödeme') : (x.payments.length ? x.payments[0].methodName : (dueSum(x) > 0 ? 'Kapıda Ödeme' : '—'))),
          x.note ? cell('NOT', x.note, 'wide') : null)),
      h('div', { class: 'pkd-two' },
        sec('🍴', 'Siparişler', h('b', { class: 'or' }, tl(total)), ...x.lines.map((l) => h('div', { class: 'pkd-row' }, h('span', { class: 'q' }, l.qty + 'x'), h('span', { class: 'n' }, l.name, (l.options || []).length ? h('small', null, ' · ' + l.options.map((o) => o.choice).join(', ')) : null), h('b', null, tl((l.priceKurus + (l.extraKurus || 0)) * l.qty))))),
        sec('💳', 'Ödemeler', h('b', { class: 'gr' }, `${tl(paid)} / ${tl(total)}`), ...(x.payments.length ? x.payments.map((p) => h('div', { class: 'pkd-row ok' }, h('span', { class: 'q' }, '✓'), h('span', { class: 'n' }, p.methodName), h('b', null, tl(p.amountKurus)))) : [h('div', { class: 'hint' }, dueSum(x) > 0 ? `Kalan: ${tl(dueSum(x))} (teslimatta alınır)` : 'Ödeme yok')]))),
      sec('ℹ️', 'Diğer Bilgiler', null, h('div', { class: 'pkd-grid' }, cell('İŞLETME ADI', S().business), cell('ADRESİ', cu.address || '—'), cell('KURYE', cur ? cur.name : 'Atanmadı'), cell('SİPARİŞ TARİHİ', dateText(x.openedAt) + ' ' + timeText(x.openedAt)), cell('GEÇMİŞ SİPARİŞ ADEDİ', hist ? `Bu müşterinin ${hist + 1}. siparişi` : 'İlk sipariş'))),
      sec('🛵', 'Kurye', null, h('div', { class: 'chs' }, cs.map((c) => h('button', { class: 'ch' + (x.courierId === c.id ? ' on' : ''), disabled: !can2('kurye_ata'), onclick: () => { mutate((d) => { const k = d.tickets.find((q) => q.id === tid); k.courierId = c.id; }); logAct('Kurye atandı', `${x.name} → ${c.name}`); draw(); } }, c.name)), !cs.length ? h('small', { class: 'hint' }, 'Kurye rolünde çalışan yok.') : null),
        canTake ? h('button', { class: 'btn pkblue', onclick: () => { pkTake(tid); draw(); } }, 'Paketi Üzerime Al 🛵') : null,
        x.deliv !== 'teslim' && x.courierId && can2('siparis_teslim') ? h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: () => { setDeliv(tid, 'yolda', cur && cur.name); draw(); } }, '🛵 Yola çıktı') : null,
        loc ? h('div', null, h('div', { class: 'hint' }, `${cur.name} · ${agoText(loc.at)}`), mapFrame(loc.lat, loc.lng)) : null),
      cu.phone ? sec('🟢', 'WhatsApp ile Paylaş', h('a', { class: 'btn wa', target: '_blank', rel: 'noopener', href: 'https://wa.me/?text=' + encodeURIComponent(`${x.name}\n${cu.name || ''} ${cu.phone}\n${cu.address || ''}\n` + x.lines.map((l) => `${l.qty}x ${l.name}`).join('\n') + `\nToplam: ${tl(total)}`) }, 'Paylaş')) : null,
      isTgo(x) && !x.tgo.accepted && can2('paket_onay') ? h('button', { class: 'btn primary', style: { width: '100%' }, onclick: async () => { const r = await import('./tgo.js').then((n) => n.act({ action: 'accept', packageId: x.tgo.packageId })); if (r.ok) { mutate((k) => { k.tickets.find((q) => q.id === tid).tgo.accepted = true; }); draw(); } else toast('Kabul edilemedi: ' + r.error, 'err'); } }, '✓ Siparişi kabul et') : null,
      h('div', { class: 'pkd-foot' },
        x.deliv !== 'teslim' && can2('siparis_hazirla') && st !== 'yola' && st !== 'yolda' ? h('button', { class: 'btn pkgreen', onclick: async () => { await pkReady(tid); draw(); } }, 'Siparişler Hazır ✓') : null,
        x.deliv !== 'teslim' && (can2('siparis_iptal') || can2('paket_onay')) ? h('button', { class: 'btn pkred', onclick: () => pkCancel(tid, after) }, 'İptal ⊘') : null,
        x.deliv !== 'teslim' && can2('siparis_teslim') ? h('button', { class: 'btn pkor', onclick: () => { if (dueSum(x) > 0 && !can2('teslimatta_odeme')) { toast('Teslimatta ödeme alma yetkiniz yok.', 'err'); return; } pkDeliver(tid, after); } }, 'Teslim Edildi 🛵') : null)].filter(Boolean));
  }
  draw();
  m = openModal({ title: 'Sipariş Detayı', wide: true, body });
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
