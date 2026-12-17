// Sadakat yönetimi (Club ile ortak veri): üye listesi, sadakat raporu, puan/doğum günü ayarı, üyelik paketleri, kampanyalar, kayıtlar
// ve üye sayfasındaki yönetici kartları (üyelik, özel teklif, bilgi düzenleme, abonelik hakkı).
import { h, tl, parseTL } from './util.js';
import { toast, confirmBox, field } from './ui.js';
import { cloudGet, cloudList, cloudQuery, cloudCommit, newDocId, cloudStaffInfo } from './cloud.js';

const num = (n) => Number(n || 0).toLocaleString('tr-TR');
const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dt = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; };
const errMsg = (e) => { const m = (e && e.message) || 'Hata'; return /Failed to fetch|NetworkError|Load failed/i.test(m) ? 'Sunucuya ulaşılamadı. İnternet bağlantısını kontrol edin.' : m; };
const me = () => { const s = cloudStaffInfo() || {}; return { uid: s.uid || '', name: s.name || '', role: s.role || '' }; };
const canAdmin = () => ['admin', 'manager'].includes(me().role);
const isVip = (c) => !!(c && c.membership && c.membership.until && new Date(c.membership.until) > new Date());
const audit = (action, detail, targetId) => { const s = me(); return { type: 'set', path: 'auditLogs/' + newDocId(), data: { action, detail: String(detail).slice(0, 300), targetId: targetId || '', staffId: s.uid, staffName: s.name }, time: ['createdAt'] }; };
const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: String(val) === String(v) }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
const inp = (o) => h('input', { class: 'inp', ...o });
const rowCard = (a, b) => h('div', { class: 'card', style: { margin: '6px 0', display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center' } }, a, b);
const sub = (t) => h('div', { class: 'hint', style: { margin: 0 } }, t);
const kpi = (v, l) => h('div', { class: 'stat', style: { background: '#3a5a8c' } }, h('b', { style: { fontSize: '19px' } }, v), h('small', null, l));
async function run(ops, ok) { try { await cloudCommit(ops); if (ok) toast(ok); return true; } catch (e) { toast(errMsg(e), 'err'); return false; } }

// ---------- üye listesi ----------
const L = { q: '', flt: 'tumu', sort: 'yeni' };
export function viewMembers(all, onPick, repaint) {
  if (!all) return h('div', { class: 'hint' }, 'Yükleniyor…');
  const t = L.q.trim().toLocaleLowerCase('tr-TR'); const now = Date.now(); const month = new Date().getMonth() + 1;
  let r = all.filter((c) => !t || [c.name, c.memberNo, c.phone, c.email].some((x) => String(x || '').toLocaleLowerCase('tr-TR').includes(t)));
  if (L.flt === 'vip') r = r.filter(isVip); if (L.flt === 'dogum') r = r.filter((c) => c.birthMonth === month); if (L.flt === 'pasif') r = r.filter((c) => !c.lastVisit || now - new Date(c.lastVisit).getTime() > 30 * 86400000);
  if (L.sort === 'puan') r = r.slice().sort((a, b) => (b.points || 0) - (a.points || 0)); else if (L.sort === 'harcama') r = r.slice().sort((a, b) => (b.totalSpentKurus || 0) - (a.totalSpentKurus || 0)); else r = r.slice().sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const qi = inp({ placeholder: 'Ad, telefon, üye no veya e-posta ara', value: L.q }); qi.addEventListener('input', () => { L.q = qi.value; const pos = qi.selectionStart; repaint(); const n = document.querySelector('.members-q'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }); qi.classList.add('members-q');
  const btns = (list, key) => h('div', { class: 'tools' }, list.map(([k, l]) => h('button', { class: 'btn sm' + (L[key] === k ? ' primary' : ''), onclick: () => { L[key] = k; repaint(); } }, l)));
  return h('div', null, qi, btns([['tumu', 'Tümü'], ['vip', 'VIP'], ['dogum', 'Doğum günü bu ay'], ['pasif', '30+ gün gelmeyen']], 'flt'), btns([['yeni', 'En yeni'], ['puan', 'En çok puan'], ['harcama', 'En çok harcama']], 'sort'),
    h('div', { class: 'hint' }, `${r.length} üye`), r.slice(0, 200).map((c) => rowCard(h('div', null, h('b', null, c.name || ''), sub(`${c.memberNo || ''} · ${c.phone || ''} · ${tl(c.totalSpentKurus)}`)), h('div', { style: { textAlign: 'right' } }, isVip(c) ? h('span', { class: 'tag' }, 'VIP') : null, h('b', null, ` ${num(c.points)} puan`))))
      .map((el, i) => { el.style.cursor = 'pointer'; el.addEventListener('click', () => onPick(r[i].id)); return el; }), r.length > 200 ? sub('İlk 200 üye gösterilir; aramayı daraltın.') : null);
}

// ---------- sadakat raporu ----------
const R = { mode: 'gun', day: todayStr(), month: todayStr().slice(0, 7), data: null, key: '' };
export function viewReport(repaint) {
  const mi = R.mode === 'gun' ? inp({ type: 'date', value: R.day, max: todayStr() }) : inp({ type: 'month', value: R.month, max: todayStr().slice(0, 7) });
  mi.addEventListener('change', () => { if (!mi.value) return; if (R.mode === 'gun') R.day = mi.value; else R.month = mi.value; R.data = null; repaint(); });
  const key = R.mode + (R.mode === 'gun' ? R.day : R.month);
  if (!R.data || R.key !== key) { if (!R.data || R.key !== key) { R.key = key; R.data = { loading: true };
    let start; let end; if (R.mode === 'gun') { start = new Date(R.day + 'T00:00:00+03:00'); end = new Date(start.getTime() + 86400000); } else { const [y, m] = R.month.split('-').map(Number); start = new Date(`${R.month}-01T00:00:00+03:00`); end = new Date(`${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01T00:00:00+03:00`); }
    const f = [['createdAt', 'GREATER_THAN_OR_EQUAL', start], ['createdAt', 'LESS_THAN', end]];
    Promise.all([cloudQuery('transactions', f), cloudQuery('customers', f)]).then(([tx, c]) => { const earn = tx.filter((x) => x.type === 'earn'); const spent = {}; earn.forEach((x) => { spent[x.customerId] = spent[x.customerId] || { name: x.customerName, k: 0 }; spent[x.customerId].k += x.amountKurus || 0; });
      const days = {}; earn.forEach((x) => { const k = Number(new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', day: '2-digit' }).format(new Date(x.createdAt))); days[k] = (days[k] || 0) + (x.amountKurus || 0); });
      R.data = { ciro: earn.reduce((a, x) => a + (x.amountKurus || 0), 0), fis: earn.length, verilen: earn.reduce((a, x) => a + (x.points || 0), 0), harcanan: -tx.filter((x) => x.type === 'redeem').reduce((a, x) => a + (x.points || 0), 0), odul: tx.filter((x) => x.type === 'redeem' || x.type === 'gift').length, aktif: new Set(earn.map((x) => x.customerId)).size, yeni: c.length, top: Object.values(spent).sort((a, b) => b.k - a.k).slice(0, 5), days, dayCount: Math.round((end - start) / 86400000) }; repaint(); })
      .catch((e) => { R.data = { err: errMsg(e) }; repaint(); }); } }
  const d = R.data;
  return h('div', null, h('div', { class: 'tools' }, h('button', { class: 'btn' + (R.mode === 'gun' ? ' primary' : ''), onclick: () => { R.mode = 'gun'; R.data = null; repaint(); } }, 'Günlük'), h('button', { class: 'btn' + (R.mode === 'ay' ? ' primary' : ''), onclick: () => { R.mode = 'ay'; R.data = null; repaint(); } }, 'Aylık'), mi),
    !d || d.loading ? h('div', { class: 'hint' }, 'Yükleniyor…') : d.err ? h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, d.err)) : h('div', null,
      h('div', { class: 'stats' }, kpi(tl(d.ciro), 'Puanlı ciro'), kpi(num(d.fis), 'İşlenen fiş'), kpi(num(d.aktif), 'Alışveriş yapan üye'), kpi(num(d.verilen), 'Verilen puan'), kpi(num(d.harcanan), 'Harcanan puan'), kpi(num(d.odul), 'Ödül / hediye')), h('p', { class: 'hint' }, `Yeni üye: ${num(d.yeni)}`),
      R.mode === 'ay' ? h('div', { class: 'card' }, h('b', null, 'Günlere göre ciro'), (() => { const mx = Math.max(1, ...Object.values(d.days)); return h('div', { style: { display: 'flex', alignItems: 'flex-end', gap: '2px', height: '120px', marginTop: '8px' } }, Array.from({ length: d.dayCount }, (_, i) => h('div', { title: `${i + 1}. gün: ${tl(d.days[i + 1] || 0)}`, style: { flex: 1, height: ((d.days[i + 1] || 0) / mx) * 100 + '%', minHeight: '2px', background: '#3a5a8c', borderRadius: '2px' } }))); })()) : null,
      h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'En çok harcayan üyeler'), d.top.length ? d.top.map((t) => h('div', { style: { display: 'flex', justifyContent: 'space-between', margin: '4px 0' } }, h('span', null, t.name), h('b', null, tl(t.k)))) : sub('Bu dönemde kayıt yok.'))));
}

// ---------- ayarlar: puan / paket / kampanya ----------
const A = { sub: 'genel', settings: null, plans: null, camps: null, err: '' };
async function loadAyar(repaint) { try { const [s, p, c] = await Promise.all([cloudGet('settings/main').catch(() => null), cloudList('plans'), cloudList('campaigns')]); A.settings = s || {}; A.plans = p; A.camps = c; } catch (e) { A.err = errMsg(e); } repaint(); }
export function resetAyar() { A.settings = null; A.plans = null; A.camps = null; A.err = ''; }
export function viewAyar(repaint) {
  if (!A.settings && !A.err) { loadAyar(repaint); return h('div', { class: 'hint' }, 'Yükleniyor…'); } if (A.err) return h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, A.err));
  const reload = () => { resetAyar(); repaint(); }; const ro = !canAdmin();
  const tabs = h('div', { class: 'tools' }, [['genel', 'Puan ve doğum günü'], ['paket', 'Üyelik paketleri'], ['kampanya', 'Kampanyalar']].map(([k, l]) => h('button', { class: 'btn sm' + (A.sub === k ? ' primary' : ''), onclick: () => { A.sub = k; repaint(); } }, l)));
  let body;
  if (A.sub === 'genel') { const s = A.settings; const f = { ppt: String(s.pointsPerTL ?? 1), bg: s.birthdayGift !== false, bt: s.birthdayGiftTitle || '', nb: String(s.notifBonusPoints ?? 100) };
    body = h('div', { class: 'card' }, h('b', null, 'Puan ve doğum günü'), field('Bildirimleri açana bir kereye mahsus bonus puan (0 = kapalı)', inp({ inputmode: 'numeric', value: f.nb, disabled: ro, oninput: (e) => { f.nb = e.target.value; } })), field('1 ₺ harcama kaç puan?', inp({ inputmode: 'decimal', value: f.ppt, disabled: ro, oninput: (e) => { f.ppt = e.target.value; } })),
      h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', margin: '6px 0' } }, inp({ type: 'checkbox', checked: f.bg, disabled: ro, style: { width: 'auto' }, onchange: (e) => { f.bg = e.target.checked; } }), 'Doğum günü hediyesi açık'), field('Hediye metni', inp({ value: f.bt, disabled: ro, oninput: (e) => { f.bt = e.target.value; } })),
      ro ? null : h('button', { class: 'btn primary', onclick: async () => { const p = Number(String(f.ppt).replace(',', '.')); const nb = Math.floor(Number(String(f.nb).replace(',', '.'))); if (!Number.isFinite(nb) || nb < 0 || nb > 5000) return toast('Bildirim bonusu 0 ile 5000 arasında olmalı.', 'err'); if (!(p > 0 && p <= 10)) return toast('Puan oranı 0 ile 10 arasında olmalı.', 'err');
        if (await run([{ type: 'set', path: 'settings/main', data: { pointsPerTL: p, birthdayGift: f.bg, birthdayGiftTitle: f.bt.trim().slice(0, 80), notifBonusPoints: nb }, merge: true }, audit('ayar', `1 ₺ = ${p} puan`, 'main')], 'Ayarlar kaydedildi.')) reload(); } }, 'Kaydet')); }
  if (A.sub === 'paket') { const np = { name: '', kind: 'vip', price: '', days: '30', mult: '1', perks: '' };
    body = h('div', null, A.plans.slice().sort((a, b) => (a.order || 0) - (b.order || 0)).map((p) => rowCard(h('div', null, h('b', null, p.name), sub(`${p.kind === 'abonelik' ? 'Abonelik' : 'VIP'} · ${num(p.priceTL)} ₺ · ${p.durationDays} gün · x${p.multiplier || 1} puan${p.active === false ? ' · pasif' : ''}`)),
      ro ? null : h('button', { class: 'btn sm', onclick: async () => { if (await run([{ type: 'update', path: 'plans/' + p.id, data: { active: p.active === false }, time: [] }, audit('ayar', `Paket: ${p.name} → ${p.active === false ? 'aktif' : 'pasif'}`, p.id)], 'Güncellendi.')) reload(); } }, p.active === false ? 'Aktif et' : 'Pasife al'))),
      ro ? null : h('div', { class: 'card' }, h('b', null, 'Yeni paket'), h('div', { class: 'two' }, field('Paket adı', inp({ oninput: (e) => { np.name = e.target.value; } })), field('Tür', sel([['vip', 'VIP üyelik'], ['abonelik', 'Aylık abonelik (günlük hak)']], 'vip', (v) => { np.kind = v; }))),
        h('div', { class: 'two' }, field('Fiyat (₺)', inp({ inputmode: 'decimal', oninput: (e) => { np.price = e.target.value; } })), field('Süre (gün)', inp({ inputmode: 'numeric', value: '30', oninput: (e) => { np.days = e.target.value; } }))), field('Puan çarpanı (1 - 2)', inp({ inputmode: 'decimal', value: '1', oninput: (e) => { np.mult = e.target.value; } })),
        field('Avantajlar (her satıra bir tane)', h('textarea', { class: 'inp', rows: 3, oninput: (e) => { np.perks = e.target.value; } })),
        h('button', { class: 'btn primary', onclick: async () => { const price = Number(String(np.price).replace(',', '.')); const days = parseInt(np.days, 10); const m = Number(String(np.mult).replace(',', '.')); if (!np.name.trim() || np.price === '' || !(price >= 0) || !(days > 0)) return toast('Paket adı, fiyat ve gün sayısı gerekli.', 'err'); if (!(m >= 1 && m <= 2)) return toast('Puan çarpanı 1 ile 2 arasında olmalı.', 'err');
          if (await run([{ type: 'set', path: 'plans/' + newDocId(), data: { name: np.name.trim(), kind: np.kind, priceTL: price, durationDays: days, multiplier: m, perks: np.perks.split('\n').map((x) => x.trim()).filter(Boolean), active: true, order: A.plans.length + 1 }, time: ['createdAt'] }, audit('ayar', `Paket eklendi: ${np.name.trim()}`, '')], 'Paket eklendi.')) reload(); } }, 'Paket ekle'))); }
  if (A.sub === 'kampanya') { const cp = { title: '', body: '', segment: 'herkes', until: '', push: false };
    body = h('div', null, A.camps.map((x) => rowCard(h('div', null, h('b', null, x.title), sub(`${x.segment === 'vip' ? 'VIP' : 'Herkes'}${x.until ? ' · ' + dt(x.until).slice(0, 10) : ''}${x.active ? '' : ' · yayında değil'}`)),
      ro ? null : h('div', null, h('button', { class: 'btn sm', onclick: async () => { if (await run([{ type: 'update', path: 'campaigns/' + x.id, data: { active: !x.active } }, audit('ayar', `Kampanya: ${x.title} → ${x.active ? 'pasif' : 'aktif'}`, x.id)], 'Güncellendi.')) reload(); } }, x.active ? 'Yayından kaldır' : 'Yayınla'), ' ',
        h('button', { class: 'btn sm', onclick: async () => { if (!(await confirmBox(`"${x.title}" kalıcı silinsin mi?`, { danger: true, okText: 'Sil' }))) return; if (await run([{ type: 'delete', path: 'campaigns/' + x.id }, audit('ayar', `Kampanya silindi: ${x.title}`, x.id)], 'Kampanya silindi.')) reload(); } }, 'Sil')))),
      ro ? null : h('div', { class: 'card' }, h('b', null, 'Yeni kampanya'), field('Başlık', inp({ oninput: (e) => { cp.title = e.target.value; } })), field('Açıklama', h('textarea', { class: 'inp', rows: 2, oninput: (e) => { cp.body = e.target.value; } })),
        h('div', { class: 'two' }, field('Kime', sel([['herkes', 'Tüm üyeler'], ['vip', 'Yalnızca VIP']], 'herkes', (v) => { cp.segment = v; })), field('Son gün (isteğe bağlı)', inp({ type: 'date', onchange: (e) => { cp.until = e.target.value; } }))),
        h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, inp({ type: 'checkbox', style: { width: 'auto' }, onchange: (e) => { cp.push = e.target.checked; } }), 'Bildirim de gönder'),
        h('button', { class: 'btn primary', onclick: async () => { if (!cp.title.trim() || !cp.body.trim()) return toast('Başlık ve açıklama gerekli.', 'err'); const s = me(); const ops = [{ type: 'set', path: 'campaigns/' + newDocId(), data: { title: cp.title.trim().slice(0, 80), body: cp.body.trim().slice(0, 300), segment: cp.segment, active: true, until: cp.until ? new Date(cp.until + 'T23:59:59+03:00') : null }, time: ['createdAt'] }, audit('ayar', `Kampanya yayınlandı: ${cp.title.trim()}`, '')];
          if (cp.push) ops.push({ type: 'set', path: 'pushQueue/' + newDocId(), data: { title: cp.title.trim().slice(0, 60), body: cp.body.trim().slice(0, 200), target: cp.segment === 'vip' ? 'vip' : 'herkes', status: 'bekliyor', staffId: s.uid, staffName: s.name }, time: ['createdAt'] });
          if (await run(ops, 'Kampanya yayınlandı.')) reload(); } }, 'Kampanya yayınla'))); }
  return h('div', null, tabs, ro ? sub('Salt okunur: ayarı müdür/yönetici değiştirir.') : null, body);
}

