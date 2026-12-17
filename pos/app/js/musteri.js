// Müşteriler (Club ile ortak veri: customers, transactions, redemptions). POS'ta: telefon / üye no / QR ile bul → puan sayfası.
// QR: kamera (BarcodeDetector) veya USB/Bluetooth okuyucu (klavye gibi yazar, Enter ile biter). Puan değişimi Club kurallarıyla işlem kaydı birlikte yazılır.
import { h, tl, parseTL } from './util.js';
import { toast, openModal, confirmBox, field } from './ui.js';
import { cloudOn, cloudFn, cloudGet, cloudList, cloudQuery, cloudCommit, newDocId, cloudStaffInfo } from './cloud.js';
import { can2 } from './auth.js';
import { viewMembers, viewReport, viewAyar, viewLogs, custAdminCards, resetAyar } from './sadakat.js';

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

async function allCustomers() { if (S.all && Date.now() - S.allAt < 60000) return S.all; const l = await cloudList('customers'); S.all = l; S.allAt = Date.now(); return l; }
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
    const [c, txs, pend, st, packs, rewards] = await Promise.all([cloudGet('customers/' + id), cloudQuery('transactions', [['customerId', 'EQUAL', id]]), cloudQuery('redemptions', [['customerId', 'EQUAL', id], ['status', 'EQUAL', 'bekliyor']]), cloudGet('settings/main').catch(() => null), cloudQuery('rewardPacks', [['customerId', 'EQUAL', id]]).catch(() => []), cloudList('rewards').catch(() => [])]);
    if (!c) { S.msg = 'Üye bulunamadı.'; S.view = 'find'; } else { S.cust = c; S.ctx = { txs: txs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, 10), pend, packs: packs.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))), rewards, pointsPerTL: (st && st.pointsPerTL) || 1 }; S.view = 'cust'; }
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
  const rw = (S.ctx.rewards || []).find((x) => x.id === r.rewardId);
  if (rw && rw.pack === true) {
    if (!(await confirmBox(`${r.title}${r.pointsCost ? ` · -${num(r.pointsCost)} puan` : ''} onaylansın mı? (${rw.totalUses || 1} ${rw.unit || 'hak'} cüzdana eklenir)`, { okText: 'Onayla' }))) return;
    return callPack('odulSatinAl', { customerId: c.id, rewardId: r.rewardId, redemptionId: r.id }, 'Ödül onaylandı, cüzdana eklendi.', c.id);
  }
  if (!(await confirmBox(`${r.title}${r.pointsCost ? ` · -${num(r.pointsCost)} puan` : ''} onaylansın mı?`, { okText: 'Onayla' }))) return;
  const id = newDocId(); const s = staffNow(); const ops = [{ type: 'set', path: 'transactions/' + id, data: { ...baseTx(c), type: r.type === 'dogum_gunu' ? 'gift' : 'redeem', redemptionId: r.id, note: r.title, amountKurus: 0, points: r.pointsCost > 0 ? -r.pointsCost : 0 }, time: ['createdAt'] }];
  if (r.pointsCost > 0) ops.push({ type: 'update', path: 'customers/' + c.id, data: { lastTxId: id }, time: ['lastVisit'], inc: { points: -r.pointsCost } });
  ops.push({ type: 'update', path: 'redemptions/' + r.id, data: { status: 'onaylandi', approvedBy: s.uid, approvedByName: s.name }, time: ['approvedAt'] }, audit('odul_onay', `${c.memberNo} · ${r.title} · -${r.pointsCost || 0} puan`, c.id));
  await run(ops, 'Ödül onaylandı.', c.id);
}


