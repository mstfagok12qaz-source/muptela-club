import { useEffect, useState } from 'react';
import { collection, doc, getDocs, increment, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';
import { audit, errText, parseTL, tl, todayKey } from './lib.js';
import { Notice, Spinner, useCol } from './ui.jsx';
import { STAFF_KINDS, addDays, kurusToTL, monthRange, payrollMonth, staffDelta } from './acct.js';

// Çalışanlar: maaş, avans ve maaş ödemesi. Girişi yalnızca müdür yapar; işletme sahibi salt okunur görür.
// Kayıtlar silinmez; hata, "düzeltme" hareketiyle giderilir. Avans, yazıldığı ayın maaşından otomatik düşer.
export const POSITIONS = ['Garson', 'Barista', 'Aşçı', 'Kasiyer', 'Müdür', 'Bulaşık / temizlik', 'Diğer'];

// Seçili ayın (ve sonraki 2 ayın) avans/maaş hareketlerini okur; forMonth ile ayırır.
function useAdvances(month, ver, minDate) {
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    let off = false;
    setSt({ loading: true });
    const [mFrom] = monthRange(month);
    const from = minDate && mFrom < minDate ? minDate : mFrom;
    const to = addDays(mFrom, 75);
    getDocs(query(collection(db, 'acctAdvances'), where('date', '>=', from), where('date', '<=', to)))
      .then((q) => { if (!off) setSt({ rows: q.docs.map((d) => ({ id: d.id, ...d.data() })) }); })
      .catch((e) => { if (!off) setSt({ err: errText(e) }); });
    return () => { off = true; };
  }, [month, ver, minDate]);
  return st;
}

// Avans / maaş ödemesi formu. Hem Günlük ekranında hem Çalışanlar sekmesinde kullanılır.
export function AdvanceForm({ emps, staff, date, defaultKind = 'avans', defaultEmp = '', defaultAmount = '', bump, onDone }) {
  const today = todayKey();
  const [f, setF] = useState({ emp: defaultEmp, kind: defaultKind, amount: defaultAmount, date: date || today, note: '' });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { setF((x) => ({ ...x, date: date || today })); }, [date, today]);
  useEffect(() => { setF((x) => ({ ...x, emp: defaultEmp, kind: defaultKind, amount: defaultAmount })); }, [defaultEmp, defaultKind, defaultAmount]);
  const active = (emps || []).filter((e) => e.active !== false);
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const em = active.find((x) => x.id === f.emp);
    if (!em) return setMsg('Çalışanı seçin.');
    const v = parseTL(f.amount);
    if (!Number.isFinite(v) || v <= 0 || v > 5e9) return setMsg('Tutarı sayı olarak yazın (örn. 2.500,00).');
    if (!f.date || f.date > today) return setMsg('Geçerli bir tarih seçin (gelecek tarih olmaz).');
    const forMonth = f.date.slice(0, 7);
    setBusy(true);
    try {
      const d = staffDelta(f.kind, v);
      const b = writeBatch(db);
      b.set(doc(collection(db, 'acctAdvances')), { date: f.date, forMonth, employeeId: em.id, employeeName: em.name, kind: f.kind, amountKurus: v, note: f.note.trim().slice(0, 200), createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() });
      b.set(doc(db, 'acctStaffDays', f.date), { date: f.date, avans: increment(d.avans), maas: increment(d.maas), updatedAt: serverTimestamp() }, { merge: true });
      audit(b, staff, 'muhasebe', `${STAFF_KINDS[f.kind]}: ${em.name} ${tl(v)} (${f.date})`, em.id);
      await b.commit();
      setOk(`${em.name}: ${tl(v)} kaydedildi.`); setF({ ...f, amount: '', note: '' }); bump(); if (onDone) onDone();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>Avans / maaş ödemesi</h2>
      <p className="hint">Avans yazıldığı ayın maaşından otomatik düşer ve o günün giderine eklenir. O günün toplamı, Günlük formdaki "Personel avans / ödemesi" alanına <b>otomatik</b> yazılır; o alana elle yazmayın.</p>
      {active.length === 0 && <p className="empty">Önce "Çalışanlar" sekmesinden çalışan ekleyin.</p>}
      <div className="grid2">
        <label className="field">Çalışan<select value={f.emp} onChange={(e) => setF({ ...f, emp: e.target.value })}><option value="">Seçin…</option>{active.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.position}</option>)}</select></label>
        <label className="field">İşlem<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(STAFF_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="field">Tutar (₺)<input inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></label>
        <label className="field">Tarih<input type="date" value={f.date} max={today} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
      </div>
      <label className="field">Not<input value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn" disabled={busy || active.length === 0}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
    </form>
  );
}

