// Müşteriler (Club ile ortak veri: customers, transactions, redemptions). POS'ta: telefon / üye no / QR ile bul → puan sayfası.
// QR: kamera (BarcodeDetector) veya USB/Bluetooth okuyucu (klavye gibi yazar, Enter ile biter). Puan değişimi Club kurallarıyla işlem kaydı birlikte yazılır.
import { h, tl, parseTL } from './util.js';
import { toast, openModal, confirmBox, field } from './ui.js';
import { cloudOn, cloudGet, cloudList, cloudQuery, cloudCommit, newDocId, cloudStaffInfo } from './cloud.js';
import { can2 } from './auth.js';

const QR_PREFIX = 'MUPTELA:';
const num = (n) => Number(n || 0).toLocaleString('tr-TR');
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const normReceipt = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const isVip = (c) => !!(c && c.membership && c.membership.until && new Date(c.membership.until) > new Date());
const mult = (c) => (isVip(c) ? c.membership.multiplier || 1 : 1);
const dt = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
const staffNow = () => { const s = cloudStaffInfo(); return { uid: (s && s.uid) || '', name: (s && s.name) || '', role: (s && s.role) || '' }; };
const errMsg = (e) => { const m = (e && e.message) || 'Hata'; return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.' : m; };
const audit = (action, detail, targetId) => { const s = staffNow(); return { type: 'set', path: 'auditLogs/' + newDocId(), data: { action, detail: String(detail).slice(0, 300), targetId: targetId || '', staffId: s.uid, staffName: s.name }, time: ['createdAt'] }; };
const TX = { earn: 'Alışveriş', redeem: 'Ödül', gift: 'Hediye', bonus: 'Bonus', adjust: 'Düzeltme' };

// "0532 123 45 67", "+90 532…", "532…" -> 05321234567
export function phoneNorm(s) {
  let t = String(s || '').replace(/[\s()\-.]/g, '');
  if (t.startsWith('+90')) t = '0' + t.slice(3); else if (t.startsWith('90') && t.length === 12) t = '0' + t.slice(2); else if (/^5\d{9}$/.test(t)) t = '0' + t;
  return t;
}

const S = { view: 'find', term: '', msg: '', list: null, cust: null, ctx: null, busy: false, all: null, allAt: 0 };
let root = null; let inputEl = null;

async function allCustomers() { if (S.all && Date.now() - S.allAt < 60000) return S.all; S.all = await cloudList('customers'); S.allAt = Date.now(); return S.all; }
async function byField(f, v) { const r = await cloudQuery('customers', [[f, 'EQUAL', v]]); return r[0] || null; }

export async function findCustomer(raw) {
  const t = String(raw || '').trim(); if (!t) return { none: true };
  if (t.toUpperCase().startsWith(QR_PREFIX)) { const c = await cloudGet('customers/' + t.slice(QR_PREFIX.length).trim()); return c ? { one: c } : { none: true }; }
  const tries = [['memberNo', t.toUpperCase()], ['phone', phoneNorm(t)], ['email', t.toLowerCase()]];
  const seen = new Set();
  for (const [f, v] of tries) { if (seen.has(f + v)) continue; seen.add(f + v); const c = await byField(f, v); if (c) return { one: c }; }
  const q = t.toLocaleLowerCase('tr-TR'); const digits = t.replace(/\D/g, '');
  const rows = (await allCustomers()).filter((c) => [c.name, c.memberNo, c.email].some((x) => String(x || '').toLocaleLowerCase('tr-TR').includes(q)) || (digits.length >= 4 && String(c.phone || '').replace(/\D/g, '').includes(digits)));
  return rows.length === 1 ? { one: rows[0] } : rows.length ? { many: rows.slice(0, 30) } : { none: true };
}

async function openCust(id) {
  S.busy = true; S.msg = ''; paint();
  try {
    const [c, txs, pend, st] = await Promise.all([cloudGet('customers/' + id), cloudQuery('transactions', [['customerId', 'EQUAL', id]]), cloudQuery('redemptions', [['customerId', 'EQUAL', id], ['status', 'EQUAL', 'bekliyor']]), cloudGet('settings/main').catch(() => null)]);
    if (!c) { S.msg = 'Üye bulunamadı.'; S.view = 'find'; } else { S.cust = c; S.ctx = { txs: txs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 10), pend, pointsPerTL: (st && st.pointsPerTL) || 1 }; S.view = 'cust'; }
  } catch (e) { S.msg = errMsg(e); }
  S.busy = false; paint();
}

