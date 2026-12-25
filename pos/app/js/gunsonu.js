// Gün sonu formu (Club'taki sarı kâğıt formun POS karşılığı; Kapp alanları yok). Kasiyer doldurur, günün kârı hesaplanır.
import { isCollection } from './ledger.js';
import { h, tl, parseTL, dayKey, dateText } from './util.js';
import { S, getData, mutate, logAct, payNoRev } from './store.js';
import { toast } from './ui.js';
import { can, can2, staffName } from './auth.js';
import { bizDay, shiftLabel } from './bizday.js';
import { cloudOn, cloudFn, cloudGet } from './cloud.js';

const DEF = { kdvPct: 10, cardFeePct: 2, cogsPct: 27, fixedMonthlyKurus: 35000000 };
const cfg = () => ({ ...DEF, ...(S().acct || {}) });
const isOdeal = (p) => /ödeal|odeal/i.test(p.methodName || ''); const isTgoP = (p) => /trendyol/i.test(p.methodName || '');
const dim = (key) => { const [y, m] = key.split('-').map(Number); return new Date(y, m, 0).getDate(); };

// Günün sistem toplamları (kapanan hesaplardan; iş günü saatine göre)
export function systemOf(labelMs) {
  const b = bizDay(labelMs + 1000); const d = getData();
  const cl = d.tickets.filter((t) => t.status === 'closed' && (t.closedAt || t.openedAt) >= b.start && (t.closedAt || t.openedAt) < b.end);
  const tah = d.cari.flatMap((c) => c.entries).filter((e) => isCollection(e) && e.kind && e.at >= b.start && e.at < b.end).map((e) => ({ kind: e.kind, amountKurus: -e.amountKurus, methodName: e.methodName || '' })); // cari tahsilatları (ödeme yöntemine göre)
  const pays = [...cl.flatMap((t) => t.payments).filter((p) => p.kind !== 'cari'), ...tah]; const sum = (f) => pays.filter(f).reduce((a, p) => a + p.amountKurus, 0);
  return {
    sistemNakit: sum((p) => p.kind === 'nakit'), sistemKredi: sum((p) => p.kind === 'kart' && !isOdeal(p) && !isTgoP(p)), odeal: sum(isOdeal), trendyol: sum(isTgoP),
    havale: sum((p) => p.kind !== 'nakit' && p.kind !== 'kart' && !payNoRev(p)), tickets: cl.length,
  };
}
// Hesap (Club cashDay kurallarının Kapp'sız hali)
export function calcDay(sys, v, c = cfg(), key = dayKey(), tp = 0) {
  const g = (k) => v[k] || 0;
  const havale = g('havale') > 0 ? g('havale') : sys.havale; // boşsa sistem havalesi
  const kasaGirilen = g('kasaNakit') > 0 ? g('kasaNakit') : sys.sistemNakit;
  const km = g('kasaMasraf') + tp; // toptancıya yapılan ödemeler (Club defteri) günlük kasa masrafına otomatik eklenir
  const giderNakit = km + g('personel');
  const nakitFark = kasaGirilen + km - sys.sistemNakit; // kasa nakit masraflar düşüldükten sonraki nakittir
  const krediFark = g('pos') - sys.sistemKredi;
  const gelir = kasaGirilen + giderNakit + g('pos') + havale + sys.trendyol + sys.odeal;
  const gider = giderNakit + g('fatura');
  const gross = sys.sistemNakit + sys.sistemKredi + havale + sys.trendyol + sys.odeal;
  const vat = Math.round((gross * c.kdvPct) / (100 + c.kdvPct)); const net = gross - vat;
  const cogs = Math.round((net * c.cogsPct) / 100); const fee = Math.round((sys.sistemKredi * c.cardFeePct) / 100);
  const fixed = Math.round(c.fixedMonthlyKurus / dim(key));
  return { kasaGirilen, giderNakit, nakitFark, krediFark, gelir, gider, netKasa: gelir - gider, gross, vat, net, cogs, fee, fixed, profit: net - cogs - fee - fixed };
}

