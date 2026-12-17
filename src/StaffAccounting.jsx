import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, increment, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';
import { audit, errText, num, parseTL, tl, todayKey } from './lib.js';
import { Notice, Spinner, useCol, useDocRT } from './ui.jsx';
import {
  CATS, DAY_FIELDS, LEDGER_KINDS, MONTHS, cashDay, cashPeriod, ledgerDelta, supplierSummary, addDays, breakEvenMonthly, breakdown, buildPeriod, dayShort, dim, groupMonths, kurusToTL, mergeCfg, monthRange, targetGrossMonthly,
  toCsv, trDayName, yearRange, withPayrollFixed,
} from './acct.js';
import { prevMonthStart } from './acct.js';
import { BarChart, HBars, LineChart } from './charts.jsx';
import StockView from './StaffStock.jsx';
import EmployeesView, { AdvanceForm, DayAdvances } from './StaffPayroll.jsx';

// Muhasebe: yalnızca müdür (admin) girdi yapar. İşletme sahibi (owner) yalnızca raporları görür.
// Asıl koruma firestore.rules içindedir; bu ekrandaki kısıtlar yalnızca arayüzdür.

const CanLedger = createContext(false);
function useRange(from0, to, ver, minDate) {
  const canLedger = useContext(CanLedger);
  const from = minDate && from0 < minDate ? minDate : from0;
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    let off = false;
    setSt({ loading: true });
    Promise.all([
      getDocs(query(collection(db, 'acctDays'), where('date', '>=', from), where('date', '<=', to))),
      getDocs(query(collection(db, 'acctExpenses'), where('date', '>=', from), where('date', '<=', to))),
      getDocs(query(collection(db, 'acctSales'), where('date', '>=', from), where('date', '<=', to))),
      getDocs(query(collection(db, 'acctLedgerDays'), where('date', '>=', from), where('date', '<=', to))),
      getDocs(query(collection(db, 'acctStaffDays'), where('date', '>=', from), where('date', '<=', to))),
      // Hareket ayrıntısını yalnızca müdür ve işletme sahibi okuyabilir (yönetici okuyamaz).
      canLedger ? getDocs(query(collection(db, 'acctLedger'), where('date', '>=', from), where('date', '<=', to))) : Promise.resolve({ docs: [] }),
    ]).then(([d, e, w, ld, sd, l]) => {
      const m = (q) => q.docs.map((x) => ({ id: x.id, ...x.data() }));
      // Günlük toplamları (toptancı ödemesi, vadeli ürün, cari ödeme) hareket gibi görünür; kim olduğu görünmez.
      const ledger = m(ld).flatMap((x) => ['toptanci', 'vadeli', 'cari'].map((k) => ({ date: x.date, kind: k, amountKurus: x[k] || 0 })));
      // Çalışanlar sekmesinden girilen avans ve maaş ödemeleri de günlük giderdir (kişi bilgisi yok).
      // Cafe satışı (toptan satış) ayrı gelirdir.
      m(w).forEach((x) => { ledger.push({ date: x.date, kind: 'cafe', amountKurus: x.amountKurus || 0 }); });
      m(sd).forEach((x) => { ledger.push({ date: x.date, kind: 'pAvans', amountKurus: x.avans || 0 }, { date: x.date, kind: 'pMaas', amountKurus: x.maas || 0 }); });
      if (!off) setSt({ days: m(d), expenses: m(e), sales: m(w), ledger, entries: m(l) });
    }).catch((err) => { if (!off) setSt({ err: errText(err) }); });
    return () => { off = true; };
  }, [from, to, ver, canLedger]);
  return st;
}

const download = (name, text) => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

const Kpi = ({ v, l, neg }) => <div className={neg ? 'kpi-neg' : ''}><b>{v}</b><small>{l}</small></div>;
const pct = (x) => '%' + (x * 100).toLocaleString('tr-TR', { maximumFractionDigits: 1 });
const parseAmt = (s) => (String(s).trim() ? parseTL(s) : 0);

export default function Accounting({ staff, editable, noReports = false }) {
  const [view, setView] = useState('gun');
  const [ver, setVer] = useState(0);
  const bump = () => setVer((v) => v + 1);
  const settingsDoc = useDocRT(() => doc(db, 'acctSettings', 'main'), [ver]);
  const emps = useCol(() => collection(db, 'employees'), [ver]);
  if (settingsDoc === undefined || emps === null) return <Spinner />;
  const rawCfg = mergeCfg(settingsDoc);
  // Çalışan tanımlıysa aylık personel gideri, çalışanların maaş toplamıdır.
  const cfg = withPayrollFixed(rawCfg, emps || []);
  // Müdür yalnızca bu ay ve önceki ayı görür (güvenlik kuralları da aynısını uygular).
  const minDate = noReports ? prevMonthStart(todayKey()) : null;
  const p = { cfg, editable, staff, ver, bump, minDate, emps };
  return (
    <CanLedger.Provider value={staff.role === 'manager' || staff.role === 'owner'}>
      <h1 className="page">{editable ? 'Muhasebe' : 'Muhasebe raporları'}</h1>
      {!editable && <p className="hint">Bu bölüm salt okunurdur. Kayıt girişini yalnızca müdür yapar.</p>}
      {(() => {
        const mgr = staff.role === 'manager' || staff.role === 'owner';
        const items = [
          ['gun', 'Günlük', 'ozet', true], ['alim', 'Alım-Satım', 'ozet', !editable], ['ay', 'Aylık', 'ozet', !noReports], ['yil', 'Yıllık', 'ozet', !noReports],
          ['kasa', 'Gelir-Gider', 'kasa', true], ['gider', 'Alış/Gider', 'kasa', editable], ['toptan', 'Cafe satışı', 'kasa', editable],
          ['tedarik', 'Toptancı', 'tedarik', true], ['giris', 'Mal girişi', 'tedarik', mgr],
          ['stok', 'Stok', 'stok', true], ['calisan', 'Çalışanlar', 'personel', true], ['ayar', 'Ayar', 'ayar', editable],
        ].filter((x) => x[3]);
        const groups = [['ozet', 'Özet'], ['kasa', 'Gelir-Gider'], ['tedarik', 'Tedarik'], ['stok', 'Stok'], ['personel', 'Personel'], ['ayar', 'Ayar']]
          .filter(([g]) => items.some((x) => x[2] === g));
        const cur = (items.find((x) => x[0] === view) || items[0])[2];
        const inGroup = items.filter((x) => x[2] === cur);
        return (
          <>
            <div className="seg seg-scroll">
              {groups.map(([g, l]) => <button key={g} type="button" className={cur === g ? 'on' : ''} onClick={() => setView(items.find((x) => x[2] === g)[0])}>{l}</button>)}
            </div>
            {inGroup.length > 1 && (
              <div className="seg seg-sm seg-scroll seg-sub">
                {inGroup.map(([id, l]) => <button key={id} type="button" className={view === id ? 'on' : ''} onClick={() => setView(id)}>{l}</button>)}
              </div>
            )}
          </>
        );
      })()}
      {view === 'gun' && <DayView {...p} />}
      {view === 'kasa' && <KasaView {...p} />}
      {view === 'tedarik' && <SupplierView {...p} />}
      {view === 'giris' && (staff.role === 'manager' || staff.role === 'owner') && <EntriesView {...p} />}
      {view === 'calisan' && <EmployeesView {...p} />}
      {view === 'stok' && <StockView {...p} />}
      {view === 'alim' && !editable && <PurchasesView {...p} />}
      {view === 'ay' && !noReports && <MonthView {...p} />}
      {view === 'yil' && !noReports && <YearView {...p} />}
      {view === 'gider' && editable && <ExpenseView {...p} />}
      {view === 'toptan' && editable && <WholesaleView {...p} />}
      {view === 'ayar' && editable && <AcctSettings {...p} cfg={rawCfg} settings={settingsDoc} />}
    </CanLedger.Provider>
  );
}