async function doFind(raw) {
  const t = String(raw || '').trim(); if (!t || S.busy) return;
  S.busy = true; S.msg = ''; S.list = null; paint();
  try { const r = await findCustomer(t); S.busy = false;
    if (r.one) { S.term = ''; return openCust(r.one.id); }
    if (r.many) S.list = r.many; else S.msg = 'Bu bilgiyle üye bulunamadı.';
  } catch (e) { S.msg = errMsg(e); }
  S.busy = false; paint();
}

// ---- kamera ----
function cameraModal() {
  if (!('BarcodeDetector' in window)) { toast('Bu cihazda kamera ile QR okuma yok. USB/Bluetooth okuyucu kullanın veya telefon / üye no yazın.', 'err'); return; }
  const video = h('video', { autoplay: true, playsinline: true, muted: true, style: { width: '100%', borderRadius: '10px', background: '#000' } });
  let stream = null; let stopped = false; let mo;
  const stop = () => { stopped = true; if (stream) stream.getTracks().forEach((t) => t.stop()); };
  mo = openModal({ title: 'Müşteri QR kodunu okutun', body: h('div', null, video, h('p', { class: 'hint' }, 'Müşterinin telefonundaki üyelik QR kodunu kameraya tutun.')), footer: [h('button', { class: 'btn ghost', onclick: () => { stop(); mo.close(); } }, 'Kapat')], onClose: stop });
  (async () => {
    try {
      const det = new window.BarcodeDetector({ formats: ['qr_code'] });
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } }); video.srcObject = stream;
      const tick = async () => { if (stopped) return; try { const r = await det.detect(video); const v = r && r[0] && r[0].rawValue; if (v && v.startsWith(QR_PREFIX)) { stop(); mo.close(); doFind(v); return; } } catch (e) { /* kare okunamadı */ } setTimeout(tick, 250); };
      tick();
    } catch (e) { stop(); mo.close(); toast('Kamera açılamadı: izin verin ya da okuyucu kullanın.', 'err'); }
  })();
}

// ---- işlemler ----
async function run(ops, ok, id) { try { await cloudCommit(ops); toast(ok); S.all = null; await openCust(id); return true; } catch (e) { toast(errMsg(e), 'err'); return false; } }
const baseTx = (c) => { const s = staffNow(); return { customerId: c.id, customerName: c.name || '', staffId: s.uid, staffName: s.name }; };

async function earn(c, amountStr, receiptStr, pointsPerTL) {
  const kurus = parseTL(amountStr); const rn = normReceipt(receiptStr);
  if (!Number.isFinite(kurus) || kurus <= 0 || kurus > 1000000) return toast('Tutarı doğru yazın (en fazla 10.000 ₺).', 'err');
  if (rn.length < 3) return toast('Fiş numarasını yazın (en az 3 karakter).', 'err');
  const pts = Math.floor((kurus * pointsPerTL * mult(c)) / 100 + 1e-9); if (pts < 1) return toast('Bu tutar puan kazandırmıyor.', 'err');
  const key = todayStr().replace(/-/g, '') + '_' + rn;
  const ok = await run([{ type: 'set', path: 'transactions/' + key, data: { ...baseTx(c), type: 'earn', receiptKey: key, receiptNo: rn, amountKurus: kurus, points: pts, multiplier: mult(c) }, time: ['createdAt'] },
    { type: 'update', path: 'customers/' + c.id, data: { lastTxId: key }, time: ['lastVisit'], inc: { points: pts, totalSpentKurus: kurus } },
    audit('puan_ekle', `${c.memberNo} · ${tl(kurus)} · +${pts} puan · fiş ${rn}`, c.id)], `+${pts} puan eklendi.`, c.id);
  return ok;
}
async function adjust(c, deltaStr, reason) {
  const d = parseInt(String(deltaStr).replace(/\s/g, '').replace('+', ''), 10);
  if (!Number.isInteger(d) || d === 0 || Math.abs(d) > 100000) return toast('Puan farkını tam sayı yazın (örn. 50 ya da -30).', 'err');
  if ((c.points || 0) + d < 0) return toast('Bu işlem puanı sıfırın altına düşürür.', 'err');
  if (String(reason).trim().length < 3) return toast('Nedenini yazın (en az 3 karakter).', 'err');
  if (!(await confirmBox(`${c.name}: ${num(c.points)} → ${num((c.points || 0) + d)} puan olacak. Onaylıyor musunuz?`, { okText: 'Onayla' }))) return;
  const id = newDocId();
  await run([{ type: 'set', path: 'transactions/' + id, data: { ...baseTx(c), type: 'adjust', points: d, amountKurus: 0, note: String(reason).trim().slice(0, 120) }, time: ['createdAt'] },
    { type: 'update', path: 'customers/' + c.id, data: { lastTxId: id }, inc: { points: d } },
    audit('puan_duzelt', `${c.memberNo} · ${d > 0 ? '+' : ''}${d} puan · ${String(reason).trim()}`, c.id)], 'Puan güncellendi.', c.id);
}
async function approve(c, r) {
  if ((r.pointsCost || 0) > (c.points || 0)) return toast('Müşterinin puanı bu ödül için yetersiz.', 'err');
  if (!(await confirmBox(`${r.title}${r.pointsCost ? ` · -${num(r.pointsCost)} puan` : ''} onaylansın mı?`, { okText: 'Onayla' }))) return;
  const id = newDocId(); const s = staffNow(); const ops = [{ type: 'set', path: 'transactions/' + id, data: { ...baseTx(c), type: r.type === 'dogum_gunu' ? 'gift' : 'redeem', redemptionId: r.id, note: r.title, amountKurus: 0, points: r.pointsCost > 0 ? -r.pointsCost : 0 }, time: ['createdAt'] }];
  if (r.pointsCost > 0) ops.push({ type: 'update', path: 'customers/' + c.id, data: { lastTxId: id }, time: ['lastVisit'], inc: { points: -r.pointsCost } });
  ops.push({ type: 'update', path: 'redemptions/' + r.id, data: { status: 'onaylandi', approvedBy: s.uid, approvedByName: s.name }, time: ['approvedAt'] }, audit('odul_onay', `${c.memberNo} · ${r.title} · -${r.pointsCost || 0} puan`, c.id));
  await run(ops, 'Ödül onaylandı.', c.id);
}