// ---- ödül paketleri (sunucu doğrular; çift tıklama / eşzamanlı kullanım güvenli) ----
const opIds = new Map(); // anahtar -> başarısız denemede aynı işlem kimliği (tekrar basınca çift işlem olmaz)
const opFor = (k) => { if (!opIds.has(k)) opIds.set(k, 'o' + newDocId()); return opIds.get(k); };
let packBusy = false;
async function callPack(fn, data, ok, id, opKey) {
  if (packBusy) return false; packBusy = true;
  try { const r = await cloudFn(fn, data); if (opKey) opIds.delete(opKey); toast(ok); S.all = null; packBusy = false; await openCust(id); return r; }
  catch (e) { packBusy = false; toast(errMsg(e), 'err'); return false; }
}
const packQty = {};
function walletCard(c) {
  const { packs, rewards } = S.ctx; const today = todayStr(); const vip = isVip(c);
  const active = packs.filter((p) => p.status === 'aktif'); const past = packs.filter((p) => p.status !== 'aktif');
  const packCard = (p) => {
    const total = p.totalUses || 1; const unit = p.unit || 'hak'; const exp = p.expiresAt && String(p.expiresAt) < today; const usable = p.status === 'aktif' && !exp;
    const q = packQty[p.id] = Math.min(Math.max(packQty[p.id] || 1, 1), Math.max(p.remaining || 1, 1));
    const qi = h('input', { class: 'inp', inputmode: 'numeric', value: String(q), style: { width: '64px', textAlign: 'center' } });
    const set = (v) => { const n = Math.min(Math.max(parseInt(v, 10) || 1, 1), p.remaining || 1); packQty[p.id] = n; qi.value = String(n); };
    qi.addEventListener('change', () => set(qi.value));
    return h('div', { class: 'card', style: { margin: '8px 0', opacity: usable ? 1 : 0.7 } },
      h('div', { style: { display: 'flex', justifyContent: 'space-between', gap: '8px' } }, h('div', null, h('b', null, p.title), h('div', { class: 'hint', style: { margin: 0 } }, `${dt(p.createdAt).slice(0, 10)} · ${p.usedCount || 0}/${total} ${unit} kullanıldı${p.expiresAt ? ' · son ' + p.expiresAt.split('-').reverse().join('.') : ''}${p.terms ? ' · ' + p.terms : ''}`)),
        h('div', { style: { textAlign: 'right' } }, h('b', { style: { fontSize: '24px' } }, String(p.remaining)), h('div', { class: 'hint', style: { margin: 0 } }, `/ ${total} ${unit} kaldı`))),
      h('div', { style: { height: '6px', background: '#eee', borderRadius: '9px', margin: '6px 0', overflow: 'hidden' } }, h('div', { style: { height: '100%', width: Math.round(((p.usedCount || 0) / total) * 100) + '%', background: '#3a5a8c' } })),
      h('div', { class: 'tools' },
        usable ? [h('button', { class: 'btn sm', onclick: () => set(qi.value - 1 + 0) }, '−'), qi, h('button', { class: 'btn sm', onclick: () => set(Number(qi.value) + 1) }, '+'), p.remaining > 1 ? h('button', { class: 'btn sm', onclick: () => set(p.remaining) }, 'Hepsi') : null,
          h('button', { class: 'btn primary', onclick: async (ev) => { const n = parseInt(qi.value, 10) || 1; if (n < 1 || n > p.remaining) return toast(`Adet 1 ile ${p.remaining} arasında olmalı.`, 'err');
            if (!(await confirmBox(`${p.title}: ${n} ${unit} kullanılsın mı? Kalan ${p.remaining - n} olacak.`, { okText: 'Kullan' }))) return; ev.target.disabled = true;
            const ok = await callPack('odulKullan', { packId: p.id, qty: n, opId: opFor(p.id + ':' + n) }, `${n} ${unit} kullanıldı. Kalan ${p.remaining - n}.`, c.id, p.id + ':' + n); if (!ok) ev.target.disabled = false; packQty[p.id] = 1; } }, 'Kullan')]
          : h('span', { class: 'tag' }, p.status === 'tamamlandi' ? 'Tamamlandı' : exp ? 'Süresi doldu' : 'Pasif'),
        h('button', { class: 'btn sm', onclick: () => histModal(p) }, 'Kullanım geçmişi')));
  };
  const catalog = (rewards || []).filter((r) => r.pack === true && r.active === true && (!r.expiresAt || String(r.expiresAt) >= today)).sort((a, b) => a.pointsCost - b.pointsCost);
  return h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Ödül cüzdanı'),
    h('div', { class: 'hint' }, `${active.length} aktif ödül · ${active.reduce((a, p) => a + (p.remaining || 0), 0)} kullanılabilir hak · ${past.length} biten`),
    active.length ? active.map(packCard) : h('div', { class: 'hint' }, 'Aktif ödül yok.'),
    past.length ? h('details', null, h('summary', null, 'Tamamlanan / biten ödüller'), past.map(packCard)) : null,
    h('details', { open: !active.length }, h('summary', null, 'Puanla ödül ver (kasa onayı)'),
      catalog.length ? catalog.map((r) => { const lock = r.vipOnly && !vip; const short = (c.points || 0) < r.pointsCost;
        return h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '6px 0' } }, h('div', null, h('b', null, r.title), h('div', { class: 'hint', style: { margin: 0 } }, `${num(r.pointsCost)} puan · ${r.totalUses || 1} ${r.unit || 'hak'}${r.vipOnly ? ' · VIP' : ''}${lock ? ' · VIP gerekir' : short ? ' · puan yetersiz' : ''}`)),
          h('button', { class: 'btn sm primary', disabled: lock || short, onclick: async (ev) => { if (!(await confirmBox(`${r.title} için ${num(r.pointsCost)} puan düşülsün mü? (${num(c.points)} → ${num(c.points - r.pointsCost)})`, { okText: 'Onayla' }))) return; ev.target.disabled = true;
            const ok = await callPack('odulSatinAl', { customerId: c.id, rewardId: r.id, opId: opFor('buy:' + c.id + ':' + r.id) }, 'Ödül cüzdana eklendi.', c.id, 'buy:' + c.id + ':' + r.id); if (!ok) ev.target.disabled = false; } }, 'Ver')); }) : h('div', { class: 'hint' }, 'Katalogda paket ödülü yok.')));
}
async function histModal(p) {
  const body = h('div', null, h('div', { class: 'hint' }, 'Yükleniyor…')); const mo = openModal({ title: `${p.title} — kullanım geçmişi`, body, footer: [h('button', { class: 'btn', onclick: () => mo.close() }, 'Kapat')] });
  try { const u = (await cloudList(`rewardPacks/${p.id}/uses`)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    body.replaceChildren(h('div', { class: 'hint' }, `Alım: ${dt(p.createdAt)} · ${p.staffName || ''} onayladı`), ...(u.length ? u.map((x) => h('div', { class: 'card', style: { margin: '6px 0', display: 'flex', justifyContent: 'space-between' } }, h('div', null, h('b', null, `${x.qty} ${p.unit || 'hak'}`), h('div', { class: 'hint', style: { margin: 0 } }, `${dt(x.createdAt)} · ${x.staffName || ''} onayladı`)), h('span', null, `kalan ${x.remainingAfter}`))) : [h('div', { class: 'hint' }, 'Henüz kullanım yok.')]));
  } catch (e) { body.replaceChildren(h('div', { style: { color: '#b3402a' } }, errMsg(e))); }
}

// ---- yönetici: ödül kataloğu + rapor ----
const canAdmin = () => ['admin', 'manager'].includes(staffNow().role);
function rewardModal(r) {
  const f = { title: r.title || '', cost: r.pointsCost || '', uses: r.totalUses || 1, unit: r.unit || 'hak', money: r.costKurus ? (r.costKurus / 100).toFixed(2).replace('.', ',') : '', ver: r.costVerified === true, terms: r.terms || '', exp: r.expiresAt || '', vip: r.vipOnly === true, act: r.active !== false };
  const inp = (k, o = {}) => h('input', { class: 'inp', value: String(f[k]), ...o, oninput: (e) => { f[k] = e.target.value; } });
  const chk = (k, t) => h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, h('input', { type: 'checkbox', checked: !!f[k], onchange: (e) => { f[k] = e.target.checked; } }), t);
  const mo = openModal({ title: r.id ? 'Ödülü düzenle' : 'Yeni ödül', body: h('div', null,
    h('div', { class: 'two' }, field('Ödül adı', inp('title', { maxlength: 60 })), field('Gerekli puan', inp('cost', { inputmode: 'numeric' }))),
    h('div', { class: 'two' }, field('Toplam kullanım hakkı', inp('uses', { inputmode: 'numeric' })), field('Birim (hak / set)', inp('unit', { maxlength: 10 }))),
    h('div', { class: 'two' }, field('Ürün maliyeti (₺, tüm paket)', inp('money', { inputmode: 'decimal', placeholder: '0,00' })), field('Son kullanım tarihi (isteğe bağlı)', h('input', { type: 'date', class: 'inp', value: f.exp, onchange: (e) => { f.exp = e.target.value; } }))),
    field('Kullanım şartları', inp('terms', { maxlength: 300 })), chk('ver', 'Maliyet doğrulandı (faturadan / reçeteden); işaretli değilse "tahmini" sayılır'), chk('vip', 'Yalnızca VIP üyeler'), chk('act', 'Aktif (yeni kazanıma açık)'),
    h('p', { class: 'hint' }, 'Puan / maliyet değişikliği geçmişte kazanılmış paketlere uygulanmaz.')),
  footer: [h('button', { class: 'btn ghost', onclick: () => mo.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async () => {
    const cost = parseInt(f.cost, 10); const uses = parseInt(f.uses, 10); const money = f.money ? parseTL(f.money) : 0;
    if (f.title.trim().length < 2) return toast('Ödül adını yazın.', 'err'); if (!Number.isInteger(cost) || cost < 0 || cost > 1000000) return toast('Gerekli puanı sayı yazın.', 'err');
    if (!Number.isInteger(uses) || uses < 1 || uses > 1000) return toast('Kullanım hakkı 1 veya daha büyük olmalı.', 'err'); if (!Number.isFinite(money) || money < 0) return toast('Maliyeti sayı yazın.', 'err');
    const id = r.id || 'o_' + newDocId(); const data = { title: f.title.trim().slice(0, 60), pointsCost: cost, totalUses: uses, unit: f.unit.trim() || 'hak', costKurus: money, costVerified: !!f.ver && money > 0, terms: f.terms.trim().slice(0, 300), expiresAt: f.exp || null, vipOnly: f.vip, active: f.act, pack: true, description: r.description || `${uses} ${f.unit.trim() || 'hak'}.` };
    try { await cloudCommit([{ type: 'set', path: 'rewards/' + id, data, merge: true, time: ['updatedAt'] }, audit('odul_tanim', `${data.title} · ${cost} puan · ${uses} hak · ${data.active ? 'aktif' : 'pasif'}`, id)]); mo.close(); toast('Kaydedildi.'); S.view = 'katalog'; viewKatalogLoad(); } catch (e) { toast(errMsg(e), 'err'); } } }, 'Kaydet')] });
}
let K = { rows: null, rep: null, err: '' };
async function viewKatalogLoad() { try { K.rows = await cloudList('rewards'); K.err = ''; } catch (e) { K.err = errMsg(e); } paint(); }
async function loadReport(from, to) { K.rep = 'yukleniyor'; paint(); try { K.rep = await cloudFn('odulRapor', { from, to }); } catch (e) { K.rep = null; toast(errMsg(e), 'err'); } paint(); }
function viewKatalog() {
  if (!K.rows && !K.err) viewKatalogLoad();
  const rows = (K.rows || []).slice().sort((a, b) => (b.active !== false) - (a.active !== false) || (a.pointsCost || 0) - (b.pointsCost || 0));
  const ym = todayStr().slice(0, 7); const from = h('input', { type: 'date', class: 'inp', value: ym + '-01' }); const to = h('input', { type: 'date', class: 'inp', value: todayStr() });
  const rep = K.rep && K.rep !== 'yukleniyor' ? K.rep : null; const t = rep && rep.toplam;
  return h('div', null, h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => { S.view = 'find'; paint(); } }, '‹ Geri'), h('button', { class: 'btn primary', onclick: () => rewardModal({}) }, '+ Yeni ödül'),
    h('button', { class: 'btn', onclick: async () => { if (!(await confirmBox('Yeni ödül listesi (Türk Kahvesi Fincan, Filtre Kahve, Big Cup Waffle, 10 Çay Hediye, Dilim Tatlı + Çay, VIP Türk Kahvesi) eklensin ve yaş pasta / VIP pasta ödülleri yeni kazanıma kapatılsın mı? Geçmişte kazanılanlar etkilenmez.', { okText: 'Yükle' }))) return;
      try { const r = await cloudFn('odulKatalog', { op: 'yukle' }); toast(`Katalog yüklendi.${r.kapatildi && r.kapatildi.length ? ' Kapatılan: ' + r.kapatildi.join(', ') : ''}`); viewKatalogLoad(); } catch (e) { toast(errMsg(e), 'err'); } } }, 'Yeni ödül listesini yükle')),
    rows.some((r) => !r.pack) ? h('button', { class: 'btn danger', onclick: async () => { const eski = (K.rows || []).filter((r) => !r.pack); if (!eski.length) return;
      if (!(await confirmBox(`Eski tip ${eski.length} ödül kalıcı silinsin mi? (${eski.map((r) => r.title).join(', ')}) Yeni paket ödülleri etkilenmez.`, { okText: 'Sil' }))) return;
      try { await cloudCommit([...eski.map((r) => ({ type: 'delete', path: 'rewards/' + r.id })), audit('odul_tanim', `Eski ödüller silindi: ${eski.map((r) => r.title).join(', ').slice(0, 200)}`, '')]); toast('Eski ödüller silindi.'); viewKatalogLoad(); } catch (e) { toast(errMsg(e), 'err'); } } }, 'Eski ödülleri kaldır') : null,
    K.err ? h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, K.err)) : null, !K.rows && !K.err ? h('div', { class: 'hint' }, 'Yükleniyor…') : null,
    rows.map((r) => h('div', { class: 'card', style: { margin: '6px 0', display: 'flex', justifyContent: 'space-between', alignItems: 'center', opacity: r.active === false ? 0.6 : 1 } },
      h('div', null, h('b', null, r.title), h('div', { class: 'hint', style: { margin: 0 } }, `${num(r.pointsCost)} puan · ${r.pack ? (r.totalUses || 1) + ' ' + (r.unit || 'hak') : 'eski tip (tek kullanım)'}${r.vipOnly ? ' · VIP' : ''} · ${r.active === false ? 'pasif' : 'aktif'} · maliyet: ${r.costKurus ? tl(r.costKurus) + (r.costVerified ? ' (doğrulanmış)' : ' (tahmini)') : 'eksik'}${r.expiresAt ? ' · son ' + r.expiresAt : ''}`)),
        r.pack ? h('button', { class: 'btn sm', onclick: () => rewardModal(r) }, 'Düzenle') : h('span', { class: 'tag' }, 'eski ödül'))),
    h('div', { class: 'card', style: { marginTop: '12px' } }, h('b', null, 'Ödül raporu'), h('div', { class: 'tools' }, from, to, h('button', { class: 'btn primary', onclick: () => loadReport(from.value, to.value) }, 'Raporu getir')),
      K.rep === 'yukleniyor' ? h('div', { class: 'hint' }, 'Hesaplanıyor…') : null,
      rep ? h('div', null, h('div', { class: 'hint' }, `Kazanılan ödül: ${t.kazanilan} · Kullanılan hak: ${t.kullanilanHak} · En çok seçilen: ${rep.enCokSecilen || '-'}`),
        h('div', { class: 'hint' }, `Doğrulanmış maliyet: ${tl(t.maliyetDogrulanmis)} · Tahmini maliyet: ${tl(t.maliyetTahmini)}${t.maliyetEksikPaket ? ` · Maliyeti girilmemiş paket: ${t.maliyetEksikPaket}` : ''}`),
        h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ödül', 'Kazanılan', 'Kullanılan hak', 'Tamamlanan', 'Maliyet (doğr. / tahm.)', 'Tekrar alışveriş yapan'].map((x) => h('th', null, x)))),
          h('tbody', null, rep.rows.map((r) => h('tr', null, h('td', null, r.title), h('td', null, String(r.kazanilan)), h('td', null, `${r.kullanilanHak}/${r.toplamHak}`), h('td', null, String(r.tamamlanan)), h('td', null, `${tl(r.maliyetDogrulanmis)} / ${tl(r.maliyetTahmini)}${r.maliyetEksik ? ' · ' + r.maliyetEksik + ' eksik' : ''}`), h('td', null, `${r.tekrarAlisveris}/${r.musteri}`)))))) : null));
}