// ---------- Günlük (gün sonu formu) ----------
function DayView({ cfg, editable, staff, ver, bump, minDate, emps }) {
  const today = todayKey();
  const [day, setDay] = useState(today);
  const from = addDays(day, -13);
  const r = useRange(from, day, ver, minDate);
  const empty = () => Object.fromEntries([...DAY_FIELDS.map(([k]) => [k, '']), ['tickets', ''], ['note', '']]);
  const [f, setF] = useState(empty());
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const period = useMemo(() => (r.days ? buildPeriod({ from, to: day, days: r.days, expenses: r.expenses, sales: r.sales, ledger: r.ledger, cfg, today }) : null), [r, cfg, day, from, today]);
  const cur = period?.rows.find((x) => x.date === day);
  const dayLedger = (r.ledger || []).filter((x) => x.date === day);

  useEffect(() => {
    if (!r.days) return;
    const s = r.days.find((x) => x.date === day);
    const n = empty();
    DAY_FIELDS.forEach(([k]) => { n[k] = s?.[k] ? kurusToTL(s[k]) : ''; });
    // Personel avans / ödemesi: avans formundan girilen günlük toplam otomatik yazılır.
    const led = (r.ledger || []).filter((x) => x.date === day && (x.kind === 'pAvans' || x.kind === 'pMaas'));
    if (led.length) { const tot = led.reduce((a, x) => a + x.amountKurus, 0); n.personel = tot ? kurusToTL(tot) : ''; }
    n.tickets = s?.tickets ? String(s.tickets) : ''; n.note = s?.note || '';
    setF(n);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r.days, r.ledger, day]);

  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const vals = () => {
    const v = {};
    for (const [k] of DAY_FIELDS) {
      const x = parseAmt(f[k]);
      if (!Number.isFinite(x) || x < 0 || x > 5e9) return null;
      v[k] = x;
    }
    return v;
  };
  const devir = r.days?.find((x) => x.date === addDays(day, -1))?.birakilan || 0; // önceki günden kasada kalan nakit
  const live = vals() ? cashDay(vals(), dayLedger, devir) : null;
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    if (day > today) return setMsg('Gelecek bir güne kayıt girilemez.');
    const v = vals();
    if (!v) return setMsg('Tutarları sayı olarak yazın (örn. 12.500,50).');
    const tk = f.tickets.trim() ? Number(f.tickets) : 0;
    if (!Number.isInteger(tk) || tk < 0 || tk > 100000) return setMsg('Adisyon sayısı tam sayı olmalı.');
    setBusy(true);
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'acctDays', day), { date: day, ...v, tickets: tk, note: f.note.trim().slice(0, 300), updatedBy: staff.uid, updatedByName: staff.name, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Gün sonu ${day}: gelir ${tl(cashDay(v, dayLedger, devir).gelir)}, gider ${tl(cashDay(v, dayLedger, devir).gider)}`, day);
      await b.commit(); setOk('Kaydedildi.'); bump();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  const remove = async () => {
    if (!window.confirm(`${day} gün sonu kaydı silinsin mi?`)) return;
    setBusy(true); setMsg(''); setOk('');
    try {
      const b = writeBatch(db);
      b.delete(doc(db, 'acctDays', day));
      audit(b, staff, 'muhasebe', `Gün sonu kaydı silindi ${day}`, day);
      await b.commit(); setOk('Kayıt silindi.'); bump();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  const dif = (x) => (x === 0 ? 'Tutuyor' : x > 0 ? `Fazla ${tl(x)}` : `Açık ${tl(-x)}`);
  const cardShare = period && period.total.gross ? period.total.card / period.total.gross : 0.7;
  const beDay = Math.round(breakEvenMonthly(cfg, cardShare) / dim(day.slice(0, 7)));
  const dayRec = r.days?.find((x) => x.date === day);
  const cd = dayRec || dayLedger.length ? cashDay(dayRec, dayLedger, devir) : null;
  return (
    <>
      <input className="search" type="date" value={day} min={minDate || undefined} max={today} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Gün" />
      <Notice kind="err">{r.err}</Notice>
      {!period && !r.err && <Spinner />}
      {period && cur && (
        <>
          <p className="lead">{trDayName(day)}{cur.has ? '' : ' · bu gün için kayıt yok'}</p>
          <div className="stats stats-3">
            <Kpi v={tl(cd ? cd.gelir : 0)} l="Toplam gelir" />
            <Kpi v={tl(cd ? cd.gider : 0)} l="Toplam gider" />
            <Kpi v={tl(cd ? cd.net : 0)} l="Günlük net (gelir − gider)" neg={!!cd && cd.net < 0} />
            <Kpi v={tl(cur.profit)} l="Tahmini kâr (hammadde ve sabit gider payı dahil)" neg={cur.profit < 0} />
            <Kpi v={cur.tickets ? tl(Math.round((cur.gross - cur.wholesale - cur.platform) / cur.tickets)) : '—'} l="Ortalama sepet" />
            <Kpi v={tl(cd ? cd.cafe : 0)} l="Cafe satışı (ayrı gelir)" />
          </div>
          {cd && <p className="hint">Toplam kasa nakit {tl(cd.kasaToplamNakit)} · Nakit farkı {dif(cd.nakitFark)} · Kredi farkı (POS − sistem kredi): {dif(cd.krediFark)} · Cebe giren para {tl(cd.cebe)}</p>}
        </>
      )}
      {(
        <form className="panel" onSubmit={save}>
          <h2>Gün sonu formu{editable ? '' : ' (salt okunur)'}</h2>
          {!editable && <p className="hint">Bu günün tüm kalemlerini görebilirsiniz; değişiklik yalnızca müdür tarafından yapılır.</p>}
          <fieldset disabled={!editable} className="ro-box">
          <p className="hint">Açık sarı kâğıt formdaki gibi doldurun. Boş bırakılan alan 0 sayılır. Kasa nakit elle girilebilir (boşsa sistem nakit alınır); Kapp kurye nakit eklenerek genel toplam nakit bulunur; dünün kasasını kasa nakite kendiniz yazın. Toptancı ödemeleri bu forma yazılmaz; Toptancılar sekmesinden girilir ve o günün kasa masrafına otomatik eklenir (aylık kâr hesabında ayrıca hammadde olarak sayılır, çift sayılmaz). İkram / zayi / fire hesaba girmez; Stok sekmesinden girilir.</p>
          <div className="grid2">
            {DAY_FIELDS.filter(([k]) => k !== 'ikram' && k !== 'alisveris').map(([k, l]) => {
              if (k === 'kasaNakit') return (
                <div className="grid2 span2" key={k}>
                  <label className="field">Kasa nakit (₺)<input inputMode="decimal" value={f.kasaNakit} onChange={set('kasaNakit')} placeholder={vals() ? kurusToTL(vals().sistemNakit) : ''} /><small>Elle girebilirsiniz. Boş bırakırsanız sistem nakit alınır. Kapp kurye nakit ayrıca eklenir.</small></label>
                  <label className="field">Genel toplam nakit (Kapp dahil) (₺)<input readOnly value={live ? kurusToTL(live.kasaToplamNakit) : ''} /><small>Kasa nakit + Kapp kurye nakit. Otomatik hesaplanır. Dünün kasasını kasa nakite kendiniz yazın.</small></label>
                </div>
              );
              const auto = k === 'personel' && dayLedger.some((x) => x.kind === 'pAvans' || x.kind === 'pMaas');
              return <label className="field" key={k}>{l} (₺){auto ? ' — otomatik' : ''}<input inputMode="decimal" value={f[k]} readOnly={auto} onChange={set(k)} />{auto && <small>Avans / maaş ödemesi kayıtlarının toplamı; kendiliğinden yazılır.</small>}</label>;
            })}
            <label className="field">Adisyon sayısı<input inputMode="numeric" value={f.tickets} onChange={set('tickets')} /></label>
          </div>
          <label className="field">Açıklama / ayrıntılar<input value={f.note} maxLength={300} onChange={set('note')} /></label>
          {live && (
            <div className="panel panel-soft">
              <h3>Cebe kalan nakit</h3>
              <div className="row inc"><span>+ Kasa nakit (masraf ve bırakılan düşüldükten sonra elde kalan)</span><b>+ {tl(live.kasaGirilen)}</b></div>
              <div className="row inc"><span>+ Kapp kurye nakit</span><b>+ {tl(vals().kappKurye)}</b></div>
              <div className="row"><b>= Cebe kalan nakit</b><b className={live.cebe < 0 ? 'exp' : 'inc'}>{live.cebe < 0 ? '− ' + tl(-live.cebe) : '+ ' + tl(live.cebe)}</b></div>
              <small>Bilgi: bugünün masrafları {tl(live.giderNakit)}, ertesi güne bırakılan kasa {tl(vals().birakilan)}; kasa nakite zaten dahil olduğu için tekrar düşülmez.</small>
              <h3>Günün geliri ve gideri</h3>
              <div className="row inc"><span>+ Kasa nakit</span><b>+ {tl(live.kasaGirilen)}</b></div>
              <div className="row inc"><span>+ Kasadan ödenen masraf ve personel (kasa nakitte zaten düşülmüş, gider satırında yeniden düşer)</span><b>+ {tl(live.giderNakit)}</b></div>
              <div className="row inc"><span>+ POS kredi</span><b>+ {tl(vals().pos)}</b></div>
              <div className="row inc"><span>+ Havale / EFT</span><b>+ {tl(vals().havale)}</b></div>
              <div className="row inc"><span>+ Trendyol</span><b>+ {tl(vals().trendyol)}</b></div>
              <div className="row inc"><span>+ Kapp Express geliri</span><b>+ {tl(vals().kappGelir)}</b></div>
              <div className="row inc"><span>+ Cafe satışı</span><b>+ {tl(live.cafe)}</b></div>
              <div className="row inc"><b>= Toplam gelir</b><b>+ {tl(live.gelir)}</b></div>
              <div className="row exp"><b>= Toplam gider</b><b>− {tl(live.gider)}</b></div>
              <p className="hint">Nakit farkı (kasa nakit + günlük masraflar − sistem nakit): {dif(live.nakitFark)} · kredi (POS − sistem kredi): {dif(live.krediFark)} · Gelir {tl(live.gelir)} (cafe satışı {tl(live.cafe)} dahil) · Gider {tl(live.gider)}</p>
              <h3>Toplam nakit gelir</h3>
              <div className="row inc"><span>+ Kasa nakit</span><b>+ {tl(live.kasaGirilen)}</b></div>
              <div className="row inc"><span>+ Kapp kurye nakit</span><b>+ {tl(vals().kappKurye)}</b></div>
              <div className="row inc"><b>= Toplam nakit gelir (cebe giren nakit para)</b><b>+ {tl(live.nakitGelir)}</b></div>
              <div className="row inc"><b>Bankaya giren para (kasa nakit + Kapp nakit)</b><b>+ {tl(live.banka)}</b></div>
              <small>Kasa nakit, günlük masraflar ({tl(vals().kasaMasraf)}) ve personel avans/ödemesi ({tl(live.personelEff)}) düşüldükten sonra elde kalan nakittir; bu yüzden tekrar düşülmez.</small>
            </div>
          )}
          </fieldset>
          <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
          {editable && <button className="btn" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>}
          {editable && cur?.has && dayRec && <button type="button" className="btn btn-ghost" disabled={busy} onClick={remove}>Bu günün kaydını sil</button>}
        </form>
      )}
      {editable && <AdvanceForm emps={emps} staff={staff} date={day} bump={bump} />}
      <DayAdvances day={day} ver={ver} />
      {(() => {
        const ent = (r.entries || []).filter((x) => x.date === day);
        const sal = (r.sales || []).filter((x) => x.date === day);
        const exp = (r.expenses || []).filter((x) => x.date === day);
        if (!ent.length && !sal.length && !exp.length) return null;
        return (
          <section className="panel"><h2>Bu günün ayrıntıları</h2>
            {ent.map((x) => <div className={'row ' + (x.kind === 'vadeli' ? '' : 'exp')} key={x.id}><div><b>{x.supplier} · {x.kind === 'vadeli' ? '' : '− '}{tl(x.amountKurus)}</b><small>{LEDGER_KINDS[x.kind] || x.kind}{x.productName ? ` · ${x.productName}` : ''}{x.note ? ' · ' + x.note : ''}</small></div></div>)}
            {sal.map((x) => <div className="row inc" key={x.id}><div><b>Cafe satışı: {x.customer} · + {tl(x.amountKurus)}</b><small>{x.item}</small></div></div>)}
            {exp.map((x) => <div className="row exp" key={x.id}><div><b>{x.category} · − {tl(x.amountKurus)}</b><small>{x.note || ''}</small></div></div>)}
          </section>
        );
      })()}
      {period && (
        <section className="panel">
          <h2>Son 14 gün: toplam gelir</h2>
          <BarChart label="Son 14 günün gelir grafiği" data={period.rows.map((x) => ({ l: dayShort(x.date), v: x.gross }))} line={beDay} lineLabel="günlük başabaş" />
        </section>
      )}
    </>
  );
}

// ---------- Gelir-Gider (kasa esaslı, gün sonu formunun aylık özeti) ----------
function KasaView({ ver, minDate }) {
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [from, to] = monthRange(ym);
  const r = useRange(from, to, ver, minDate);
  const per = useMemo(() => (r.days ? cashPeriod({ from, to, days: r.days, ledger: r.ledger, today }) : null), [r, from, to, today]);
  const t = per?.total;
  const csv = () => download(`gelir-gider-${ym}.csv`, toCsv(
    ['Tarih', ...DAY_FIELDS.map(([, l]) => l), 'Toptancı ödemesi', 'Vadeli ürün', 'Cari ödeme', 'Toplam gelir', 'Toplam gider', 'Günlük net', 'Genel fark', 'Cebe alınan nakit', 'Açıklama'],
    per.rows.filter((x) => x.has).map((x) => [x.date, ...DAY_FIELDS.map(([k]) => kurusToTL(x.s?.[k] || 0)), ...[x.toptanci, x.vadeli, x.cari, x.gelir, x.gider, x.net, x.fark, x.cebe].map(kurusToTL), x.s?.note || '']),
  ));
  return (
    <>
      <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
      <Notice kind="err">{r.err}</Notice>
      {!per && !r.err && <Spinner />}
      {t && (
        <>
          <div className="stats stats-3">
            <Kpi v={tl(t.gelir)} l="Toplam gelir" />
            <Kpi v={tl(t.gider)} l="Toplam gider" />
            <Kpi v={tl(t.net)} l="Aylık net (gelir − gider)" neg={t.net < 0} />
            <Kpi v={tl(t.toptanci + t.cari)} l="Toptancılara ödenen" />
            <Kpi v={tl(t.cariDegisim)} l="Cari borç değişimi (vadeli − ödeme)" neg={t.cariDegisim > 0} />
            <Kpi v={num(t.days)} l="Kayıt girilen gün" />
          </div>
          <section className="panel">
            <h2>Gelir</h2>
            <HBars rows={[{ l: 'Sistem kredi', v: t.sistemKredi }, { l: 'Sistem nakit', v: t.sistemNakit }, { l: 'Havale / EFT', v: t.havale }, { l: 'Trendyol', v: t.trendyol }, { l: 'Kapp Express', v: t.kappGelir }, { l: 'Cafe satışı', v: t.cafe }].filter((x) => x.v > 0)} />
            {t.kappKurye > 0 && <p className="hint">Kapp Express kuryeden alınan nakit {tl(t.kappKurye)} (kasa nakide eklenir; gelir olarak Kapp Express geliri satırında sayılır).</p>}
          </section>
          <section className="panel">
            <h2>Gider ve ödemeler</h2>
            <HBars rows={[{ l: 'Kasa masrafları (elle)', v: t.kasaMasraf }, { l: 'Faturalar', v: t.fatura }, { l: 'Personel (avans / maaş)', v: t.personel }].filter((x) => x.v > 0)} />
            <p className="hint">Toptancıya yapılan ödemeler ({tl(t.toptanci + t.cari)}) günlük kasa masrafına eklenir; ayrıca aylık kâr hesabına hammadde olarak girer (çift sayılmaz). Vadeli alınan ürün ({tl(t.vadeli)}) para çıkışı olmadığı için, ikram/zayi/fire ise hesaba girmediği için toplam gidere girmez.</p>
          </section>
          <section className="panel">
            <h2>Kasa kontrolü</h2>
            <p className="hint">Genel fark {t.fark === 0 ? 'tutuyor' : t.fark > 0 ? `fazla ${tl(t.fark)}` : `açık ${tl(-t.fark)}`} · nakit açık verilen gün {t.nakitAcikGun} · kredi açık verilen gün {t.krediAcikGun}<br />Cebe giren para (ay toplamı): <b>{tl(t.cebe)}</b> · Bankaya giren para (kasa nakit + Kapp nakit): <b>{tl(t.banka)}</b></p>
          </section>
          <section className="panel">
            <div className="row"><h2>Günlük döküm</h2><button className="btn btn-sm btn-ghost" onClick={csv}>Excel (CSV) indir</button></div>
            <div className="tbl-wrap">
              <table className="acct-tbl">
                <thead><tr><th>Gün</th><th>Gelir</th><th>Gider</th><th>Net</th><th>Kasa farkı</th><th>Cebe giren</th></tr></thead>
                <tbody>
                  {per.rows.slice().reverse().map((x) => (
                    <tr key={x.date} className={x.has ? '' : 'tr-off'}>
                      <td>{dayShort(x.date)} {trDayName(x.date).slice(0, 3)}</td><td>{x.has ? tl(x.gelir) : '—'}</td><td>{x.has ? tl(x.gider) : '—'}</td>
                      <td className={x.net < 0 ? 'neg' : ''}>{x.has ? tl(x.net) : '—'}</td><td className={x.fark < 0 ? 'neg' : ''}>{x.has ? tl(x.fark) : '—'}</td><td>{x.has ? tl(x.cebe) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}

// ---------- Toptancı hesapları ----------
// Müdür: toptancı kartı, ürün, alım-satım hareketleri ve bakiyeyi girer. İşletme sahibi hepsini salt okunur görür.
// Hiçbir kayıt silinemez.
const CAT_HINT = ['Pastacı', 'Gıda', 'Kimya', 'Ambalaj', 'İçecek', 'Et / tavuk', 'Cafe'];
function SupplierView({ staff, editable, ver, bump, minDate }) {
  const today = todayKey();
  const mgmt = staff.role === 'admin' || staff.role === 'manager';
  const canLedger = staff.role === 'manager' || staff.role === 'owner';
  const [ym, setYm] = useState(today.slice(0, 7));
  const [from, to] = monthRange(ym);
  const r = useRange(from, to, ver, minDate);
  const sups = useCol(() => collection(db, 'acctSuppliers'), [ver]);
  const bals = useCol(() => collection(db, 'acctBalances'), [ver]);
  const products = useCol(() => (canLedger ? collection(db, 'acctProducts') : null), [ver, canLedger]);
  const [pid, setPid] = useState('');
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState('');
  const [date, setDate] = useState(today);
  const [sid, setSid] = useState('');
  const [kind, setKind] = useState('toptanci');
  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(null); // null | 'new' | supplier
  const [det, setDet] = useState(''); // ayrıntısı açık toptancı
  const [q, setQ] = useState(''); // toptancı arama
  const [grid, setGrid] = useState(true); // kart / liste görünümü
  if (!sups || !bals || !products) return <Spinner />;
  const purchase = kind === 'vadeli' || kind === 'toptanci';
  const prods = products.filter((p) => p.supplierId === sid && p.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const prod = prods.find((p) => p.id === pid);
  const num2 = (x) => Number(String(x).replace(',', '.'));
  const recalc = (q, pr) => { const a = num2(q); const b = parseTL(pr); if (Number.isFinite(a) && a > 0 && Number.isFinite(b) && b >= 0 && String(q).trim() && String(pr).trim()) setAmt(kurusToTL(Math.round(a * b))); };
  const pickProduct = (id) => { setPid(id); const p = prods.find((x) => x.id === id); const pr = p?.lastPriceKurus ? kurusToTL(p.lastPriceKurus) : ''; setPrice(pr); recalc(qty, pr); };
  const balOf = (id) => bals.find((b) => b.id === id)?.balanceKurus || 0;
  const list = (sups || []).slice().sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const totalDebt = list.reduce((a, s) => a + Math.max(0, balOf(s.id)), 0);
  const totalCredit = list.reduce((a, s) => a + Math.max(0, -balOf(s.id)), 0);
  const debtCount = list.filter((s) => balOf(s.id) > 0).length;
  const shown = list.filter((s) => !q.trim() || `${s.name} ${s.category || ''} ${s.contactName || ''}`.toLocaleLowerCase('tr').includes(q.trim().toLocaleLowerCase('tr')));
  const entries = (r.entries || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const sums = supplierSummary(entries);
  const prodSums = Object.values(entries.filter((x) => x.productId && (x.kind === 'vadeli' || x.kind === 'toptanci')).reduce((m, x) => { const o = (m[x.productId] = m[x.productId] || { key: x.productId, name: `${x.productName} (${x.supplier})`, unit: x.unit, qty: 0, total: 0 }); o.qty += x.quantityMilli; o.total += x.amountKurus; return m; }, {}));
  const add = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const s = list.find((x) => x.id === sid);
    const v = parseTL(amt);
    if (!s) return setMsg('Toptancıyı seçin. Yoksa önce "Yeni toptancı" ile ekleyin.');
    if (!Number.isFinite(v) || v <= 0 || v > 5e9) return setMsg('Tutarı sayı olarak yazın (örn. 8.500,00).');
    if (!date || date > today) return setMsg('Geçerli bir tarih seçin (gelecek tarih olmaz).');
    const d = ledgerDelta(kind, v);
    const extra = {};
    if (purchase && prod) {
      const q = num2(qty); const up = parseTL(price);
      if (!Number.isFinite(q) || q <= 0 || q > 1e7) return setMsg('Miktarı yazın (örn. 12,5).');
      if (!Number.isFinite(up) || up < 0 || up > 5e9) return setMsg('Birim fiyatı yazın.');
      Object.assign(extra, { productId: prod.id, productName: prod.name, unit: prod.unit, quantityMilli: Math.round(q * 1000), unitPriceKurus: up });
    }
    setBusy(true);
    try {
      const b = writeBatch(db);
      b.set(doc(collection(db, 'acctLedger')), { date, supplierId: s.id, supplier: s.name, kind, amountKurus: v, note: note.trim().slice(0, 200), ...extra, createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() });
      if (extra.productId) b.update(doc(db, 'acctProducts', extra.productId), { lastPriceKurus: extra.unitPriceKurus, lastDate: date, updatedAt: serverTimestamp() });
      b.set(doc(db, 'acctBalances', s.id), { supplierName: s.name, balanceKurus: increment(d.balance), updatedBy: staff.uid, updatedAt: serverTimestamp() }, { merge: true });
      if (kind !== 'acilis') b.set(doc(db, 'acctLedgerDays', date), { date, toptanci: increment(d.toptanci), vadeli: increment(d.vadeli), cari: increment(d.cari), updatedAt: serverTimestamp() }, { merge: true });
      audit(b, staff, 'muhasebe', `Toptancı: ${s.name} · ${LEDGER_KINDS[kind]} ${tl(v)} (${date})`, s.id);
      await b.commit(); setOk('Kaydedildi.'); setAmt(''); setNote(''); setQty(''); bump();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  const csv = () => download(`toptanci-${ym}.csv`, toCsv(['Tarih', 'Toptancı', 'Tür', 'Tutar', 'Not'], entries.map((x) => [x.date, x.supplier, LEDGER_KINDS[x.kind] || x.kind, kurusToTL(x.amountKurus), x.note || ''])));
  return (
    <>
      <section className="panel">
        <div className="row"><h2>Toptancılar <span className="badge">{list.length}</span></h2>{mgmt && <button className="btn btn-sm" onClick={() => setEdit('new')}>Yeni toptancı</button>}</div>
        <p className="hint">Cari hesaplar, borç ve avans takibi</p>
        <div className="stats stats-3">
          <Kpi v={tl(totalDebt)} l={`Toplam borcumuz · ${debtCount} toptancı`} neg />
          <div className="kpi-ok"><b>{tl(totalCredit)}</b><small>Toplam avansımız (alacak)</small></div>
          <Kpi v={String(list.length)} l="Toptancı sayısı" />
        </div>
        <div className="row sup-tools">
          <input className="search" placeholder="Toptancı ara (ad, kategori, kişi)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Toptancı ara" />
          <div className="seg seg-sm sup-seg"><button className={grid ? 'on' : ''} onClick={() => setGrid(true)}>Kart</button><button className={!grid ? 'on' : ''} onClick={() => setGrid(false)}>Liste</button></div>
        </div>
        {list.length === 0 && <p className="empty">Henüz toptancı eklenmemiş.</p>}
        {list.length > 0 && shown.length === 0 && <p className="empty">Aramaya uyan toptancı yok.</p>}
        <div className={grid ? 'sup-grid' : 'sup-list'}>
          {shown.map((s) => {
            const b = balOf(s.id);
            const tone = b > 0 ? 'debt' : b < 0 ? 'credit' : 'zero';
            return (
              <div className={`sup-card ${tone}${det === s.id ? ' sel' : ''}`} key={s.id}>
                <div className="sup-head">
                  <span className="sup-av" aria-hidden="true">{(s.name || '?').trim().slice(0, 2).toLocaleUpperCase('tr')}</span>
                  <div className="sup-name"><b>{s.name}</b><small>{[s.category, s.contactName, s.phone].filter(Boolean).join(' · ') || 'İletişim bilgisi yok'}</small></div>
                </div>
                <div className="sup-bal">
                  <small>{b > 0 ? 'KALAN BORÇ' : b < 0 ? 'KALAN AVANS' : 'BAKİYE'}</small>
                  <b>{tl(Math.abs(b))}</b>
                </div>
                {s.note && <small className="sup-note">{s.note}</small>}
                <div className="row-r sup-act">
                  {canLedger && <button className="btn btn-sm" onClick={() => { setDet(det === s.id ? '' : s.id); setSid(s.id); }}>{det === s.id ? 'Kapat' : 'Hareketler'}</button>}
                  {s.phone && <a className="btn btn-sm btn-ghost" href={`tel:${s.phone.replace(/[^+0-9]/g, '')}`}>Ara</a>}
                  {mgmt && <button className="btn btn-sm btn-ghost" onClick={() => setEdit(s)}>Düzenle</button>}
                </div>
              </div>
            );
          })}
        </div>
      </section>
      {canLedger && det && (() => {
        const sp = list.find((x) => x.id === det);
        if (!sp) return null;
        const mine = entries.filter((x) => x.supplierId === det);
        const sm = supplierSummary(mine)[0] || { toptanci: 0, vadeli: 0, cari: 0, borc: 0, toplamOdeme: 0 };
        const pm = Object.values(mine.filter((x) => x.productId && (x.kind === 'vadeli' || x.kind === 'toptanci')).reduce((m, x) => { const o = (m[x.productId] = m[x.productId] || { key: x.productId, name: x.productName, unit: x.unit, qty: 0, total: 0 }); o.qty += x.quantityMilli || 0; o.total += x.amountKurus || 0; return m; }, {}));
        const bal = balOf(sp.id);
        return (
          <section className="panel">
            <div className="row"><h2>{sp.name} — hareketler</h2><button className="btn btn-sm btn-ghost" onClick={() => setDet('')}>Kapat</button></div>
            <small>{[sp.category, sp.contactName, sp.phone, sp.address].filter(Boolean).join(' · ') || 'İletişim bilgisi yok'}</small>
            <div className="stats stats-3">
              <Kpi v={tl(bal)} l={bal > 0 ? 'Güncel borcumuz' : bal < 0 ? 'Avansımız' : 'Borç yok'} neg={bal > 0} />
              <Kpi v={tl(sm.toplamOdeme)} l="Bu ay ödenen (peşin + cari)" />
              <Kpi v={tl(sm.vadeli)} l="Bu ay vadeli alınan ürün" />
              <Kpi v={tl(sm.borc)} l="Bu ay borç değişimi" neg={sm.borc > 0} />
            </div>
            <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
            {!r.days && !r.err && <Spinner />}
            {r.days && pm.length > 0 && (
              <div className="tbl-wrap"><table className="acct-tbl">
                <thead><tr><th>Alınan ürün</th><th>Miktar</th><th>Ort. birim</th><th>Toplam</th></tr></thead>
                <tbody>{pm.map((p) => <tr key={p.key}><td>{p.name}</td><td>{(p.qty / 1000).toLocaleString('tr-TR')} {p.unit}</td><td>{p.qty ? tl(Math.round(p.total / (p.qty / 1000))) : '—'}</td><td>{tl(p.total)}</td></tr>)}</tbody>
              </table></div>
            )}
            {r.days && mine.length === 0 && <p className="empty">Bu ay bu toptancıyla hareket yok.</p>}
            {(() => {
              // Satır başına kalan bakiye: yalnızca içinde bulunulan ay için (güncel bakiyeden geriye doğru) hesaplanır.
              const live = ym === today.slice(0, 7);
              let run = bal;
              return mine.map((x) => {
                const d = ledgerDelta(x.kind, x.amountKurus);
                const after = run; run = run - d.balance;
                return (
                  <div className="row mv-row" key={x.id}>
                    <div><b>{LEDGER_KINDS[x.kind] || x.kind}</b><small>{x.date}{x.productName ? ` · ${x.productName}: ${(x.quantityMilli / 1000).toLocaleString('tr-TR')} ${x.unit} × ${tl(x.unitPriceKurus)}` : ''}{x.note ? ' · ' + x.note : ''} · {x.createdByName}</small></div>
                    <div className="row-r mv-amt">
                      <small>Borç <b className={d.balance > 0 ? 'neg' : ''}>{tl(Math.max(0, d.balance))}</b></small>
                      <small>Ödeme <b className={d.balance < 0 || d.toptanci > 0 ? 'pos' : ''}>{tl(d.balance < 0 ? -d.balance : Math.max(0, d.toptanci))}</b></small>
                      {live && <small>Kalan {tl(after)}</small>}
                    </div>
                  </div>
                );
              });
            })()}
            <small>Aşağıdaki "Toptancı hareketi ekle" formunda bu toptancı seçili. Toptancı ödemeleri o günün kasa masrafına otomatik eklenir; aylık kâr hesabında hammadde olarak sayılır.</small>
          </section>
        );
      })()}
      {edit && <SupplierForm key={edit === 'new' ? 'new' : edit.id} staff={staff} s={edit === 'new' ? null : edit} onDone={() => { setEdit(null); bump(); }} onCancel={() => setEdit(null)} />}
      {!canLedger && <p className="hint">Alım, satım ve ödeme hareketlerini yalnızca müdür görür ve girer.</p>}
      {canLedger && editable && (
        <form className="panel" onSubmit={add}>
          <h2>Toptancı hareketi ekle</h2>
          <p className="hint">Kayıtlar silinemez. Yanlış girdiyseniz "Düzeltme" türüyle ters kayıt girin; ikisi de geçmişte görünür. Eski borcu bir kez "Açılış bakiyesi" olarak girin.</p>
          <div className="grid2">
            <label className="field">Tarih<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
            <label className="field">Toptancı<select value={sid} onChange={(e) => setSid(e.target.value)}><option value="">Seçin</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
            <label className="field">Tür<select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(LEDGER_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="field">Tutar (₺, KDV dahil)<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
          </div>
          {kind.startsWith('iptal_') && <p className="note note-err">Düzeltmeyi, düzeltilen kaydın <b>kendi tarihiyle</b> girin (şu an seçili tarih: {date}). Başka bir günün tarihiyle girerseniz o günün masraf toplamı eksiye düşer ve kasa hesabı yanlış çıkar.</p>}
          {purchase && prods.length > 0 && (
            <>
              <h3>Alınan ürün (isteğe bağlı)</h3>
              <div className="grid2">
                <label className="field">Ürün<select value={pid} onChange={(e) => pickProduct(e.target.value)}><option value="">Ürün seçmeden tutar yaz</option>{prods.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.unit})</option>)}</select></label>
                {prod && <label className="field">Miktar ({prod.unit})<input inputMode="decimal" value={qty} onChange={(e) => { setQty(e.target.value); recalc(e.target.value, price); }} /></label>}
                {prod && <label className="field">Birim fiyat (₺, KDV dahil)<input inputMode="decimal" value={price} onChange={(e) => { setPrice(e.target.value); recalc(qty, e.target.value); }} /></label>}
              </div>
              {prod && <p className="hint">Toplam tutar miktar × birim fiyattan hesaplanır; gerekirse "Tutar" alanını elle düzeltebilirsiniz.</p>}
            </>
          )}
          <label className="field">Not / fatura no<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
          <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
          <button className="btn" disabled={busy}>{busy ? 'Ekleniyor…' : 'Ekle'}</button>
        </form>
      )}
      {canLedger && editable && <ProductPanel staff={staff} sups={list} products={products} sid={sid} bump={bump} />}
      {canLedger && (
        <>
          <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
          <Notice kind="err">{r.err}</Notice>
          {!r.days && !r.err && <Spinner />}
          {r.days && sums.length > 0 && (
            <section className="panel">
              <div className="row"><h2>Bu ay toptancılara göre</h2><button className="btn btn-sm btn-ghost" onClick={csv}>CSV indir</button></div>
              <div className="tbl-wrap">
                <table className="acct-tbl">
                  <thead><tr><th>Toptancı</th><th>Ödenen</th><th>Vadeli ürün</th><th>Borç değişimi</th></tr></thead>
                  <tbody>{sums.map((s) => <tr key={s.supplier}><td>{s.supplier}</td><td>{tl(s.toplamOdeme)}</td><td>{tl(s.vadeli)}</td><td className={s.borc > 0 ? 'neg' : ''}>{tl(s.borc)}</td></tr>)}</tbody>
                </table>
              </div>
            </section>
          )}
          {r.days && prodSums.length > 0 && (
            <section className="panel">
              <h2>Bu ay alınan ürünler</h2>
              <div className="tbl-wrap">
                <table className="acct-tbl">
                  <thead><tr><th>Ürün</th><th>Miktar</th><th>Ort. birim</th><th>Toplam</th></tr></thead>
                  <tbody>{prodSums.map((p) => <tr key={p.key}><td>{p.name}</td><td>{(p.qty / 1000).toLocaleString('tr-TR')} {p.unit}</td><td>{tl(Math.round(p.total / (p.qty / 1000)))}</td><td>{tl(p.total)}</td></tr>)}</tbody>
                </table>
              </div>
            </section>
          )}
          {r.days && entries.length === 0 && <p className="empty">Bu ay için hareket yok.</p>}
          {entries.map((x) => (
            <div className="row panel" key={x.id}>
              <div><b>{x.supplier} · {tl(x.amountKurus)}</b><small>{x.date} · {LEDGER_KINDS[x.kind] || x.kind}{x.productName ? ` · ${x.productName}: ${(x.quantityMilli / 1000).toLocaleString('tr-TR')} ${x.unit} × ${tl(x.unitPriceKurus)}` : ''}{x.note ? ' · ' + x.note : ''} · {x.createdByName}</small></div>
            </div>
          ))}
        </>
      )}
    </>
  );
}

// ---------- Mal girişi listesi ----------
// Toptancıdan alınan ürünlerin ve yapılan ödemelerin tarih aralığına göre listesi. Salt okunur; kayıt girişi Toptancı sekmesindedir.
const ENTRY_STATUS = { toptanci: ['Ödendi', 'ok'], vadeli: ['Ödenmedi', 'err'], cari: ['Ödeme', 'ok'], acilis: ['Açılış', 'muted'] };
function EntriesView({ ver, minDate }) {
  const today = todayKey();
  const clamp = (d) => (minDate && d < minDate ? minDate : d);
  const [from, setFrom] = useState(clamp(today.slice(0, 7) + '-01'));
  const [to, setTo] = useState(today);
  const [sid, setSid] = useState('');
  const [stat, setStat] = useState('');
  const [open, setOpen] = useState('');
  const okRange = from && to && from <= to;
  const r = useRange(okRange ? from : today, okRange ? to : today, ver, minDate);
  const sups = useCol(() => collection(db, 'acctSuppliers'), [ver]);
  const bals = useCol(() => collection(db, 'acctBalances'), [ver]);
  if (!sups || !bals) return <Spinner />;
  const list = sups.slice().sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const all = (r.entries || []).filter((x) => !x.kind.startsWith('iptal_') && x.kind !== 'acilis').filter((x) => !sid || x.supplierId === sid).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const rows = all.filter((x) => !stat || ENTRY_STATUS[x.kind]?.[0] === stat);
  // Düzeltme kayıtları toplamlara eksi olarak yansır.
  const eff = (r.entries || []).filter((x) => !sid || x.supplierId === sid);
  let alim = 0; let odenen = 0; let vadeli = 0;
  eff.forEach((x) => {
    const a = x.amountKurus || 0;
    if (x.kind === 'toptanci') { alim += a; odenen += a; }
    else if (x.kind === 'vadeli') { alim += a; vadeli += a; }
    else if (x.kind === 'cari') odenen += a;
    else if (x.kind === 'iptal_toptanci') { alim -= a; odenen -= a; }
    else if (x.kind === 'iptal_vadeli') { alim -= a; vadeli -= a; }
    else if (x.kind === 'iptal_cari') odenen -= a;
  });
  const bal = sid ? (bals.find((b) => b.id === sid)?.balanceKurus || 0) : bals.reduce((t, b) => t + Math.max(0, b.balanceKurus || 0), 0);
  const csv = () => download(`mal-girisi-${from}_${to}.csv`, toCsv(['Tarih', 'Toptancı', 'Ürün', 'Miktar', 'Birim', 'Birim fiyat', 'Tutar', 'Durum', 'Not'], rows.map((x) => [x.date, x.supplier, x.productName || '', x.quantityMilli ? x.quantityMilli / 1000 : '', x.unit || '', x.unitPriceKurus ? kurusToTL(x.unitPriceKurus) : '', kurusToTL(x.amountKurus), ENTRY_STATUS[x.kind]?.[0] || '', x.note || ''])));
  return (
    <>
      <section className="panel">
        <h2>Mal girişi <span className="badge">{rows.length}</span></h2>
        <p className="hint">Seçilen tarih aralığındaki tüm alım ve ödeme kayıtları. Yeni kayıt Toptancı sekmesinden girilir.</p>
        <div className="grid2">
          <label className="field">Başlangıç<input type="date" value={from} min={minDate || undefined} max={today} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
          <label className="field">Bitiş<input type="date" value={to} min={minDate || undefined} max={today} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
          <label className="field">Toptancı<select value={sid} onChange={(e) => setSid(e.target.value)}><option value="">Tüm toptancılar</option>{list.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label className="field">Durum<select value={stat} onChange={(e) => setStat(e.target.value)}><option value="">Hepsi</option><option>Ödendi</option><option>Ödenmedi</option><option>Ödeme</option></select></label>
        </div>
        {!okRange && <Notice kind="err">Başlangıç tarihi bitişten sonra olamaz.</Notice>}
        <Notice kind="err">{r.err}</Notice>
        {!r.days && !r.err && <Spinner />}
      </section>
      {r.days && (
        <>
          <div className="stats stats-3">
            <Kpi v={String(all.length)} l="Toplam işlem" />
            <Kpi v={tl(alim)} l="Toplam alım (peşin + vadeli)" />
            <Kpi v={tl(odenen)} l="Ödenen (peşin + cari ödeme)" />
            <Kpi v={tl(vadeli)} l="Vadeli (borca yazılan)" neg={vadeli > 0} />
            <Kpi v={tl(bal)} l={sid ? 'Bu toptancıya güncel borcumuz' : 'Toplam güncel borcumuz'} neg={bal > 0} />
          </div>
          <section className="panel">
            <div className="row"><h2>Kayıtlar</h2><button className="btn btn-sm btn-ghost" onClick={csv} disabled={rows.length === 0}>Excel (CSV)</button></div>
            {rows.length === 0 && <p className="empty">Bu aralıkta kayıt yok.</p>}
            {rows.map((x) => {
              const [lab, tone] = ENTRY_STATUS[x.kind] || ['—', 'muted'];
              return (
                <div className="entry-row" key={x.id}>
                  <button type="button" className="entry-main" onClick={() => setOpen(open === x.id ? '' : x.id)} aria-expanded={open === x.id}>
                    <span className="entry-date">{x.date.split('-').reverse().join('.')}</span>
                    <span className="entry-what"><b>{x.productName ? `${(x.quantityMilli / 1000).toLocaleString('tr-TR')} ${x.unit} ${x.productName}` : LEDGER_KINDS[x.kind] || x.kind}</b><small>{x.supplier}</small></span>
                    <span className="entry-amt"><b>{tl(x.amountKurus)}</b><i className={`pill pill-${tone}`}>{lab}</i></span>
                  </button>
                  {open === x.id && (
                    <div className="entry-more">
                      <small>Tür: {LEDGER_KINDS[x.kind] || x.kind}</small>
                      {x.productName && <small>Ürün: {x.productName} · {(x.quantityMilli / 1000).toLocaleString('tr-TR')} {x.unit} × {tl(x.unitPriceKurus)}</small>}
                      {x.note && <small>Not: {x.note}</small>}
                      <small>Giren: {x.createdByName}</small>
                    </div>
                  )}
                </div>
              );
            })}
            <div className="entry-total"><span>Listelenen alımlar</span><b>{tl(rows.filter((x) => x.kind === 'toptanci' || x.kind === 'vadeli').reduce((t, x) => t + (x.amountKurus || 0), 0))}</b></div>
            <div className="entry-total entry-total-2"><span>Listelenen cari ödemeler</span><b>{tl(rows.filter((x) => x.kind === 'cari').reduce((t, x) => t + (x.amountKurus || 0), 0))}</b></div>
          </section>
        </>
      )}
    </>
  );
}

const UNITS = ['kg', 'gr', 'adet', 'lt', 'paket', 'koli', 'kasa', 'düzine'];
function ProductPanel({ staff, sups, products, sid, bump }) {
  const [name, setName] = useState('');
  const [unit, setUnit] = useState('kg');
  const [kdv, setKdv] = useState(10);
  const [price, setPrice] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const sup = sups.find((s) => s.id === sid);
  const mine = products.filter((p) => p.supplierId === sid).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const add = async (e) => {
    e.preventDefault(); setMsg('');
    if (!sup) return setMsg('Önce yukarıdaki formdan toptancıyı seçin.');
    if (name.trim().length < 2) return setMsg('Ürün adını yazın.');
    if (mine.some((p) => p.name.toLowerCase() === name.trim().toLowerCase())) return setMsg('Bu ürün zaten tanımlı.');
    const pr = price.trim() ? parseTL(price) : 0;
    if (!Number.isFinite(pr) || pr < 0 || pr > 5e9) return setMsg('Fiyatı sayı olarak yazın.');
    setBusy(true);
    try {
      const b = writeBatch(db);
      b.set(doc(collection(db, 'acctProducts')), { supplierId: sup.id, supplierName: sup.name, name: name.trim().slice(0, 80), unit, kdvPct: kdv, lastPriceKurus: pr, active: true, createdBy: staff.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Ürün tanımlandı: ${sup.name} · ${name.trim()} (${unit})`, sup.id);
      await b.commit(); setName(''); setPrice(''); bump();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  const toggle = async (p) => {
    try {
      const b = writeBatch(db);
      b.update(doc(db, 'acctProducts', p.id), { active: p.active === false, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Ürün ${p.active === false ? 'aktif' : 'pasif'}: ${p.supplierName} · ${p.name}`, p.id);
      await b.commit(); bump();
    } catch (err) { setMsg(errText(err)); }
  };
  return (
    <form className="panel" onSubmit={add}>
      <h2>Toptancıya özel ürün (hammadde) tanımla</h2>
      <p className="hint">{sup ? `Seçili toptancı: ${sup.name}` : 'Yukarıdaki "Toptancı hareketi ekle" formunda önce toptancıyı seçin.'} Ürünler silinmez, kullanmadığınızı pasife alırsınız.</p>
      <div className="grid2">
        <label className="field">Ürün adı<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Birim<select value={unit} onChange={(e) => setUnit(e.target.value)}>{UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
        <label className="field">KDV oranı<select value={kdv} onChange={(e) => setKdv(Number(e.target.value))}>{KDV_OPTS.map((k) => <option key={k} value={k}>%{k}</option>)}</select></label>
        <label className="field">Güncel birim fiyat (₺, isteğe bağlı)<input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} /></label>
      </div>
      <Notice kind="err">{msg}</Notice>
      <button className="btn" disabled={busy}>{busy ? 'Ekleniyor…' : 'Ürün ekle'}</button>
      {mine.map((p) => (
        <div className="row" key={p.id}>
          <div><b>{p.name} ({p.unit}){p.active === false ? ' · pasif' : ''}</b><small>KDV %{p.kdvPct}{p.lastPriceKurus ? ` · son fiyat ${tl(p.lastPriceKurus)}${p.lastDate ? ' (' + p.lastDate + ')' : ''}` : ''}</small></div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => toggle(p)}>{p.active === false ? 'Aktif et' : 'Pasife al'}</button>
        </div>
      ))}
    </form>
  );
}

function SupplierForm({ staff, s, onDone, onCancel }) {
  const [f, setF] = useState({ name: s?.name || '', category: s?.category || '', contactName: s?.contactName || '', phone: s?.phone || '', address: s?.address || '', note: s?.note || '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setMsg('');
    if (f.name.trim().length < 2) return setMsg('Toptancı adını yazın.');
    setBusy(true);
    try {
      const b = writeBatch(db);
      const data = { name: s ? s.name : f.name.trim().slice(0, 60), category: f.category.trim().slice(0, 30), contactName: f.contactName.trim().slice(0, 60), phone: f.phone.trim().slice(0, 25), address: f.address.trim().slice(0, 200), note: f.note.trim().slice(0, 200), updatedAt: serverTimestamp() };
      if (s) b.update(doc(db, 'acctSuppliers', s.id), data);
      else b.set(doc(collection(db, 'acctSuppliers')), { ...data, createdBy: staff.uid, createdAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Toptancı kartı ${s ? 'güncellendi' : 'eklendi'}: ${data.name}`, s?.id || '');
      await b.commit(); onDone();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>{s ? `${s.name} bilgileri` : 'Yeni toptancı'}</h2>
      <div className="grid2">
        <label className="field">Toptancı adı<input value={f.name} maxLength={60} disabled={!!s} onChange={set('name')} /></label>
        <label className="field">Kategori<input list="sup-cats" value={f.category} maxLength={30} onChange={set('category')} /></label>
        <label className="field">Yetkili kişi<input value={f.contactName} maxLength={60} onChange={set('contactName')} /></label>
        <label className="field">Telefon<input inputMode="tel" value={f.phone} maxLength={25} onChange={set('phone')} /></label>
      </div>
      <datalist id="sup-cats">{CAT_HINT.map((c) => <option key={c} value={c} />)}</datalist>
      <label className="field">Adres<input value={f.address} maxLength={200} onChange={set('address')} /></label>
      <label className="field">Not<input value={f.note} maxLength={200} onChange={set('note')} /></label>
      {s && <p className="hint">Toptancı adı sonradan değiştirilemez (kayıtlar bu isimle tutulur). Silme yoktur.</p>}
      <Notice kind="err">{msg}</Notice>
      <button className="btn" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      <button type="button" className="btn btn-ghost" onClick={onCancel}>Vazgeç</button>
    </form>
  );
}

// ---------- Alım-Satım listesi (işletme sahibi, salt okunur) ----------
function PurchasesView({ ver }) {
  const today = todayKey();
  const [mode, setMode] = useState('ay');
  const [ym, setYm] = useState(today.slice(0, 7));
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [from, to] = mode === 'ay' ? monthRange(ym) : yearRange(year);
  const r = useRange(from, to, ver, null);
  const entries = (r.entries || []).filter((x) => x.kind === 'vadeli' || x.kind === 'toptanci').sort((a, b) => (a.date < b.date ? 1 : -1));
  const withProd = entries.filter((x) => x.productId);
  const prodSums = Object.values(withProd.reduce((m, x) => { const o = (m[x.productId] = m[x.productId] || { key: x.productId, name: x.productName, sup: x.supplier, unit: x.unit, qty: 0, total: 0 }); o.qty += x.quantityMilli; o.total += x.amountKurus; return m; }, {})).sort((a, b) => b.total - a.total);
  const supSums = Object.entries(entries.reduce((m, x) => { m[x.supplier] = (m[x.supplier] || 0) + x.amountKurus; return m; }, {})).map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v);
  const ham = (r.expenses || []).filter((x) => x.category === 'Hammadde').sort((a, b) => (a.date < b.date ? 1 : -1));
  const other = (r.expenses || []).filter((x) => x.category !== 'Hammadde').sort((a, b) => (a.date < b.date ? 1 : -1));
  const sales = (r.sales || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const cafes = Object.entries(sales.reduce((m, x) => { m[x.customer] = (m[x.customer] || 0) + x.amountKurus; return m; }, {})).map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v);
  const csv = () => download(`alimlar-${mode === 'ay' ? ym : year}.csv`, toCsv(['Tarih', 'Toptancı', 'Tür', 'Ürün', 'Miktar', 'Birim', 'Birim fiyat', 'Toplam', 'Not'],
    entries.map((x) => [x.date, x.supplier, LEDGER_KINDS[x.kind], x.productName || '', x.quantityMilli ? x.quantityMilli / 1000 : '', x.unit || '', x.unitPriceKurus ? kurusToTL(x.unitPriceKurus) : '', kurusToTL(x.amountKurus), x.note || ''])));
  return (
    <>
      <div className="seg seg-sm">
        <button className={mode === 'ay' ? 'on' : ''} onClick={() => setMode('ay')}>Aylık</button>
        <button className={mode === 'yil' ? 'on' : ''} onClick={() => setMode('yil')}>Yıllık</button>
      </div>
      {mode === 'ay'
        ? <input className="search" type="month" value={ym} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
        : <div className="seg seg-sm"><button onClick={() => setYear(year - 1)} aria-label="Önceki yıl">‹</button><button className="on" disabled>{year}</button><button onClick={() => setYear(year + 1)} disabled={year >= Number(today.slice(0, 4))} aria-label="Sonraki yıl">›</button></div>}
      <Notice kind="err">{r.err}</Notice>
      {!r.days && !r.err && <Spinner />}
      {r.days && (
        <>
          <div className="stats stats-3">
            <Kpi v={tl(entries.reduce((a, x) => a + x.amountKurus, 0))} l="Toptancıdan alım toplamı" />
            <Kpi v={tl(ham.reduce((a, x) => a + x.amountKurus, 0))} l="Hammadde alışı (KDV dahil)" />
            <Kpi v={tl(sales.reduce((a, x) => a + x.amountKurus, 0))} l="Cafelere satış" />
          </div>
          <section className="panel">
            <div className="row"><h2>Neyi ne kadar aldık</h2><button className="btn btn-sm btn-ghost" onClick={csv}>Excel (CSV) indir</button></div>
            {prodSums.length === 0 ? <p className="empty">Bu dönemde ürün bazlı alım kaydı yok.</p> : (
              <div className="tbl-wrap"><table className="acct-tbl">
                <thead><tr><th>Ürün (toptancı)</th><th>Miktar</th><th>Ort. birim</th><th>Toplam</th></tr></thead>
                <tbody>{prodSums.map((p) => <tr key={p.key}><td>{p.name} ({p.sup})</td><td>{(p.qty / 1000).toLocaleString('tr-TR')} {p.unit}</td><td>{tl(Math.round(p.total / (p.qty / 1000)))}</td><td>{tl(p.total)}</td></tr>)}</tbody>
              </table></div>
            )}
          </section>
          {supSums.length > 0 && <section className="panel"><h2>Toptancılara göre alım</h2><HBars rows={supSums} /></section>}
          <section className="panel">
            <h2>Alım listesi</h2>
            {entries.length === 0 && <p className="empty">Kayıt yok.</p>}
            <div className="tbl-wrap"><table className="acct-tbl">
              <thead><tr><th>Tarih</th><th>Toptancı</th><th>Ürün</th><th>Miktar</th><th>Birim fiyat</th><th>Tutar</th></tr></thead>
              <tbody>{entries.map((x) => <tr key={x.id}><td>{x.date.slice(5)}</td><td>{x.supplier}</td><td>{x.productName || '—'}</td><td>{x.quantityMilli ? `${(x.quantityMilli / 1000).toLocaleString('tr-TR')} ${x.unit}` : '—'}</td><td>{x.unitPriceKurus ? tl(x.unitPriceKurus) : '—'}</td><td>{tl(x.amountKurus)}</td></tr>)}</tbody>
            </table></div>
          </section>
          <section className="panel">
            <h2>Hammadde alışları (KDV dahil)</h2>
            {ham.length === 0 && <p className="empty">Kayıt yok.</p>}
            {ham.map((x) => <div className="row" key={x.id}><div><b>{tl(x.amountKurus)} (KDV %{x.kdvPct ?? 10})</b><small>{x.date}{x.note ? ' · ' + x.note : ''}</small></div></div>)}
          </section>
          {other.length > 0 && (
            <section className="panel">
              <h2>Diğer giderler</h2>
              {other.map((x) => <div className="row" key={x.id}><div><b>{x.category} · {tl(x.amountKurus)}</b><small>{x.date}{x.note ? ' · ' + x.note : ''}</small></div></div>)}
            </section>
          )}
          <section className="panel">
            <h2>Cafelere satış</h2>
            {cafes.length > 0 && <HBars rows={cafes} />}
            {sales.length === 0 && <p className="empty">Kayıt yok.</p>}
            {sales.map((x) => <div className="row" key={x.id}><div><b>{x.customer} · {tl(x.amountKurus)}</b><small>{x.date}{x.item ? ' · ' + x.item : ''}</small></div></div>)}
          </section>
        </>
      )}
    </>
  );
}