const setKids = (el, ...k) => el.replaceChildren(...k.filter(Boolean));
let dayLabel = null; let form = null; let formFor = ''; let cloudRec = null; let ledTp = 0;
export function renderDayEnd() {
  const d = getData(); d.dayClose ||= {};
  if (!dayLabel) dayLabel = bizDay(Date.now()).label;
  const key = dayKey(dayLabel); const sys = systemOf(dayLabel); const saved = d.dayClose[key];
  if (formFor !== key) { form = { ...(saved || {}) }; formFor = key; cloudRec = null; ledTp = 0; if (cloudOn()) cloudGet('acctLedgerDays/' + key).then((r) => { if (formFor !== key) return; const v = r ? (r.toptanci || 0) + (r.cari || 0) : 0; if (v !== ledTp) { ledTp = v; rerender(); } }).catch(() => {}); if (cloudOn()) cloudGet('acctDays/' + key).then((r) => { if (formFor !== key) return; cloudRec = r || null; if (r && !d.dayClose[key]) form = { ...r }; rerender(); }).catch(() => {}); }
  const body = h('div');
  const num = (k, label, hint) => h('label', { class: 'field' }, h('span', null, label), h('input', { class: 'inp', inputmode: 'decimal', value: form[k] ? String(form[k] / 100).replace('.', ',') : '', placeholder: hint || '', oninput: (e) => { const x = parseTL(e.target.value); form[k] = Number.isFinite(x) ? x : 0; draw(); } }));
  const row = (l, v, cls) => h('div', { class: 'setrow' }, h('span', null, l), h('b', { style: cls ? { color: cls } : null }, v));
  const diff = (x) => (x === 0 ? 'Tutuyor' : x > 0 ? `Fazla ${tl(x)}` : `Eksik ${tl(-x)}`);
  const sum = h('div', { class: 'card' });
  function draw() {
    const r = calcDay(sys, form, cfg(), key, ledTp);
    const tut = r.nakitFark === 0 && r.krediFark === 0;
    const why = [r.nakitFark !== 0 ? 'nakit ' + diff(r.nakitFark).toLocaleLowerCase('tr') : '', r.krediFark !== 0 ? 'kart ' + diff(r.krediFark).toLocaleLowerCase('tr') : ''].filter(Boolean).join(' · ');
    const stale = cloudRec && (cloudRec.sistemNakit !== sys.sistemNakit || cloudRec.sistemKredi !== sys.sistemKredi || (cloudRec.tickets || 0) !== sys.tickets);
    const mgr = can2('gunsonu_tum'); // sağlama durumunu yalnızca yöneticiler görür; kasiyer görmez
    setKids(sum, !mgr ? null : h('div', { style: { padding: '10px 12px', borderRadius: '10px', marginBottom: '8px', fontWeight: '700', background: tut ? '#d6ecdc' : '#f5d9d3', color: tut ? '#1f6a3d' : '#9a2f1b' } }, tut ? '✓ Hesap tutuyor' : '⚠ Hesap tutmuyor: ' + why),
      !mgr ? null : stale ? h('div', { style: { padding: '8px 12px', borderRadius: '10px', marginBottom: '8px', background: '#fbeacb', color: '#7a5410' } }, 'Muhasebe kaydındaki sistem rakamları şimdiki POS satışlarından farklı (kayıttan sonra hesap eklenmiş/değişmiş olabilir). Kaydet\'e basarak güncelleyin.') : (cloudRec ? h('div', { style: { padding: '8px 12px', borderRadius: '10px', marginBottom: '8px', background: '#d6ecdc', color: '#1f6a3d' } }, '✓ Muhasebe kaydı POS satışlarıyla uyumlu') : null),
      h('b', null, 'Günün hesabı'),
      row('Kasada olması gereken nakit (sistem nakit − masraf)', tl(sys.sistemNakit - (form.kasaMasraf || 0) - ledTp)),
      ledTp ? row('Toptancı ödemeleri (kasa masrafına otomatik eklendi)', tl(ledTp)) : null,
      row('Nakit farkı', diff(r.nakitFark), r.nakitFark < 0 ? '#d33' : r.nakitFark > 0 ? '#2e9e63' : null),
      row('Kart farkı (POS cihazı − sistem kart)', diff(r.krediFark), r.krediFark < 0 ? '#d33' : r.krediFark > 0 ? '#2e9e63' : null),
      row('Toplam gelir', tl(r.gelir)), row('Toplam gider', tl(r.gider)), row('Günlük net (gelir − gider)', tl(r.netKasa), r.netKasa < 0 ? '#d33' : null),
      h('div', { class: 'hint', style: { textAlign: 'left' } }, `Tahmini kâr: ciro ${tl(r.gross)} − KDV ${tl(r.vat)} = net satış ${tl(r.net)}; hammadde ${tl(r.cogs)}, kart komisyonu ${tl(r.fee)}, sabit gider payı ${tl(r.fixed)} düşülür.`),
      h('div', { class: 'stat s4', style: { marginTop: '8px' } }, h('small', null, 'Günün tahmini kârı'), h('b', { style: r.profit < 0 ? { color: '#d33' } : null }, tl(r.profit))));
  }
  const save = async () => {
    const rec = { date: key, ...form, ...Object.fromEntries(['sistemNakit', 'sistemKredi', 'odeal', 'trendyol', 'tickets'].map((k) => [k, sys[k]])), updatedBy: staffName(), updatedAt: Date.now() };
    mutate((x) => { (x.dayClose ||= {})[key] = rec; });
    logAct('Gün sonu kaydedildi', `${key} · kâr ${tl(calcDay(sys, form, cfg(), key).profit)}`);
    toast('Gün sonu kaydedildi.');
    if (cloudOn()) { try { await cloudFn('gunSonuKaydet', { date: key, ...rec }); } catch (e) { toast('Buluta yazılamadı: ' + e.message, 'err'); } }
  };
  const pctField = ([k, l]) => h('label', { class: 'field' }, h('span', null, l), h('input', { class: 'inp', inputmode: 'decimal', value: String(cfg()[k]), onchange: (e) => { const x = Number(String(e.target.value).replace(',', '.')); if (Number.isFinite(x) && x >= 0) { mutate((s) => { (s.settings.acct ||= {})[k] = x; }); draw(); } } }));
  const fixedField = h('label', { class: 'field' }, h('span', null, 'Aylık sabit giderler toplamı (₺)'), h('input', { class: 'inp', inputmode: 'decimal', value: String(cfg().fixedMonthlyKurus / 100), onchange: (e) => { const x = parseTL(e.target.value); if (Number.isFinite(x)) { mutate((s) => { (s.settings.acct ||= {}).fixedMonthlyKurus = x; }); draw(); } } }));
  const pcts = [['kdvPct', 'KDV %'], ['cardFeePct', 'Kart komisyonu %'], ['cogsPct', 'Hammadde % (net satışa göre)']].map(pctField);
  const settingsCard = can('ayarlar') ? h('div', { class: 'card' }, h('b', null, 'Kâr hesabı ayarları'), h('div', { class: 'two' }, ...pcts, fixedField)) : null;
  body.append(
    h('h2', { style: { margin: '0 0 4px' } }, 'Gün Sonu'), h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }, dateText(dayLabel) + (saved ? ' · kayıtlı' : '')),
    h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => { dayLabel = shiftLabel(dayLabel, -1); rerender(); } }, '‹ Önceki gün'), h('button', { class: 'btn', onclick: () => { dayLabel = bizDay(Date.now()).label; rerender(); } }, 'Bugün'), h('button', { class: 'btn', disabled: dayLabel >= bizDay(Date.now()).label, onclick: () => { dayLabel = shiftLabel(dayLabel, 1); rerender(); } }, 'Sonraki ›')),
    h('div', { class: 'card' }, h('b', null, 'Sistem (POS kayıtları)'), row('Nakit', tl(sys.sistemNakit)), row('Kart (Ödeal ve Trendyol hariç)', tl(sys.sistemKredi)), row('Havale / diğer', tl(sys.havale)),
      row('Ödeal POS (kurye) — kasa ve kart dışı', tl(sys.odeal)), row('Trendyol — kasa ve kart dışı', tl(sys.trendyol)), row('Kapanan hesap', String(sys.tickets))),
    h('div', { class: 'card' }, h('b', null, 'Sizin saydığınız / girdiğiniz'), h('div', { class: 'two' },
      num('kasaNakit', 'Kasa nakit (masraflar düşüldükten sonra elinizdeki)', 'boşsa sistem nakit'), num('pos', 'POS cihazı kredi toplamı'), num('kasaMasraf', 'Kasa günlük masrafları'), num('havale', 'Havale / EFT (boşsa sistem)', tl(sys.havale)),
      num('fatura', 'Faturalar (elektrik/su/gaz)'), num('personel', 'Personel avans / ödemesi'), num('birakilan', 'Ertesi güne kasada bırakılan nakit')),
      h('label', { class: 'field' }, h('span', null, 'Açıklama'), h('input', { class: 'inp', value: form.note || '', maxlength: 300, oninput: (e) => { form.note = e.target.value; } }))),
    sum, settingsCard, h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: save }, 'Gün sonunu kaydet')));
  draw();
  return h('div', { class: 'main' }, body);
}
function rerender() { import('./main.js').then((m) => m.go(location.hash)); }