// ---- ekran ----
function viewMembersPage() {
  if (!S.all) { if (!S.loadingAll) { S.loadingAll = true; allCustomers().catch((e) => { S.msg = errMsg(e); S.all = []; }).finally(() => { S.loadingAll = false; paint(); }); } return h('div', { class: 'hint' }, 'Yükleniyor…'); }
  return viewMembers(S.all, openCust, paint);
}
function viewFind() {
  inputEl = h('input', { class: 'inp', placeholder: 'Telefon, üye no, ad veya QR…', autocomplete: 'off', style: { fontSize: '18px' }, value: S.term });
  inputEl.addEventListener('input', () => { S.term = inputEl.value; const p = phoneNorm(inputEl.value); if (/^05\d{9}$/.test(p) && /^[\d\s()+\-.]+$/.test(inputEl.value)) doFind(inputEl.value); });
  inputEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); doFind(inputEl.value); } });
  setTimeout(() => { if (inputEl && inputEl.isConnected && !document.querySelector('.modal-bg')) inputEl.focus(); }, 30);
  return h('div', null,
    h('p', { class: 'hint' }, 'Müşterinin telefon numarasını yazın (11 hane tamamlanınca otomatik açılır), üye numarasını ya da adını yazın. QR için okuyucuyu bu kutu seçiliyken tutun veya "Kamerayla oku" düğmesine basın.'),
    h('div', { class: 'tools' }, inputEl, h('button', { class: 'btn primary', onclick: () => doFind(inputEl.value) }, 'Bul'), h('button', { class: 'btn', onclick: cameraModal }, 'Kamerayla oku'), canAdmin() ? h('button', { class: 'btn', onclick: () => { S.view = 'katalog'; K = { rows: null, rep: null, err: '' }; paint(); } }, 'Ödül kataloğu / rapor') : null),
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
    walletCard(c),
    isAdmin ? h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Puanı düzenle'), h('p', { class: 'hint' }, 'Artırmak için 50, azaltmak için -30 yazın. Her düzeltme nedeniyle birlikte kayda geçer.'),
      h('div', { class: 'tools' }, [-100, -50, -10, 10, 50, 100].map(quick)), h('div', { class: 'two' }, field('Puan farkı', aD), field('Neden', aR)), h('button', { class: 'btn primary', onclick: () => adjust(c, aD.value, aR.value) }, 'Puanı güncelle')) : null,
    h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Alışveriş puanı ekle'), h('div', { class: 'two' }, field('Fiş tutarı (₺)', eA), field('Fiş / adisyon numarası', eR, 'Aynı fiş numarası aynı gün ikinci kez işlenemez.')), eP, h('div', null, h('button', { class: 'btn primary', onclick: () => earn(c, eA.value, eR.value, pointsPerTL) }, 'Puanı ekle'))),
    custAdminCards(c, S.ctx, () => openCust(c.id)),
    h('div', { style: { marginTop: '12px' } }, h('b', null, 'Son işlemler'), txs.length ? txs.map((t) => h('div', { class: 'card', style: { margin: '6px 0', display: 'flex', justifyContent: 'space-between' } }, h('div', null, h('b', null, (TX[t.type] || t.type) + (t.note ? ' · ' + t.note : '')), h('div', { class: 'hint', style: { margin: 0 } }, `${dt(t.createdAt)}${t.amountKurus ? ' · ' + tl(t.amountKurus) : ''} · ${t.staffName || ''}`)), t.points ? h('b', { style: { color: t.points > 0 ? '#2f7d4f' : '#b3402a' } }, (t.points > 0 ? '+' : '') + num(t.points)) : null)) : h('div', { class: 'hint' }, 'Henüz işlem yok.')));
}