// ---------- Aylık ----------
function MonthView({ cfg, ver }) {
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [from, to] = monthRange(ym);
  const r = useRange(from, to, ver);
  const period = useMemo(() => (r.days ? buildPeriod({ from, to, days: r.days, expenses: r.expenses, sales: r.sales, ledger: r.ledger, cfg, today }) : null), [r, cfg, from, to, today]);
  if (r.err) return <><input className="search" type="month" value={ym} onChange={(e) => e.target.value && setYm(e.target.value)} /><Notice kind="err">{r.err}</Notice></>;
  const t = period?.total;
  const cardShare = t && t.gross ? t.card / t.gross : 0.7;
  const extra = t ? t.other : 0;
  const be = breakEvenMonthly(cfg, cardShare);
  const goal = targetGrossMonthly(cfg, cardShare);
  const rows = period?.rows || [];
  let cum = 0;
  const cumPts = rows.map((x) => { cum += x.profit; return { l: dayShort(x.date), v: cum }; });
  const prog = t ? Math.max(0, Math.min(1, t.netProfit / cfg.targetNetKurus)) : 0;
  const csv = () => download(`muhasebe-${ym}.csv`, toCsv(
    ['Tarih', 'Nakit', 'Kart', 'Havale', 'Toptan', 'Brüt ciro', 'KDV', 'Net satış', 'Hammadde', 'Komisyon', 'Sabit gider payı', 'Ek gider', 'Kâr (vergi öncesi)', 'Adisyon', 'İkram', 'İptal'],
    rows.map((x) => [x.date, ...[x.cash, x.card, x.transfer, x.wholesale, x.gross, x.vat, x.net, x.cogs, x.fee, x.fixed, x.other, x.profit].map(kurusToTL), x.tickets, kurusToTL(x.ikram), kurusToTL(x.iptal)]),
  ));
  return (
    <>
      <input className="search" type="month" value={ym} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
      {!period && <Spinner />}
      {t && (
        <>
          <div className="stats stats-3">
            <Kpi v={tl(t.gross)} l="Ödenen ciro (KDV dahil)" />
            <Kpi v={tl(t.net)} l="Net satış" />
            <Kpi v={tl(t.profit)} l="Kâr (vergi öncesi)" neg={t.profit < 0} />
            <Kpi v={tl(t.tax)} l={`Tahmini gelir vergisi (%${cfg.taxPct})`} />
            <Kpi v={tl(t.netProfit)} l="Net kâr" neg={t.netProfit < 0} />
            <Kpi v={tl(t.vatPayable)} l={`Ödenecek KDV (satış ${tl(t.vat)} − alış ${tl(t.vatIn)})`} />
            <Kpi v={tl(t.wholesale)} l="Toptan satış (diğer cafeler)" />
            <Kpi v={tl(t.hamGross)} l="Hammadde alışı (KDV dahil)" />
            <Kpi v={tl(t.supplierPay)} l="Bu dönem toptancılara ödenen" />
          </div>
          <section className="panel">
            <h2>Hedef: aylık net kâr {tl(cfg.targetNetKurus)}</h2>
            <div className="bar" role="progressbar" aria-valuenow={Math.round(prog * 100)} aria-valuemin="0" aria-valuemax="100"><i style={{ width: prog * 100 + '%' }} /></div>
            <p className="hint">Ulaşılan: {tl(t.netProfit)} (%{Math.round(prog * 100)}). Bu hedef için ayda yaklaşık {tl(goal)}, başabaş için {tl(be)} ödenen ciro gerekir. Bu ay {tl(t.gross)}.</p>
          </section>
          <div className="stats stats-3">
            <Kpi v={num(t.tickets)} l="Adisyon" />
            <Kpi v={t.tickets ? tl(t.avgTicket) : '—'} l="Ortalama sepet" />
            <Kpi v={pct(t.cogsRatio)} l={rows.some((x) => x.cogsActual) ? 'Hammadde / net satış (gerçek alış)' : 'Hammadde / net satış (tahmin)'} />
            <Kpi v={num(t.daysWithSales)} l="Satış kaydı olan gün" />
          </div>
          <section className="panel">
            <h2>Günlere göre ödenen ciro</h2>
            <BarChart label="Günlük ödenen ciro grafiği" data={rows.map((x) => ({ l: dayShort(x.date), v: x.gross }))} line={Math.round(be / dim(ym))} lineLabel="günlük başabaş" />
          </section>
          <section className="panel">
            <h2>Birikimli kâr (vergi öncesi)</h2>
            <LineChart label="Birikimli kâr grafiği" points={cumPts} />
          </section>
          <section className="panel">
            <h2>Gider dağılımı</h2>
            <HBars rows={breakdown({ rows, expenses: r.expenses, cfg })} />
            <p className="hint">Sabit giderler aylık tutarın gün sayısına bölünmüş payıdır. Hammadde için o ay "Hammadde" gideri girildiyse veya toptancıya ödeme yapıldıysa gerçek alış (toptancı ödemeleri + girilen hammadde gideri; aynı alışı iki yerde girmeyin), girilmediyse net satışın %{cfg.cogsPct}'i kullanılır.</p>
          </section>
          <section className="panel">
            <h2>Ödeme yöntemi</h2>
            <HBars rows={[{ l: 'Kredi kartı', v: t.card }, { l: 'Nakit', v: t.cash }, { l: 'Havale / diğer', v: t.transfer }, { l: 'Toptan (cafeler)', v: t.wholesale }, { l: 'Trendyol / Kapp', v: t.platform }].filter((x) => x.v > 0)} />
            {extra > 0 && <p className="hint">Ek gider toplamı: {tl(extra)}</p>}
          </section>
          <section className="panel">
            <div className="row"><h2>Günlük döküm</h2><button className="btn btn-sm btn-ghost" onClick={csv}>Excel (CSV) indir</button></div>
            <div className="tbl-wrap">
              <table className="acct-tbl">
                <thead><tr><th>Gün</th><th>Ciro</th><th>Adisyon</th><th>Net satış</th><th>Kâr</th></tr></thead>
                <tbody>
                  {rows.slice().reverse().map((x) => (
                    <tr key={x.date} className={x.has ? '' : 'tr-off'}>
                      <td>{dayShort(x.date)} {trDayName(x.date).slice(0, 3)}</td><td>{x.has ? tl(x.gross) : '—'}</td><td>{x.tickets || '—'}</td>
                      <td>{x.has ? tl(x.net) : '—'}</td><td className={x.profit < 0 ? 'neg' : ''}>{tl(x.profit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </>
  );
}

// ---------- Yıllık ----------
function YearView({ cfg, ver }) {
  const today = todayKey();
  const [year, setYear] = useState(Number(today.slice(0, 4)));
  const [from, to] = yearRange(year);
  const r = useRange(from, to, ver);
  const period = useMemo(() => (r.days ? buildPeriod({ from, to, days: r.days, expenses: r.expenses, sales: r.sales, ledger: r.ledger, cfg, today }) : null), [r, cfg, from, to, today]);
  const months = useMemo(() => (period ? groupMonths(period.rows, cfg) : []), [period, cfg]);
  const t = period?.total;
  const byMonth = (m) => months.find((x) => x.month === m);
  const csv = () => download(`muhasebe-${year}.csv`, toCsv(
    ['Ay', 'Toptan', 'Ciro', 'Net satış', 'Hammadde', 'Komisyon', 'Sabit gider', 'Ek gider', 'Kâr (vergi öncesi)', 'Tahmini vergi', 'Net kâr', 'Adisyon'],
    months.map((m) => [MONTHS[m.month - 1], ...[m.wholesale, m.gross, m.net, m.cogs, m.fee, m.fixed, m.other, m.profit, m.tax, m.netProfit].map(kurusToTL), m.tickets]),
  ));
  return (
    <>
      <div className="seg seg-sm">
        <button onClick={() => setYear(year - 1)} aria-label="Önceki yıl">‹</button>
        <button className="on" disabled>{year}</button>
        <button onClick={() => setYear(year + 1)} disabled={year >= Number(today.slice(0, 4))} aria-label="Sonraki yıl">›</button>
      </div>
      <Notice kind="err">{r.err}</Notice>
      {!period && !r.err && <Spinner />}
      {t && (
        <>
          <div className="stats stats-3">
            <Kpi v={tl(t.gross)} l="Yıllık ödenen ciro" />
            <Kpi v={tl(t.profit)} l="Kâr (vergi öncesi)" neg={t.profit < 0} />
            <Kpi v={tl(t.netProfit)} l="Net kâr" neg={t.netProfit < 0} />
            <Kpi v={tl(t.vatPayable)} l="Ödenecek KDV (tahmini)" />
            <Kpi v={tl(t.wholesale)} l="Toptan satış" />
            <Kpi v={num(t.tickets)} l="Adisyon" />
            <Kpi v={t.tickets ? tl(t.avgTicket) : '—'} l="Ortalama sepet" />
          </div>
          <section className="panel">
            <h2>Aylık ödenen ciro</h2>
            <BarChart label="Aylık ciro grafiği" data={MONTHS.map((n, i) => ({ l: n.slice(0, 3), v: byMonth(i + 1)?.gross || 0 }))} />
          </section>
          <section className="panel">
            <h2>Aylık net kâr</h2>
            <BarChart label="Aylık net kâr grafiği" data={MONTHS.map((n, i) => ({ l: n.slice(0, 3), v: byMonth(i + 1)?.netProfit || 0 }))} line={cfg.targetNetKurus} lineLabel="hedef" />
          </section>
          <section className="panel">
            <div className="row"><h2>Aylık döküm</h2><button className="btn btn-sm btn-ghost" onClick={csv}>Excel (CSV) indir</button></div>
            <div className="tbl-wrap">
              <table className="acct-tbl">
                <thead><tr><th>Ay</th><th>Ciro</th><th>Kâr</th><th>Net kâr</th></tr></thead>
                <tbody>
                  {months.slice().reverse().map((m) => (
                    <tr key={m.month}><td>{MONTHS[m.month - 1]}</td><td>{tl(m.gross)}</td><td className={m.profit < 0 ? 'neg' : ''}>{tl(m.profit)}</td><td className={m.netProfit < 0 ? 'neg' : ''}>{tl(m.netProfit)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="hint">Aylık vergi her ay ayrı hesaplanan bir tahmindir; gerçek gelir vergisi yıl sonunda toplam kâr üzerinden beyan edilir (yıllık toplam: {tl(t.tax)}). Kesin hesap için mali müşavirinize danışın.</p>
          </section>
        </>
      )}
    </>
  );
}

// ---------- Alış / gider girişi (müdür) ----------
const KDV_OPTS = [1, 10, 20];
function ExpenseView({ cfg, staff, ver, bump, minDate }) {
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [from, to] = monthRange(ym);
  const r = useRange(from, to, ver, minDate);
  const [date, setDate] = useState(today);
  const [cat, setCat] = useState('Hammadde');
  const [kdv, setKdv] = useState(10);
  const [amt, setAmt] = useState('');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const isHam = cat === 'Hammadde';
  const add = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const v = parseTL(amt);
    if (!Number.isFinite(v) || v <= 0 || v > 5e9) return setMsg('Tutarı sayı olarak yazın (örn. 4.500,00).');
    if (!date || date > today) return setMsg('Geçerli bir tarih seçin (gelecek tarih olmaz).');
    setBusy(true);
    try {
      const b = writeBatch(db);
      const data = { date, category: cat, amountKurus: v, note: note.trim().slice(0, 200), createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() };
      if (isHam) data.kdvPct = kdv;
      b.set(doc(collection(db, 'acctExpenses')), data);
      audit(b, staff, 'muhasebe', `${isHam ? 'Hammadde alışı (KDV dahil)' : 'Gider'}: ${cat} ${tl(v)} (${date})`, '');
      await b.commit(); setOk('Kaydedildi.'); setAmt(''); setNote(''); bump();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  const del = async (x) => {
    if (!window.confirm(`${x.category} ${tl(x.amountKurus)} kaydı silinsin mi?`)) return;
    try {
      const b = writeBatch(db);
      b.delete(doc(db, 'acctExpenses', x.id));
      audit(b, staff, 'muhasebe', `Alış/gider silindi: ${x.category} ${tl(x.amountKurus)} (${x.date})`, x.id);
      await b.commit(); bump();
    } catch (err) { setMsg(errText(err)); }
  };
  const list = (r.expenses || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const hamTotal = list.filter((x) => x.category === 'Hammadde').reduce((a, x) => a + x.amountKurus, 0);
  return (
    <>
      <form className="panel" onSubmit={add}>
        <h2>Alış / gider ekle</h2>
        <p className="hint">Aldığınız her hammaddeyi faturadaki <b>KDV dahil</b> tutarla girin. Kâr hesabında KDV hariç tutar gider sayılır, ödediğiniz KDV ise "ödenecek KDV"den düşülür. Personel, kira, elektrik, su ve muhasebe gibi sabit giderler her ay otomatik sayılır ({tl(cfg.fixed.reduce((a, f) => a + f.kurus, 0))}); bunları burada yeniden girmeyin.</p>
        <div className="grid2">
          <label className="field">Tarih<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="field">Kategori<select value={cat} onChange={(e) => setCat(e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label className="field">Tutar (₺){isHam ? ' — KDV dahil' : ''}<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
          {isHam && <label className="field">KDV oranı<select value={kdv} onChange={(e) => setKdv(Number(e.target.value))}>{KDV_OPTS.map((k) => <option key={k} value={k}>%{k}</option>)}</select></label>}
          <label className="field">Not / satıcı<input value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></label>
        </div>
        <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
        <button className="btn" disabled={busy}>{busy ? 'Ekleniyor…' : 'Ekle'}</button>
      </form>
      <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
      <Notice kind="err">{r.err}</Notice>
      {!r.days && !r.err && <Spinner />}
      {r.days && <p className="hint">Bu ay hammadde alışı (KDV dahil): <b>{tl(hamTotal)}</b></p>}
      {r.days && list.length === 0 && <p className="empty">Bu ay için kayıt yok.</p>}
      {list.map((x) => (
        <div className="row panel" key={x.id}>
          <div><b>{x.category} · {tl(x.amountKurus)}{x.category === 'Hammadde' ? ` (KDV %${x.kdvPct ?? 10} dahil)` : ''}</b><small>{x.date}{x.note ? ' · ' + x.note : ''} · {x.createdByName}</small></div>
          <button className="btn btn-sm btn-ghost" onClick={() => del(x)}>Sil</button>
        </div>
      ))}
    </>
  );
}

// ---------- Toptan satış: diğer cafelere verilen ürünler (müdür) ----------
function WholesaleView({ staff, ver, bump, minDate }) {
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const [from, to] = monthRange(ym);
  const r = useRange(from, to, ver, minDate);
  const [date, setDate] = useState(today);
  const [who, setWho] = useState('');
  const [what, setWhat] = useState('');
  const [amt, setAmt] = useState('');
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const v = parseTL(amt);
    if (!who.trim()) return setMsg('Cafe adını yazın.');
    if (!Number.isFinite(v) || v <= 0 || v > 5e9) return setMsg('Tutarı sayı olarak yazın (örn. 3.200,00).');
    if (!date || date > today) return setMsg('Geçerli bir tarih seçin (gelecek tarih olmaz).');
    setBusy(true);
    try {
      const b = writeBatch(db);
      b.set(doc(collection(db, 'acctSales')), { date, customer: who.trim().slice(0, 60), item: what.trim().slice(0, 120), amountKurus: v, createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Toptan satış: ${who.trim()} ${tl(v)} (${date})`, '');
      await b.commit(); setOk('Kaydedildi.'); setAmt(''); setWhat(''); bump();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  const del = async (x) => {
    if (!window.confirm(`${x.customer} ${tl(x.amountKurus)} kaydı silinsin mi?`)) return;
    try {
      const b = writeBatch(db);
      b.delete(doc(db, 'acctSales', x.id));
      audit(b, staff, 'muhasebe', `Toptan satış silindi: ${x.customer} ${tl(x.amountKurus)} (${x.date})`, x.id);
      await b.commit(); bump();
    } catch (err) { setMsg(errText(err)); }
  };
  const list = (r.sales || []).slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const total = list.reduce((a, x) => a + x.amountKurus, 0);
  const byCafe = Object.entries(list.reduce((m, x) => { m[x.customer] = (m[x.customer] || 0) + x.amountKurus; return m; }, {})).map(([l, v]) => ({ l, v })).sort((a, b) => b.v - a.v);
  return (
    <>
      <form className="panel" onSubmit={add}>
        <h2>Toptan satış ekle</h2>
        <p className="hint">Başka cafelere verdiğiniz ürünlerden aldığınız parayı <b>KDV dahil</b> tutarla girin. Ciroya ve kâra otomatik eklenir; adisyon ve ortalama sepet hesabını etkilemez.</p>
        <div className="grid2">
          <label className="field">Tarih<input type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} /></label>
          <label className="field">Cafe<input value={who} maxLength={60} onChange={(e) => setWho(e.target.value)} /></label>
          <label className="field">Ürün (isteğe bağlı)<input value={what} maxLength={120} onChange={(e) => setWhat(e.target.value)} /></label>
          <label className="field">Alınan tutar (₺, KDV dahil)<input inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
        </div>
        <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
        <button className="btn" disabled={busy}>{busy ? 'Ekleniyor…' : 'Ekle'}</button>
      </form>
      <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
      <Notice kind="err">{r.err}</Notice>
      {!r.days && !r.err && <Spinner />}
      {r.days && <p className="hint">Bu ay toptan satış: <b>{tl(total)}</b></p>}
      {byCafe.length > 0 && <section className="panel"><h2>Cafelere göre</h2><HBars rows={byCafe} /></section>}
      {r.days && list.length === 0 && <p className="empty">Bu ay için toptan satış kaydı yok.</p>}
      {list.map((x) => (
        <div className="row panel" key={x.id}>
          <div><b>{x.customer} · {tl(x.amountKurus)}</b><small>{x.date}{x.item ? ' · ' + x.item : ''} · {x.createdByName}</small></div>
          <button className="btn btn-sm btn-ghost" onClick={() => del(x)}>Sil</button>
        </div>
      ))}
    </>
  );
}

// ---------- Ayarlar (müdür) ----------
function AcctSettings({ cfg, staff, bump }) {
  const [f, setF] = useState({
    kdvPct: String(cfg.kdvPct), taxPct: String(cfg.taxPct), cardFeePct: String(cfg.cardFeePct), cogsPct: String(cfg.cogsPct), target: kurusToTL(cfg.targetNetKurus),
  });
  const [fixed, setFixed] = useState(cfg.fixed.map((x) => ({ name: x.name, tl: kurusToTL(x.kurus) })));
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const n = (s) => Number(String(s).replace(',', '.'));
    const kdv = n(f.kdvPct); const tax = n(f.taxPct); const fee = n(f.cardFeePct); const cogs = n(f.cogsPct); const tgt = parseTL(f.target);
    if (![kdv, tax, fee, cogs].every((v) => Number.isFinite(v) && v >= 0 && v <= 100)) return setMsg('Yüzdeler 0 ile 100 arasında olmalı.');
    if (!Number.isFinite(tgt) || tgt < 0 || tgt > 5e9) return setMsg('Hedef kârı sayı olarak yazın.');
    const items = [];
    for (const x of fixed) {
      const name = x.name.trim(); const k = x.tl.trim() ? parseTL(x.tl) : 0;
      if (!name) continue;
      if (!Number.isFinite(k) || k < 0 || k > 5e9) return setMsg(`"${name}" tutarı geçersiz.`);
      items.push({ name: name.slice(0, 40), kurus: k });
    }
    if (items.length > 20) return setMsg('En fazla 20 sabit gider kalemi.');
    setBusy(true);
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'acctSettings', 'main'), { kdvPct: kdv, taxPct: tax, cardFeePct: fee, cogsPct: cogs, targetNetKurus: tgt, fixed: items, updatedBy: staff.uid, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', 'Muhasebe ayarları değişti', 'main');
      await b.commit(); setOk('Ayarlar kaydedildi.'); bump();
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>Muhasebe ayarları</h2>
      <div className="grid2">
        <label className="field">KDV (%)<input inputMode="decimal" value={f.kdvPct} onChange={set('kdvPct')} /></label>
        <label className="field">Gelir vergisi (%)<input inputMode="decimal" value={f.taxPct} onChange={set('taxPct')} /></label>
        <label className="field">Kart komisyonu (%)<input inputMode="decimal" value={f.cardFeePct} onChange={set('cardFeePct')} /></label>
        <label className="field">Hammadde / net satış (%)<input inputMode="decimal" value={f.cogsPct} onChange={set('cogsPct')} /></label>
      </div>
      <label className="field">Aylık net kâr hedefi (₺)<input inputMode="decimal" value={f.target} onChange={set('target')} /></label>
      <h3>Aylık sabit giderler</h3>
      {fixed.map((x, i) => (
        <div className="grid2 fx-row" key={i}>
          <input aria-label="Kalem adı" value={x.name} maxLength={40} onChange={(e) => setFixed(fixed.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
          <input aria-label="Aylık tutar" inputMode="decimal" value={x.tl} onChange={(e) => setFixed(fixed.map((y, j) => (j === i ? { ...y, tl: e.target.value } : y)))} />
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFixed(fixed.filter((_, j) => j !== i))}>Sil</button>
        </div>
      ))}
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => setFixed([...fixed, { name: '', tl: '' }])}>Kalem ekle</button>
      <p className="hint">Hammadde oranı yalnızca o ay hiç "Hammadde" gideri girilmediyse tahmin olarak kullanılır. Değişiklik geçmiş ayların raporlarını da yeniden hesaplar.</p>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Ayarları kaydet'}</button>
    </form>
  );
}