// ---------- kayıtlar ----------
const G = { v: 'islem', tx: null, au: null, err: '' };
export function viewLogs(repaint) {
  if (!G.tx && !G.err) { const from = new Date(Date.now() - 3 * 86400000); const f = [['createdAt', 'GREATER_THAN_OR_EQUAL', from]];
    Promise.all([cloudQuery('transactions', f), cloudQuery('auditLogs', f).catch(() => [])]).then(([t, a]) => { G.tx = t.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt))).slice(0, 150); G.au = a.sort((x, y) => String(y.createdAt).localeCompare(String(x.createdAt))).slice(0, 150); repaint(); }).catch((e) => { G.err = errMsg(e); repaint(); }); return h('div', { class: 'hint' }, 'Yükleniyor…'); }
  if (G.err) return h('div', { class: 'card' }, h('b', { style: { color: '#b3402a' } }, G.err));
  const names = { earn: 'Alışveriş', redeem: 'Ödül', gift: 'Hediye', bonus: 'Bonus', adjust: 'Düzeltme' };
  return h('div', null, h('div', { class: 'tools' }, h('button', { class: 'btn' + (G.v === 'islem' ? ' primary' : ''), onclick: () => { G.v = 'islem'; repaint(); } }, 'İşlemler'), h('button', { class: 'btn' + (G.v === 'denetim' ? ' primary' : ''), onclick: () => { G.v = 'denetim'; repaint(); } }, 'Yönetici ve personel hareketleri'), h('button', { class: 'btn sm', onclick: () => { G.tx = null; G.au = null; repaint(); } }, '↻')), sub('Son 3 gün gösterilir.'),
    G.v === 'islem' ? G.tx.map((t) => rowCard(h('div', null, h('b', null, `${names[t.type] || t.type} · ${t.customerName || ''}`), sub(`${dt(t.createdAt)} · ${t.staffName || ''}${t.amountKurus ? ' · ' + tl(t.amountKurus) : ''}${t.receiptNo ? ' · fiş ' + t.receiptNo : ''}${t.note ? ' · ' + t.note : ''}`)), t.points ? h('b', { style: { color: t.points > 0 ? '#2f7d4f' : '#b3402a' } }, (t.points > 0 ? '+' : '') + num(t.points)) : null))
      : G.au.map((a) => rowCard(h('div', null, h('b', null, a.action), sub(a.detail), sub(`${dt(a.createdAt)} · ${a.staffName || ''}`)), null)));
}