function paint() {
  if (!root) return;
  const body = !cloudOn() ? h('div', { class: 'hint' }, 'Müşteri işlemleri için Müptela Club bağlantısı gerekir.') : S.view === 'cust' && S.cust ? viewCust() : S.view === 'katalog' ? viewKatalog() : S.view === 'uyeler' ? viewMembersPage() : S.view === 'rapor' ? viewReport(paint) : S.view === 'ayar' ? viewAyar(paint) : S.view === 'kayit' ? viewLogs(paint) : viewFind();
  const NAV = [['find', 'Müşteri bul'], ['uyeler', 'Tüm üyeler'], ['rapor', 'Sadakat raporu'], ['katalog', 'Ödül kataloğu'], ['ayar', 'Puan / paket / kampanya'], ['kayit', 'Kayıtlar']];
  const nav = S.view === 'cust' ? null : h('div', { class: 'tools' }, NAV.filter(([k]) => canAdmin() || k === 'find' || k === 'uyeler').map(([k, l]) => h('button', { class: 'btn' + (S.view === k ? ' primary' : ''), onclick: () => { if (k === 'katalog') K = { rows: null, rep: null, err: '' }; if (k === 'ayar') resetAyar(); S.view = k; S.msg = ''; paint(); } }, l)));
  root.replaceChildren(h('h2', { style: { margin: '0 0 8px' } }, 'Müşteriler'), nav, body);
}
export function renderMusteri() {
  if (!can2('musteri')) return h('div', { class: 'main' }, h('div', { class: 'hint' }, 'Bu bölüme erişim yetkiniz yok.'));
  const fresh = !root || !root.isConnected;
  if (!root) root = h('div', { class: 'main' });
  if (fresh) { S.view = 'find'; S.cust = null; S.msg = ''; S.list = null; S.term = ''; paint(); }
  return root;
}
