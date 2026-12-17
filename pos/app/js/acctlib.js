// Muhasebe hesapları: saf fonksiyonlar (ekrandan bağımsız, test edilebilir).
// Tüm tutarlar KURUŞ cinsinden tam sayıdır. Tarihler 'YYYY-MM-DD' metnidir (İstanbul günü).

export const CATS = ['Hammadde', 'Personel', 'Kira', 'Elektrik', 'Su', 'Doğalgaz', 'Muhasebe', 'Sarf / ambalaj', 'Bakım / onarım', 'Pazarlama', 'Vergi / harç', 'Diğer'];

// Sabit giderler her ay otomatik sayılır (gün sayısına bölünerek). Varsayılanlar işletme verisinden.
export const DEFAULT_ACCT = {
  kdvPct: 10,
  taxPct: 15,
  cardFeePct: 2,
  cogsPct: 27, // hammadde / net satış (gerçek alış girilmeyen aylarda tahmin)
  targetNetKurus: 30000000, // aylık net kâr hedefi: 300.000 ₺
  fixed: [
    { name: 'Personel', kurus: 27000000 },
    { name: 'Kira', kurus: 5000000 },
    { name: 'Elektrik', kurus: 2000000 },
    { name: 'Su', kurus: 800000 },
    { name: 'Muhasebe', kurus: 200000 },
  ],
};

export const mergeCfg = (s) => ({
  ...DEFAULT_ACCT,
  ...(s || {}),
  fixed: Array.isArray(s?.fixed) && s.fixed.length ? s.fixed : DEFAULT_ACCT.fixed,
});
export const fixedMonthly = (cfg) => cfg.fixed.reduce((a, f) => a + (f.kurus || 0), 0);