// ---- ekran ----
function viewFind() {
  inputEl = h('input', { class: 'inp', placeholder: 'Telefon, üye no, ad veya QR…', autocomplete: 'off', style: { fontSize: '18px' }, value: S.term });
  inputEl.addEventListener('input', () => { S.term = inputEl.value; const p = phoneNorm(inputEl.value); if (/^05\d{9}$/.test(p) && /^[\d\s()+\-.]+$/.test(inputEl.value)) doFind(inputEl.value); });
  inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doFind(inputEl.value); } });
  setTimeout(() => { if (inputEl && inputEl.isConnected && !document.querySelector('.modal-bg')) inputEl.focus(); }, 30);
  return h('div', null,
    h('p', { class: 'hint' }, 'Müşterinin telefon numarasını yazın (11 hane tamamlanınca otomatik açılır), üye numarasını ya da adını yazın. QR için okuyucuyu bu kutu seçiliyken tutun veya "Kamerayla oku" düğmesine basın.'),
    h('div', { class: 'tools' }, inputEl, h('button', { class: 'btn primary', onclick: () => doFind(inputEl.value) }, 'Bul'), h('button', { class: 'btn', onclick: cameraModal }, 'Kamerayla oku')),
    S.busy ? h('div', { class: 'hint' }, 'Aranıyor…') : null,
    S.msg ? h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, S.msg)) : null,
    S.list ? S.list.map((c) => h('div', { class: 'card', style: { marginBottom: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', cursor: 'pointer' }, onclick: () => openCust(c.id) }, h('div', null, h('b', null, c.name), h('div', { class: 'hint', style: { margin: 0 } }, `${c.memberNo || ''} · ${c.phone || ''}`)), h('b', null, num(c.points) + ' puan'))) : null);
}

function viewCust() {
  const c = S.cust; const { txs, pend, pointsPerTL } = S.ctx; const isAdmin = staffNow().role === 'admin'; const vip = isVip(c);
  const stat = (v, l) => h('div', { class: 'stat', style: { background: '#3a5a8c' } }, h('b', { style: { fontSize: '22px' } }, v), h('small', null, l));
  const aD = h('input', { class: 'inp', inputmode: 'numeric', placeholder: '+50 veya -30' }); const aR = h('input', { class: 'inp', placeholder: 'Örn. hatalı fiş girişi düzeltmesi' });
  const eA = h('input', { class: 'inp', inputmode: 'decimal', placeholder: '187,50' }); const eR = h('input', { class: 'inp', placeholder: 'Kasa fişindeki numara' }); const eP = h('small', { style: { color: 'var(--mut)' } }, '');
  eA.addEventListener('input', () => { const k = parseTL(eA.value); const p = Number.isFinite(k) && k > 0 ? Math.floor((k * pointsPerTL * mult(c)) / 100 + 1e-9) : 0; eP.textContent = p ? `Kazanacağı puan: ${num(p)}${vip ? ' (VIP çarpanı dahil)' : ''}` : ''; });
  const quick = (d) => h('button', { class: 'btn sm', type: 'button', onclick: () => { aD.value = d > 0 ? '+' + d : String(d); aR.focus(); } }, (d > 0 ? '+' : '') + d);
  return h('div', null,
    h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => { S.view = 'find'; S.cust = null; paint(); } }, '‹ Başka müşteri')),
    h('div', { class: 'card' }, h('div', { style: { display: 'flex', justifyContent: 'space-between' } }, h('div', null, h('h2', { style: { margin: 0 } }, c.name || ''), h('div', { class: 'hint', style: { margin: 0 } }, `${c.memberNo || ''} · ${c.phone || ''}${c.email ? ' · ' + c.email : ''}`)), vip ? h('span', { class: 'tag' }, 'VIP') : null),
      h('div', { class: 'stats' }, stat(num(c.points), 'Puan'), stat(tl(c.totalSpentKurus), 'Toplam harcama')), vip ? h('small', null, `${c.membership.planName || ''} · ${dt(c.membership.until).slice(0, 10)} tarihine kadar`) : null),
    pend.length ? h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Onay bekleyen ödüller'), pend.map((r) => h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '6px 0' } }, h('div', null, h('b', null, r.title), h('div', { class: 'hint', style: { margin: 0 } }, `${r.pointsCost ? num(r.pointsCost) + ' puan' : 'Hediye'}${r.pointsCost > c.points ? ' · puan yetersiz' : ''}`)), h('button', { class: 'btn sm primary', disabled: r.pointsCost > c.points, onclick: () => approve(c, r) }, 'Onayla')))) : null,
    isAdmin ? h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Puanı düzenle'), h('p', { class: 'hint' }, 'Artırmak için 50, azaltmak için -30 yazın. Her düzeltme nedeniyle birlikte kayda geçer.'),
      h('div', { class: 'tools' }, [-100, -50, -10, 10, 50, 100].map(quick)), h('div', { class: 'two' }, field('Puan farkı', aD), field('Neden', aR)), h('button', { class: 'btn primary', onclick: () => adjust(c, aD.value, aR.value) }, 'Puanı güncelle')) : null,
    h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Alışveriş puanı ekle'), h('div', { class: 'two' }, field('Fiş tutarı (₺)', eA), field('Fiş / adisyon numarası', eR, 'Aynı fiş numarası aynı gün ikinci kez işlenemez.')), eP, h('div', null, h('button', { class: 'btn primary', onclick: () => earn(c, eA.value, eR.value, pointsPerTL) }, 'Puanı ekle'))),
    h('div', { style: { marginTop: '12px' } }, h('b', null, 'Son işlemler'), txs.length ? txs.map((t) => h('div', { class: 'card', style: { margin: '6px 0', display: 'flex', justifyContent: 'space-between' } }, h('div', null, h('b', null, (TX[t.type] || t.type) + (t.note ? ' · ' + t.note : '')), h('div', { class: 'hint', style: { margin: 0 } }, `${dt(t.createdAt)}${t.amountKurus ? ' · ' + tl(t.amountKurus) : ''} · ${t.staffName || ''}`)), t.points ? h('b', { style: { color: t.points > 0 ? '#2f7d4f' : '#b3402a' } }, (t.points > 0 ? '+' : '') + num(t.points)) : null)) : h('div', { class: 'hint' }, 'Henüz işlem yok.')));
}

function paint() {
  if (!root) return;
  const body = !cloudOn() ? h('div', { class: 'hint' }, 'Müşteri işlemleri için Müptela Club bağlantısı gerekir.') : S.view === 'cust' && S.cust ? viewCust() : viewFind();
  root.replaceChildren(h('h2', { style: { margin: '0 0 8px' } }, 'Müşteriler'), body);
}
export function renderMusteri() {
  if (!can2('musteri')) return h('div', { class: 'main' }, h('div', { class: 'hint' }, 'Bu bölüme erişim yetkiniz yok.'));
  const fresh = !root || !root.isConnected;
  if (!root) root = h('div', { class: 'main' });
  if (fresh) { S.view = 'find'; S.cust = null; S.msg = ''; S.list = null; S.term = ''; paint(); }
  return root;
}