// ---------- üye sayfası: yönetici kartları ----------
export function custAdminCards(c, ctx, reload) {
  const box = h('div'); const ro = !canAdmin(); const vip = isVip(c);
  const sFlt = h('div');
  const base = { customerId: c.id, customerName: c.name || '', staffId: me().uid, staffName: me().name };
  // abonelik hakkı (kasiyer de kullanabilir)
  if (vip && c.membership.kind === 'abonelik') { const used = (ctx.txs || []).some((t) => t.type === 'gift' && String(t.note || '').endsWith(' hakkı') && dt(t.createdAt).slice(0, 10) === dt(new Date()).slice(0, 10));
    box.append(h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Abonelik hakkı'), sub(used ? 'Bugünkü hak zaten kullanılmış.' : 'Bugün için kullanılmamış.'), h('button', { class: 'btn', disabled: used, onclick: async () => { if (await run([{ type: 'set', path: 'transactions/' + newDocId(), data: { ...base, type: 'gift', note: `${c.membership.planName} hakkı`, amountKurus: 0, points: 0 }, time: ['createdAt'] }, audit('abonelik_hakki', `${c.memberNo} · ${c.membership.planName}`, c.id)], 'Abonelik hakkı kaydedildi.')) reload(); } }, 'Bugünkü hakkı kullandır'))); }
  if (ro) return box;
  const mem = h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Üyelik yönetimi'), sub(vip ? `${c.membership.planName} · ${dt(c.membership.until).slice(0, 10)} tarihine kadar` : 'Üyelik yok. Ödemeyi kasada aldıktan sonra paketi tanımlayın; süre mevcut üyeliğin üzerine eklenir.'));
  cloudList('plans').then((pl) => { pl.filter((p) => p.active !== false).forEach((p) => mem.append(rowCard(h('div', null, h('b', null, p.name), sub(`${num(p.priceTL)} ₺ · ${p.durationDays} gün`)), h('button', { class: 'btn sm', onclick: async () => { const cur = vip ? new Date(c.membership.until) : new Date(); const until = new Date(cur.getTime() + p.durationDays * 86400000);
    if (!(await confirmBox(`${c.name}: ${p.name} tanımlansın mı? (${dt(until).slice(0, 10)} tarihine kadar)`, { okText: 'Tanımla' }))) return; if (await run([{ type: 'update', path: 'customers/' + c.id, data: { membership: { planId: p.id, planName: p.name, kind: p.kind || 'vip', multiplier: p.multiplier || 1, until } } }, audit('uyelik_ac', `${c.memberNo} · ${p.name} · ${dt(until).slice(0, 10)}`, c.id)], 'Üyelik tanımlandı.')) reload(); } }, 'Tanımla')))); }).catch(() => {});
  if (c.membership) mem.append(h('button', { class: 'btn sm', onclick: async () => { if (!(await confirmBox('Üyelik sonlandırılsın mı?', { danger: true, okText: 'Sonlandır' }))) return; if (await run([{ type: 'update', path: 'customers/' + c.id, data: { membership: null } }, audit('uyelik_bitir', c.memberNo, c.id)], 'Üyelik sonlandırıldı.')) reload(); } }, 'Üyeliği sonlandır'));
  const of = { title: '', body: '', until: '', push: false };
  const off = h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Kişiye özel teklif'), field('Başlık', inp({ oninput: (e) => { of.title = e.target.value; } })), field('Açıklama', h('textarea', { class: 'inp', rows: 2, oninput: (e) => { of.body = e.target.value; } })), field('Son gün (isteğe bağlı)', inp({ type: 'date', onchange: (e) => { of.until = e.target.value; } })),
    h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center' } }, inp({ type: 'checkbox', style: { width: 'auto' }, onchange: (e) => { of.push = e.target.checked; } }), 'Telefona bildirim de gönder (yalnızca ticari ileti izni verdiyse ulaşır)'),
    c.marketingConsent === false ? sub('Not: Üye ticari ileti izni vermemiş; teklif yalnızca uygulama içinde görünür.') : null,
    h('button', { class: 'btn', onclick: async () => { if (!of.title.trim() || !of.body.trim()) return toast('Başlık ve açıklama yazın.', 'err'); const s = me(); const ops = [{ type: 'set', path: `customers/${c.id}/offers/${newDocId()}`, data: { title: of.title.trim().slice(0, 80), body: of.body.trim().slice(0, 300), until: of.until ? new Date(of.until + 'T23:59:59+03:00') : null }, time: ['createdAt'] }, audit('ozel_teklif', `${c.memberNo} · ${of.title.trim()}`, c.id)];
      if (of.push) ops.push({ type: 'set', path: 'pushQueue/' + newDocId(), data: { title: of.title.trim().slice(0, 60), body: of.body.trim().slice(0, 200), target: 'uye', targetUid: c.id, status: 'bekliyor', staffId: s.uid, staffName: s.name }, time: ['createdAt'] }); if (await run(ops, 'Teklif müşteriye gönderildi.')) reload(); } }, 'Teklifi gönder'));
  cloudList(`customers/${c.id}/offers`).then((os) => { if (os.length) off.append(h('b', { style: { display: 'block', marginTop: '8px' } }, 'Bu üyeye gönderilen teklifler'), ...os.map((o) => rowCard(h('div', null, h('b', null, o.title), sub(o.until ? dt(o.until).slice(0, 10) + ' tarihine kadar' : 'Süresiz')), h('button', { class: 'btn sm', onclick: async () => { if (!(await confirmBox(`"${o.title}" teklifi silinsin mi?`, { danger: true, okText: 'Sil' }))) return; if (await run([{ type: 'delete', path: `customers/${c.id}/offers/${o.id}` }, audit('ozel_teklif', `${c.memberNo} · teklif silindi: ${o.title}`, c.id)], 'Teklif silindi.')) reload(); } }, 'Sil')))); }).catch(() => {});
  const ef = { name: c.name || '', phone: c.phone || '', birth: c.birthDate || '' };
  const edit = h('div', { class: 'card', style: { marginTop: '10px' } }, h('b', null, 'Üye bilgilerini düzenle'), field('Ad soyad', inp({ value: ef.name, oninput: (e) => { ef.name = e.target.value; } })), field('Telefon', inp({ type: 'tel', value: ef.phone, oninput: (e) => { ef.phone = e.target.value; } })), field('Doğum tarihi', inp({ type: 'date', value: ef.birth, onchange: (e) => { ef.birth = e.target.value; } })), sub('E-posta ve üye numarası değiştirilemez.'),
    h('button', { class: 'btn', onclick: async () => { const name = ef.name.trim().replace(/\s+/g, ' '); const ph = ef.phone.replace(/[\s()-]/g, ''); if (name.length < 2) return toast('Adı yazın.', 'err'); if (!/^05\d{9}$/.test(ph)) return toast('Telefonu 05XX XXX XX XX biçiminde yazın.', 'err'); if (!ef.birth || Number.isNaN(new Date(ef.birth).getTime())) return toast('Doğum tarihini seçin.', 'err');
      if (await run([{ type: 'update', path: 'customers/' + c.id, data: { name, phone: ph, birthDate: ef.birth, birthMonth: Number(ef.birth.slice(5, 7)) } }, audit('uye_duzenle', `${c.memberNo} · bilgiler düzeltildi`, c.id)], 'Üye bilgileri güncellendi.')) reload(); } }, 'Bilgileri kaydet'));
  box.append(mem, off, edit); return box;
}