// ---------- Tarih yardımcıları ----------
const pad = (n) => String(n).padStart(2, '0');
export const addDays = (s, n) => {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
};
export const dim = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
export const eachDay = (from, to) => { const r = []; for (let d = from; d <= to; d = addDays(d, 1)) r.push(d); return r; };
export const prevMonthStart = (today) => {
  const [y, m] = today.split('-').map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${pad(m - 1)}-01`;
};
export const monthRange = (ym) => [`${ym}-01`, `${ym}-${pad(dim(ym))}`];
export const yearRange = (y) => [`${y}-01-01`, `${y}-12-31`];
export const MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];
export const dayShort = (s) => s.slice(8, 10).replace(/^0/, '');
export const trDayName = (s) => {
  const [y, m, d] = s.split('-').map(Number);
  return ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'][new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
};

// ---------- Dönem hesabı ----------
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);

/**
 * days: acctDays belgeleri; expenses: acctExpenses belgeleri; cfg: mergeCfg(...) çıktısı.
 * Bugünden sonraki günler hesaba katılmaz (sabit gider de işlemez).
 * Hammadde: o ay içinde "Hammadde" gideri girildiyse gerçek alış, girilmediyse net satışın cogsPct'i.
 */
export function buildPeriod({ from, to, days, expenses, cfg, today, sales = [], ledger = [] }) {
  const end = to > today ? today : to;
  const dayMap = {};
  days.forEach((d) => { dayMap[d.date] = d; });
  const hamMonths = new Set(expenses.filter((e) => e.category === 'Hammadde').map((e) => e.date.slice(0, 7)));
  // Toptancıya yapılan ödemeler (peşin toptancı + cari ödeme, düzeltmeler dahil) gerçek hammadde alışı sayılır (KDV dahil).
  const payByDate = {};
  ledger.forEach((x) => { if (x.kind === 'toptanci' || x.kind === 'cari') payByDate[x.date] = (payByDate[x.date] || 0) + (x.amountKurus || 0); });
  const payMonthTotal = {};
  Object.entries(payByDate).forEach(([d, v]) => { payMonthTotal[d.slice(0, 7)] = (payMonthTotal[d.slice(0, 7)] || 0) + v; });
  const exByDate = {};
  expenses.forEach((e) => { (exByDate[e.date] = exByDate[e.date] || []).push(e); });
  const saleByDate = {};
  sales.forEach((e) => { saleByDate[e.date] = (saleByDate[e.date] || 0) + e.amountKurus; });
  const fx = fixedMonthly(cfg);
  const rows = [];
  if (end >= from) {
    for (const date of eachDay(from, end)) {
      const s = dayMap[date];
      // Gün sonu formu: sistem nakit/kredi/havale satış sayılır; Trendyol ve Kapp Express geliri platform geliridir.
      const cash = s?.sistemNakit || 0; const card = s?.sistemKredi || 0; const transfer = s?.havale || 0;
      const platform = (s?.trendyol || 0) + (s?.kappGelir || 0);
      const wholesale = saleByDate[date] || 0; // diğer cafelere toptan satış (KDV dahil)
      const gross = cash + card + transfer + wholesale + platform;
      const vat = Math.round((gross * cfg.kdvPct) / (100 + cfg.kdvPct));
      const net = gross - vat;
      const ym = date.slice(0, 7);
      const ex = exByDate[date] || [];
      // Hammadde alışı KDV dahil girilir: gider KDV hariç sayılır, ödenen KDV indirilecek KDV olur.
      const hamEx = ex.filter((e) => e.category === 'Hammadde');
      const hamGross = sum(hamEx, (e) => e.amountKurus);
      const pay = payByDate[date] || 0;
      const vatIn = sum(hamEx, (e) => e.amountKurus - Math.round((e.amountKurus * 100) / (100 + (e.kdvPct ?? 10)))) + (pay - Math.round((pay * 100) / (100 + cfg.kdvPct)));
      const ham = hamGross + pay - vatIn;
      const actual = hamMonths.has(ym) || (payMonthTotal[ym] || 0) > 0;
      const other = sum(ex.filter((e) => e.category !== 'Hammadde'), (e) => e.amountKurus);
      const cogs = actual ? ham : Math.round((net * cfg.cogsPct) / 100);
      const fee = Math.round((card * cfg.cardFeePct) / 100);
      const fixed = Math.round(fx / dim(ym));
      rows.push({
        date, has: !!s || wholesale > 0, gross, wholesale, platform, vatIn, hamGross: hamGross + pay, supplierPay: pay, cash, card, transfer, vat, net, cogs, fee, fixed, other,
        profit: net - cogs - fee - fixed - other,
        ikram: s?.ikram || 0, iptal: 0, tickets: s?.tickets || 0, note: s?.note || '',
        cogsActual: actual,
      });
    }
  }
  const t = {
    supplierPay: sum(rows, (r) => r.supplierPay || 0), gross: sum(rows, (r) => r.gross), platform: sum(rows, (r) => r.platform), wholesale: sum(rows, (r) => r.wholesale), vatIn: sum(rows, (r) => r.vatIn), hamGross: sum(rows, (r) => r.hamGross), cash: sum(rows, (r) => r.cash), card: sum(rows, (r) => r.card), transfer: sum(rows, (r) => r.transfer),
    vat: sum(rows, (r) => r.vat), net: sum(rows, (r) => r.net), cogs: sum(rows, (r) => r.cogs), fee: sum(rows, (r) => r.fee),
    fixed: sum(rows, (r) => r.fixed), other: sum(rows, (r) => r.other), profit: sum(rows, (r) => r.profit),
    ikram: sum(rows, (r) => r.ikram), iptal: sum(rows, (r) => r.iptal), tickets: sum(rows, (r) => r.tickets),
    daysWithSales: rows.filter((r) => r.has && r.gross > 0).length, dayCount: rows.length,
  };
  t.tax = Math.max(0, Math.round((t.profit * cfg.taxPct) / 100));
  t.netProfit = t.profit - t.tax;
  t.vatPayable = t.vat - t.vatIn;
  t.avgTicket = t.tickets ? Math.round((t.gross - t.wholesale - t.platform) / t.tickets) : 0;
  t.cogsRatio = t.net ? t.cogs / t.net : 0;
  return { rows, total: t, end };
}

// Katkı marjı: ödenen cironun ne kadarı sabit giderlere ve kâra kalır.
export const contributionMargin = (cfg, cardShare = 0.7) =>
  (1 - cfg.cogsPct / 100) / (1 + cfg.kdvPct / 100) - (cfg.cardFeePct / 100) * cardShare;

// Aylık başabaş ciro (ödenen, KDV dahil) ve hedef net kâr için gereken ciro.
export const breakEvenMonthly = (cfg, cardShare, extraKurus = 0) =>
  Math.round((fixedMonthly(cfg) + extraKurus) / contributionMargin(cfg, cardShare));
export const targetGrossMonthly = (cfg, cardShare, extraKurus = 0) =>
  Math.round((fixedMonthly(cfg) + extraKurus + cfg.targetNetKurus / (1 - cfg.taxPct / 100)) / contributionMargin(cfg, cardShare));

// Gider dağılımı (dönem toplamı): hammadde, komisyon, sabit kalemler, ek giderler (kategori).
export function breakdown({ rows, expenses, cfg }) {
  const out = [];
  const t = (f) => sum(rows, f);
  const sp = t((r) => r.supplierPay || 0);
  out.push({ l: sp > 0 ? 'Hammadde (toptancı ödemeleri dahil)' : 'Hammadde', v: t((r) => r.cogs) });
  out.push({ l: 'Kart komisyonu', v: t((r) => r.fee) });
  const fx = fixedMonthly(cfg) || 1;
  const fixedTotal = t((r) => r.fixed);
  cfg.fixed.forEach((f) => out.push({ l: f.name, v: Math.round((fixedTotal * (f.kurus || 0)) / fx) }));
  const dates = new Set(rows.map((r) => r.date));
  const cat = {};
  expenses.filter((e) => e.category !== 'Hammadde' && dates.has(e.date)).forEach((e) => { cat[e.category] = (cat[e.category] || 0) + e.amountKurus; });
  Object.entries(cat).forEach(([k, v]) => out.push({ l: k + ' (ek)', v }));
  return out.filter((x) => x.v > 0).sort((a, b) => b.v - a.v);
}

// Günlük satırları aylara topla (yıllık görünüm için).
export function groupMonths(rows, cfg) {
  const m = {};
  rows.forEach((r) => {
    const k = r.date.slice(5, 7);
    const o = (m[k] = m[k] || { gross: 0, net: 0, profit: 0, tickets: 0, cogs: 0, fee: 0, fixed: 0, other: 0, wholesale: 0 });
    ['gross', 'net', 'profit', 'tickets', 'cogs', 'fee', 'fixed', 'other', 'wholesale'].forEach((f) => { o[f] += r[f]; });
  });
  return Object.entries(m).map(([k, o]) => {
    const tax = Math.max(0, Math.round((o.profit * cfg.taxPct) / 100));
    return { month: Number(k), ...o, tax, netProfit: o.profit - tax };
  });
}

// Dışa aktarma (Excel için ; ayraçlı, Türkçe karakterli CSV)
export function toCsv(head, lines) {
  const esc = (v) => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return '﻿' + [head, ...lines].map((l) => l.map(esc).join(';')).join('\r\n');
}
export const kurusToTL = (k) => (k / 100).toFixed(2).replace('.', ',');

// ---------- Gün sonu formu (kasa esaslı gelir-gider) ----------
// Alanlar (kuruş): kasaNakit (elle; boşsa sistem nakit), sistemNakit, pos, sistemKredi, kasaMasraf (elle girilen), havale, kappKurye,
// trendyol, kappGelir, alisveris, fatura, personel, ikram (eski; artık stok ekranından), birakilan (ertesi güne kasada bırakılan nakit).
// Toptancı ödemesi / cari ödeme toptancı defterinden (acctLedger), avans/maaş çalışan kayıtlarından, cafe satışı toptan satış kayıtlarından otomatik gelir.
export const DAY_FIELDS = [
  ['kasaNakit', 'Kasa nakit'], ['sistemNakit', 'Sistem nakit'], ['pos', 'POS cihazı kredi'], ['sistemKredi', 'Sistem kredi'],
  ['kasaMasraf', 'Kasa günlük masrafları (elle girilen)'], ['havale', 'Havale / EFT'], ['kappKurye', 'Kapp Express kuryeden alınan nakit'],
  ['trendyol', 'Trendyol geliri'], ['kappGelir', 'Kapp Express geliri'], ['alisveris', 'Günlük alışveriş miktarı'],
  ['fatura', 'Faturalar (elektrik / su / gaz)'], ['personel', 'Personel avans / ödemesi'], ['ikram', 'İkram / zayi / fire'],
  ['birakilan', 'Ertesi güne kasada bırakılan nakit'],
];
// Kasa kuralları:
//  • Kasa masrafı (toplam) = elle girilen masraf + o gün ödenen peşin toptancı ödemeleri + cari ödemeler (otomatik, değiştirilemez).
//  • Kasa nakit ELLE girilebilir (kasadaki nakit). Boş bırakılırsa sistem nakit alınır. Kapp kurye nakit ayrıca eklenir.
//  • Toplam kasa nakit (dünün kasası dahil) = kasa nakit + Kapp kurye nakit. Dünün kasası otomatik eklenmez; kasa nakite elle yazılır.
//  • Toplam nakit gelir (cebe giren nakit para) = kasa nakit + Kapp kurye nakit.
//  • Kasa nakit = masraf ve personel ödemesi ZATEN düşülmüş elde kalan nakit; cebe kalan = kasa nakit + Kapp nakit. Günlük alışveriş alanı kaldırıldı.
//  • Cebe kalan = kasa nakit + Kapp nakit (kasa nakit, masraf ve bırakılan düşüldükten sonra elde kalan nakittir; tekrar düşülmez).
//  • Nakit farkı = kasa nakit + günlük nakit masraflar − sistem nakit (+ kasada fazla, − kasada açık). Kasa nakit masraflar düşüldükten sonraki nakit olduğundan beklenen kasa = sistem nakit − masraflar.
//  • Kredi kontrolü: POS kredi − sistem kredi (+ fazla, − açık).
//  • Gelir = kasa nakit + POS kredi + havale + Trendyol + Kapp geliri + cafe satışı. İkram/zayi/fire hesaba girmez (yalnızca stok düşer).
export function cashDay(s, led = [], devir = 0) {
  const g = (k) => s?.[k] || 0;
  const by = (kind) => led.filter((x) => x.kind === kind).reduce((a, x) => a + x.amountKurus, 0);
  const toptanci = by('toptanci'); const vadeli = by('vadeli'); const cari = by('cari'); const cafe = by('cafe');
  // Personel avans / ödemesi: o gün avans veya maaş girildiyse toplamı otomatik kullanılır (formdaki alanla çakışmaz).
  const hasStaff = led.some((x) => x.kind === 'pAvans' || x.kind === 'pMaas');
  const personelEk = by('pAvans') + by('pMaas');
  const personelEff = hasStaff ? personelEk : g('personel');
  const odemeOtomatik = toptanci + cari; // toptancıya o gün kasadan çıkan para
  const kasaMasrafEff = g('kasaMasraf') + toptanci + cari; // toptancıya yapılan ödemeler (peşin + borç ödemesi) günlük kasa masrafına otomatik eklenir; vadeli alım para çıkışı olmadığı için eklenmez. Aylık kâr hesabı ayrı hesaplanır (çift sayım olmaz)
  const kasaGirilen = g('kasaNakit') > 0 ? g('kasaNakit') : g('sistemNakit'); // elle girilen; boşsa sistem nakit
  const kasaToplamNakit = kasaGirilen + g('kappKurye'); // genel toplam nakit: kasa nakit + Kapp kurye nakdi (dünün kasası otomatik eklenmez, kasa nakit içine elle girilir)
  const kasaNakitHesap = kasaToplamNakit;
  const giderNakit = kasaMasrafEff + personelEff; // kasadan ödenen giderler: kasa nakitte ZATEN düşülmüştür (bilgi); tekrar düşülmez
  const olmasiGereken = g('sistemNakit');
  const nakitGelir = kasaGirilen + g('kappKurye'); // cebe giren nakit para
  const nakitFark = s ? kasaGirilen + kasaMasrafEff - olmasiGereken : 0; // beklenen kasa = sistem nakit − günlük nakit masraflar
  // Kasa nakit, masraflar ve ertesi güne bırakılan kasa ayrıldıktan SONRA elde kalan nakittir; bu yüzden tekrar düşülmez.
  const cebe = kasaToplamNakit;
  const sistemToplam = g('sistemNakit') + g('sistemKredi') + g('havale');
  const krediFark = g('pos') - g('sistemKredi');
  const gelir = kasaGirilen + giderNakit + g('pos') + g('havale') + g('trendyol') + g('kappGelir') + cafe;
  // Gelir: kasa nakit masraf ve personel ödemesi düşüldükten sonraki elde kalan nakittir; günün gerçek nakit satışı için bunlar geri eklenir, gider tarafında ise yeniden düşülür (iki kez düşme olmaz). Günlük alışveriş artık kullanılmıyor.
  const gider = giderNakit + g('fatura');
  return {
    sistemToplam, kasaToplam: g('pos') + kasaNakitHesap + g('havale'), fark: nakitFark + krediFark, nakitFark, krediFark, gelir, gider, net: gelir - gider,
    toptanci, vadeli, cari, cafe, personelEk, personelEff, hasStaff, odemeOtomatik, kasaMasrafEff, kasaNakitHesap, kasaToplamNakit, kasaGirilen, giderNakit, nakitGelir, banka: kasaGirilen + g('kappKurye'), nakitNet: nakitGelir, devir, olmasiGereken, cebe,
  };
}
export function cashPeriod({ from, to, days, ledger, today }) {
  const end = to > today ? today : to;
  const rows = [];
  if (end >= from) for (const date of eachDay(from, end)) {
    const s = days.find((d) => d.date === date);
    const led = ledger.filter((x) => x.date === date);
    const prev = days.find((d) => d.date === addDays(date, -1));
    const devir = prev?.birakilan || 0;
    if (!s && !led.length) { rows.push({ date, has: false, ...cashDay(null, [], devir) }); continue; }
    rows.push({ date, has: true, ...cashDay(s, led, devir), s });
  }
  const t = { banka: 0, gelir: 0, gider: 0, net: 0, sistemToplam: 0, kasaToplam: 0, toptanci: 0, vadeli: 0, cari: 0, cafe: 0, cebe: 0, personelEk: 0, kasaMasraf: 0, alisveris: 0, fatura: 0, personel: 0, ikram: 0, trendyol: 0, kappGelir: 0, kappKurye: 0, sistemNakit: 0, sistemKredi: 0, pos: 0, kasaNakit: 0, havale: 0, birakilan: 0, krediFark: 0, nakitFark: 0, nakitAcikGun: 0, krediAcikGun: 0, days: 0 };
  rows.forEach((r) => {
    ['gelir', 'gider', 'net', 'sistemToplam', 'kasaToplam', 'toptanci', 'vadeli', 'cari', 'cafe', 'krediFark', 'nakitFark'].forEach((k) => { t[k] += r[k]; });
    DAY_FIELDS.forEach(([k]) => { t[k] += r.s?.[k] || 0; });
    t.personel += r.personelEff - (r.s?.personel || 0); // günlük avans/maaş toplamı formdaki alanın yerine geçer
    if (r.has) { t.days += 1; t.cebe += r.cebe; t.banka += r.banka; }
    t.kasaNakit += r.kasaGirilen - (r.s?.kasaNakit || 0);
    if (r.nakitFark < 0) t.nakitAcikGun += 1;
    if (r.krediFark < 0) t.krediAcikGun += 1;
  });
  t.fark = t.nakitFark + t.krediFark;
  t.cariDegisim = t.vadeli - t.cari; // + ise borç arttı
  return { rows, total: t };
}
// Toptancı defteri hareket türleri. Hiçbir kayıt silinmez; hata düzeltmesi "iptal" hareketiyle yapılır.
export const LEDGER_KINDS = {
  toptanci: 'Peşin toptancı ödemesi',
  vadeli: 'Vadeli alınan ürün (borç)',
  cari: 'Cari hesap ödemesi',
  acilis: 'Açılış bakiyesi (eski borç)',
  iptal_vadeli: 'Düzeltme: yanlış girilen vadeli ürünü düş',
  iptal_cari: 'Düzeltme: yanlış girilen cari ödemeyi düş',
  iptal_toptanci: 'Düzeltme: yanlış girilen peşin ödemeyi düş',
};
// Bir hareketin etkisi: borç bakiyesi (+ borç artar) ve günlük toplamlar (toptanci / vadeli / cari).
export function ledgerDelta(kind, a) {
  const z = { balance: 0, toptanci: 0, vadeli: 0, cari: 0 };
  switch (kind) {
    case 'toptanci': return { ...z, toptanci: a };
    case 'vadeli': return { ...z, balance: a, vadeli: a };
    case 'cari': return { ...z, balance: -a, cari: a };
    case 'acilis': return { ...z, balance: a };
    case 'iptal_vadeli': return { ...z, balance: -a, vadeli: -a };
    case 'iptal_cari': return { ...z, balance: a, cari: -a };
    case 'iptal_toptanci': return { ...z, toptanci: -a };
    default: return z;
  }
}
// Ay içi toptancı özeti (hareket listesinden). borc = bu ay borç değişimi.
export function supplierSummary(ledger) {
  const m = {};
  ledger.forEach((x) => {
    const o = (m[x.supplier] = m[x.supplier] || { supplier: x.supplier, toptanci: 0, vadeli: 0, cari: 0, borc: 0 });
    const d = ledgerDelta(x.kind, x.amountKurus);
    o.toptanci += d.toptanci; o.vadeli += d.vadeli; o.cari += d.cari; o.borc += d.balance;
  });
  return Object.values(m).map((o) => ({ ...o, toplamOdeme: o.toptanci + o.cari })).sort((a, b) => b.toplamOdeme + b.vadeli - (a.toplamOdeme + a.vadeli));
}

// ---------- Çalışanlar: maaş, avans ----------
// Hiçbir kayıt silinmez; hata düzeltmesi "iptal_*" hareketiyle yapılır.
export const STAFF_KINDS = {
  avans: 'Avans (maaştan düşer)',
  maas: 'Maaş ödemesi',
  iptal_avans: 'Düzeltme: yanlış girilen avansı düş',
  iptal_maas: 'Düzeltme: yanlış girilen maaş ödemesini düş',
};
export function staffDelta(kind, a) {
  switch (kind) {
    case 'avans': return { avans: a, maas: 0 };
    case 'maas': return { avans: 0, maas: a };
    case 'iptal_avans': return { avans: -a, maas: 0 };
    case 'iptal_maas': return { avans: 0, maas: -a };
    default: return { avans: 0, maas: 0 };
  }
}
// Bir ayın bordrosu: çalışan başına maaş, o aya yazılan avanslar, ödenen maaş ve kalan.
// rows: acctAdvances belgeleri; yalnızca forMonth === month olanlar sayılır.
export function payrollMonth(emps, rows, month) {
  const mine = rows.filter((x) => x.forMonth === month);
  const out = emps.map((e) => {
    const r = mine.filter((x) => x.employeeId === e.id);
    const sum = (k) => r.filter((x) => x.kind === k).reduce((a, x) => a + x.amountKurus, 0);
    const avans = sum('avans') - sum('iptal_avans');
    const odenen = sum('maas') - sum('iptal_maas');
    const salary = e.salaryKurus || 0;
    return { ...e, salary, avans, odenen, kalan: salary - avans - odenen };
  });
  const total = out.reduce((t, x) => ({ salary: t.salary + x.salary, avans: t.avans + x.avans, odenen: t.odenen + x.odenen, kalan: t.kalan + x.kalan }), { salary: 0, avans: 0, odenen: 0, kalan: 0 });
  return { list: out, total };
}
// Aylık sabit giderdeki "Personel" satırı, tanımlı çalışanların maaş toplamıyla değiştirilir (çalışan yoksa ayardaki tutar kalır).
export function withPayrollFixed(cfg, emps) {
  const total = (emps || []).filter((e) => e.active !== false).reduce((a, e) => a + (e.salaryKurus || 0), 0);
  if (!total) return cfg;
  const has = cfg.fixed.some((f) => f.name === 'Personel');
  const fixed = has ? cfg.fixed.map((f) => (f.name === 'Personel' ? { ...f, kurus: total } : f)) : [{ name: 'Personel', kurus: total }, ...cfg.fixed];
  return { ...cfg, fixed };
}