// Günlük ekranı: seçili günün avans/maaş kayıtları (okunur liste).
export function DayAdvances({ day, ver }) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    let off = false;
    getDocs(query(collection(db, 'acctAdvances'), where('date', '==', day))).then((q) => { if (!off) setRows(q.docs.map((d) => ({ id: d.id, ...d.data() }))); }).catch(() => { if (!off) setRows([]); });
    return () => { off = true; };
  }, [day, ver]);
  if (!rows || !rows.length) return null;
  return (
    <section className="panel"><h2>Bu günün avans / maaş kayıtları</h2>
      {rows.map((x) => <div className={'row ' + (x.kind.startsWith('iptal') ? 'inc' : 'exp')} key={x.id}><div><b>{x.employeeName} · {x.kind.startsWith('iptal') ? '+ ' : '− '}{tl(x.amountKurus)}</b><small>{STAFF_KINDS[x.kind]}{x.note ? ' · ' + x.note : ''}</small></div></div>)}
    </section>
  );
}

function EmployeeForm({ staff, e, onDone, onCancel }) {
  const [f, setF] = useState({ name: e?.name || '', position: e?.position || 'Garson', salary: e ? kurusToTL(e.salaryKurus) : '', note: e?.note || '' });
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const save = async (ev) => {
    ev.preventDefault(); setMsg('');
    const sal = parseTL(f.salary);
    if (f.name.trim().length < 2) return setMsg('Ad soyad yazın.');
    if (!Number.isFinite(sal) || sal < 0 || sal > 5e9) return setMsg('Aylık maaşı sayı olarak yazın (örn. 25.000).');
    setBusy(true);
    try {
      const b = writeBatch(db);
      const data = { name: f.name.trim().slice(0, 60), position: f.position, salaryKurus: sal, active: e ? e.active !== false : true, note: f.note.trim().slice(0, 200), createdBy: e?.createdBy || staff.uid, createdAt: e?.createdAt || serverTimestamp(), updatedAt: serverTimestamp() };
      b.set(doc(db, 'employees', e ? e.id : doc(collection(db, 'employees')).id), data);
      audit(b, staff, 'muhasebe', `${e ? 'Çalışan güncellendi' : 'Çalışan eklendi'}: ${data.name} · ${data.position} · maaş ${tl(sal)}`, e?.id || '');
      await b.commit(); onDone();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>{e ? `${e.name} — düzenle` : 'Yeni çalışan'}</h2>
      <div className="grid2">
        <label className="field">Ad soyad<input value={f.name} maxLength={60} onChange={(x) => setF({ ...f, name: x.target.value })} /></label>
        <label className="field">Görevi<select value={f.position} onChange={(x) => setF({ ...f, position: x.target.value })}>{POSITIONS.map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="field">Aylık net maaş (₺)<input inputMode="decimal" value={f.salary} onChange={(x) => setF({ ...f, salary: x.target.value })} /></label>
        <label className="field">Not<input value={f.note} maxLength={200} onChange={(x) => setF({ ...f, note: x.target.value })} /></label>
      </div>
      {e && <p className="hint">Maaşı değiştirirseniz yeni tutar tüm aylık hesaplarda (geçmiş aylar dahil) kullanılır; ödenmiş aylar kayıtlardan görünmeye devam eder.</p>}
      <Notice kind="err">{msg}</Notice>
      <button className="btn" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
      <button type="button" className="btn btn-ghost" onClick={onCancel}>Vazgeç</button>
    </form>
  );
}

export default function EmployeesView({ staff, editable, ver, bump, minDate }) {
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const emps = useCol(() => collection(db, 'employees'), [ver]);
  const adv = useAdvances(ym, ver, minDate);
  const [form, setForm] = useState(null); // null | {} (yeni) | çalışan
  const [pay, setPay] = useState(null); // { emp, kind, amount }
  const [msg, setMsg] = useState('');
  if (emps === null || (adv.loading && !adv.err)) return <Spinner />;
  const sorted = emps.slice().sort((a, b) => (a.active === false) - (b.active === false) || a.name.localeCompare(b.name, 'tr'));
  const p = payrollMonth(sorted.filter((e) => e.active !== false), adv.rows || [], ym);
  const monthRows = (adv.rows || []).filter((x) => x.forMonth === ym).sort((a, b) => (a.date < b.date ? 1 : -1));
  const toggle = async (e) => {
    setMsg('');
    try {
      const b = writeBatch(db);
      const { id, ...rest } = e;
      b.set(doc(db, 'employees', id), { ...rest, active: e.active === false, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Çalışan ${e.name} → ${e.active === false ? 'aktif' : 'pasif'}`, id);
      await b.commit(); bump();
    } catch (er) { setMsg(errText(er)); }
  };
  const correct = async (x) => {
    const kind = x.kind === 'avans' ? 'iptal_avans' : x.kind === 'maas' ? 'iptal_maas' : null;
    if (!kind) return;
    if (!window.confirm(`${x.employeeName}: ${tl(x.amountKurus)} ${STAFF_KINDS[x.kind]} kaydı düzeltilsin mi? Kayıt silinmez, düzeltme hareketi eklenir.`)) return;
    setMsg('');
    try {
      const d = staffDelta(kind, x.amountKurus);
      const b = writeBatch(db);
      b.set(doc(collection(db, 'acctAdvances')), { date: today, forMonth: x.forMonth, employeeId: x.employeeId, employeeName: x.employeeName, kind, amountKurus: x.amountKurus, note: `Düzeltme (${x.date})`, createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() });
      b.set(doc(db, 'acctStaffDays', today), { date: today, avans: increment(d.avans), maas: increment(d.maas), updatedAt: serverTimestamp() }, { merge: true });
      audit(b, staff, 'muhasebe', `${STAFF_KINDS[kind]}: ${x.employeeName} ${tl(x.amountKurus)}`, x.employeeId);
      await b.commit(); bump();
    } catch (er) { setMsg(errText(er)); }
  };
  return (
    <>
      <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
      <Notice kind="err">{adv.err || msg}</Notice>
      <div className="stats stats-3">
        <div><b>{tl(p.total.salary)}</b><small>Toplam maaş</small></div>
        <div><b>{tl(p.total.avans)}</b><small>Verilen avans</small></div>
        <div><b>{tl(p.total.kalan)}</b><small>Ödenecek kalan</small></div>
      </div>
      <section className="panel">
        <h2>Çalışanlar — {ym}</h2>
        {p.list.length === 0 && <p className="empty">Henüz çalışan eklenmedi.</p>}
        {p.list.length > 0 && (
          <div className="tbl-wrap"><table className="acct-tbl">
            <thead><tr><th>Çalışan</th><th>Maaş</th><th>Avans</th><th>Ödenen</th><th>Kalan</th>{editable && <th />}</tr></thead>
            <tbody>
              {p.list.map((x) => (
                <tr key={x.id}>
                  <td><b>{x.name}</b><br /><small>{x.position}</small></td>
                  <td>{tl(x.salary)}</td><td>{tl(x.avans)}</td><td>{tl(x.odenen)}</td>
                  <td><b className={x.kalan < 0 ? 'neg' : ''}>{tl(x.kalan)}</b></td>
                  {editable && <td>
                    <button className="btn btn-sm btn-ghost" onClick={() => setPay({ emp: x.id, kind: 'avans', amount: '' })}>Avans</button>{' '}
                    <button className="btn btn-sm btn-ghost" disabled={x.kalan <= 0} onClick={() => setPay({ emp: x.id, kind: 'maas', amount: kurusToTL(x.kalan) })}>Maaş öde</button>
                  </td>}
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <small>Kalan = maaş − o ay verilen avanslar − o ay için ödenen maaş.</small>
      </section>
      {editable && pay && <AdvanceForm emps={sorted} staff={staff} date={today} defaultEmp={pay.emp} defaultKind={pay.kind} defaultAmount={pay.amount} bump={bump} onDone={() => setPay(null)} />}
      {editable && !pay && <button className="btn btn-sm" onClick={() => setPay({ emp: '', kind: 'avans', amount: '' })}>Avans / maaş ödemesi gir</button>}

      <section className="panel"><h2>Bu ayın avans ve ödemeleri</h2>
        {monthRows.length === 0 && <p className="empty">Kayıt yok.</p>}
        {monthRows.map((x) => (
          <div className="row" key={x.id}><div><b>{x.employeeName} · {tl(x.amountKurus)}</b><small>{x.date} · {STAFF_KINDS[x.kind]}{x.note ? ' · ' + x.note : ''}</small></div>
            {editable && (x.kind === 'avans' || x.kind === 'maas') && <button className="btn btn-sm btn-ghost" onClick={() => correct(x)}>Düzelt</button>}</div>
        ))}
      </section>

      {form && editable ? <EmployeeForm staff={staff} e={form.id ? form : null} onDone={() => { setForm(null); bump(); }} onCancel={() => setForm(null)} /> : (
        <section className="panel"><h2>Çalışan tanımları</h2>
          {sorted.map((e) => (
            <div className="row" key={e.id}><div><b>{e.name}{e.active === false ? ' (pasif)' : ''}</b><small>{e.position} · maaş {tl(e.salaryKurus)}{e.note ? ' · ' + e.note : ''}</small></div>
              {editable && <div className="row-r2"><button className="btn btn-sm btn-ghost" onClick={() => setForm(e)}>Düzenle</button><button className="btn btn-sm btn-ghost" onClick={() => toggle(e)}>{e.active === false ? 'Aktif et' : 'Pasife al'}</button></div>}</div>
          ))}
          {editable && <button className="btn btn-sm" onClick={() => setForm({})}>Yeni çalışan ekle</button>}
          <small>Çalışanlar silinmez; ayrılanlar pasife alınır. Uygulamaya giriş yetkisi (Garson, Barista, Aşçı) Ayarlar &gt; Personel bölümünden verilir.</small>
        </section>
      )}
    </>
  );
}
