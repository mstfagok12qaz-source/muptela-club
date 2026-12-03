import { useEffect, useMemo, useState } from 'react';
import { collection, doc, getDocs, increment, query, serverTimestamp, where, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';
import { audit, errText, parseTL, tl, todayKey } from './lib.js';
import { Notice, Spinner, useCol } from './ui.jsx';
import { monthRange } from './acct.js';

// Stok takibi ve reçeteler. Girişi yalnızca müdür yapar; işletme sahibi salt okunur görür.
// Miktarlar 1/1000 birim (milli) cinsinden tam sayı tutulur. Hareketler silinmez; hata "Düzelt" ile düzeltme hareketiyle giderilir.
// İkram / zayi / fire para hesabına GİRMEZ; yalnızca reçete üzerinden stoktan düşer.
export const STOCK_UNITS = ['kg', 'gr', 'lt', 'ml', 'adet', 'paket', 'koli', 'kasa', 'düzine'];
const MOVE_KIND = {
  satis: 'Satış', ikram: 'İkram', zayi: 'Zayi', fire: 'Fire', giris: 'Stok girişi', sayim: 'Sayım düzeltmesi', iptal: 'Düzeltme', transfer: 'Depo transferi',
};
const OUT_KINDS = ['satis', 'ikram', 'zayi', 'fire'];

// "1,5" veya "1.5" → 1500 (milli). Binlik ayracı olarak nokta yalnızca virgül de varsa sayılır.
export function parseQty(s) {
  let t = String(s ?? '').trim().replace(/\s/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 1000) : NaN;
}
// Maliyet: costKurus = 1 birimin (kg, lt, adet…) kuruş maliyeti; miktar milli birimdir.
export const costOf = (qtyMilli, costKurus) => Math.round(Math.abs(qtyMilli) * (costKurus || 0) / 1000);
export const fmtQty = (m) => (m / 1000).toLocaleString('tr-TR', { maximumFractionDigits: 3 });

function useMoves(month, ver, minDate) {
  const [st, setSt] = useState({ loading: true });
  useEffect(() => {
    let off = false;
    setSt({ loading: true });
    const [f0, to] = monthRange(month);
    const from = minDate && f0 < minDate ? minDate : f0;
    getDocs(query(collection(db, 'stockMoves'), where('date', '>=', from), where('date', '<=', to)))
      .then((q) => { if (!off) setSt({ rows: q.docs.map((d) => ({ id: d.id, ...d.data() })) }); })
      .catch((e) => { if (!off) setSt({ err: errText(e) }); });
    return () => { off = true; };
  }, [month, ver, minDate]);
  return st;
}

// Bir stok hareketini yazar: hareket kaydı + stok miktarlarının artırılması/azaltılması (tek işlemde).
async function writeMove(staff, { date, kind, menuItem, portions, lines, note, ofKind, costUpdate }) {
  const agg = new Map();
  lines.forEach((l) => { const o = agg.get(l.stockItemId) || { ...l, deltaMilli: 0 }; o.deltaMilli += l.deltaMilli; agg.set(l.stockItemId, o); });
  const ls = [...agg.values()].map((l) => ({ stockItemId: l.stockItemId, name: l.name, unit: l.unit, deltaMilli: l.deltaMilli, ...(l.costKurus > 0 ? { costKurus: l.costKurus } : {}) }));
  const b = writeBatch(db);
  const data = { date, kind, lines: ls, note: (note || '').slice(0, 200), createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() };
  if (ofKind) data.ofKind = ofKind;
  if (menuItem) { data.menuItemId = menuItem.id; data.menuItemName = menuItem.name; data.portions = portions; }
  b.set(doc(collection(db, 'stockMoves')), data);
  ls.forEach((l) => b.update(doc(db, 'stockItems', l.stockItemId), { qtyMilli: increment(l.deltaMilli), updatedAt: serverTimestamp(), ...(costUpdate && costUpdate[l.stockItemId] > 0 ? { costKurus: costUpdate[l.stockItemId] } : {}) }));
  audit(b, staff, 'muhasebe', `Stok: ${MOVE_KIND[kind]}${menuItem ? ` ${menuItem.name} × ${portions}` : ''} (${date})`, '');
  await b.commit();
}

export default function StockView({ staff, editable, ver, bump, minDate }) {
  const [tab, setTab] = useState('durum');
  const items = useCol(() => collection(db, 'stockItems'), [ver]);
  const recipes = useCol(() => collection(db, 'recipes'), [ver]);
  const menu = useCol(() => collection(db, 'menuItems'), []);
  if (items === null || recipes === null || menu === null) return <Spinner />;
  const p = { staff, editable, ver, bump, minDate, items, recipes, menu };
  return (
    <>
      <div className="seg seg-sm">
        {[['durum', 'Stok durumu'], ['recete', 'Reçeteler'], ['islem', 'Satış / ikram / zayi'], ['kar', 'Ürün karlılığı'], ['depo', 'Depolar'], ['hareket', 'Hareketler']].map(([k, l]) => (
          <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'durum' && <StockStatus {...p} />}
      {tab === 'recete' && <Recipes {...p} />}
      {tab === 'islem' && <Consume {...p} />}
      {tab === 'kar' && <Profit {...p} />}
      {tab === 'depo' && <Depots {...p} />}
      {tab === 'hareket' && <Moves {...p} />}
    </>
  );
}

function StockStatus({ staff, editable, bump, items }) {
  const today = todayKey();
  const [nf, setNf] = useState({ name: '', unit: 'kg', qty: '', min: '' });
  const [op, setOp] = useState({ item: '', kind: 'giris', qty: '', price: '', date: today, note: '' });
  const [ce, setCe] = useState(null);
  const [flt, setFlt] = useState('hepsi'); // hepsi | stoklu | stoksuz | azalan
  const [fq, setFq] = useState('');
  const [wf, setWf] = useState({ item: '', kind: 'zayi', qty: '', date: today, note: '' });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const sorted = items.slice().sort((a, b) => (a.active === false) - (b.active === false) || a.name.localeCompare(b.name, 'tr'));
  const act = sorted.filter((x) => x.active !== false);
  const low = act.filter((x) => x.minMilli > 0 && x.qtyMilli <= x.minMilli);
  const valueOf = (x) => (x.qtyMilli > 0 ? costOf(x.qtyMilli, x.costKurus) : 0);
  const totalValue = act.reduce((t, x) => t + valueOf(x), 0);
  const inStock = act.filter((x) => x.qtyMilli > 0).length;
  const noCost = act.filter((x) => x.qtyMilli > 0 && !(x.costKurus > 0)).length;
  const shownRows = sorted.filter((x) => {
    if (fq.trim() && !x.name.toLocaleLowerCase('tr').includes(fq.trim().toLocaleLowerCase('tr'))) return false;
    if (flt === 'stoklu') return x.qtyMilli > 0;
    if (flt === 'stoksuz') return x.qtyMilli <= 0;
    if (flt === 'azalan') return x.active !== false && x.minMilli > 0 && x.qtyMilli <= x.minMilli;
    return true;
  });
  const doWaste = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const it = act.find((x) => x.id === wf.item);
    if (!it) return setMsg('Atık girilecek stok kalemini seçin.');
    const q = parseQty(wf.qty);
    if (!Number.isFinite(q) || q <= 0 || q > 1e9) return setMsg('Atık miktarını sayı olarak yazın (örn. 1,5).');
    if (q > it.qtyMilli) return setMsg(`Stokta yalnızca ${fmtQty(it.qtyMilli)} ${it.unit} var; daha fazla atık girilemez. Önce sayım yapın.`);
    if (!wf.date || wf.date > today) return setMsg('Geçerli bir tarih seçin.');
    setBusy(true);
    try {
      await writeMove(staff, { date: wf.date, kind: wf.kind, lines: [{ stockItemId: it.id, name: it.name, unit: it.unit, deltaMilli: -q, costKurus: it.costKurus || 0 }], note: wf.note });
      setOk(`${it.name}: ${fmtQty(q)} ${it.unit} ${MOVE_KIND[wf.kind].toLowerCase()} olarak stoktan düşüldü (para hesabına girmez).`); setWf({ ...wf, qty: '', note: '' }); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };

  const addItem = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const q = nf.qty.trim() ? parseQty(nf.qty) : 0; const mn = nf.min.trim() ? parseQty(nf.min) : 0;
    if (nf.name.trim().length < 2) return setMsg('Stok kalemi adı yazın (ör. Süt, Un, Fıstık).');
    if (!Number.isFinite(q) || !Number.isFinite(mn) || mn < 0 || Math.abs(q) > 1e9) return setMsg('Miktarı sayı olarak yazın (örn. 12,5).');
    if (items.some((x) => x.name.toLocaleLowerCase('tr') === nf.name.trim().toLocaleLowerCase('tr'))) return setMsg('Bu isimde bir stok kalemi var.');
    setBusy(true);
    try {
      const b = writeBatch(db);
      const ref = doc(collection(db, 'stockItems'));
      b.set(ref, { name: nf.name.trim().slice(0, 60), unit: nf.unit, qtyMilli: q, minMilli: mn, active: true, createdBy: staff.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      if (q !== 0) b.set(doc(collection(db, 'stockMoves')), { date: today, kind: 'giris', lines: [{ stockItemId: ref.id, name: nf.name.trim().slice(0, 60), unit: nf.unit, deltaMilli: q }], note: 'Açılış stoku', createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Stok kalemi eklendi: ${nf.name} (${nf.unit})`, ref.id);
      await b.commit(); setOk('Stok kalemi eklendi.'); setNf({ name: '', unit: nf.unit, qty: '', min: '' }); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  const doOp = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const it = act.find((x) => x.id === op.item);
    if (!it) return setMsg('Stok kalemini seçin.');
    const q = parseQty(op.qty);
    if (!Number.isFinite(q) || q < 0 || q > 1e9) return setMsg('Miktarı sayı olarak yazın.');
    if (op.kind === 'giris' && q === 0) return setMsg('Giriş miktarı 0 olamaz.');
    if (!op.date || op.date > today) return setMsg('Geçerli bir tarih seçin.');
    const delta = op.kind === 'giris' ? q : q - it.qtyMilli; // sayımda gerçek miktar yazılır, fark hesaplanır
    if (delta === 0) return setMsg('Sayım stokla aynı; kayıt gerekmiyor.');
    setBusy(true);
    try {
      const pr = op.kind === 'giris' && op.price.trim() ? parseTL(op.price) : 0;
      if (op.price.trim() && op.kind === 'giris' && !(pr > 0)) { setBusy(false); return setMsg('Birim fiyatı geçerli yazın veya boş bırakın.'); }
      await writeMove(staff, { date: op.date, kind: op.kind, lines: [{ stockItemId: it.id, name: it.name, unit: it.unit, deltaMilli: delta, costKurus: it.costKurus || 0 }], note: op.note, costUpdate: pr > 0 ? { [it.id]: pr } : null });
      setOk(`${it.name}: ${delta > 0 ? '+' : ''}${fmtQty(delta)} ${it.unit} kaydedildi.`); setOp({ ...op, qty: '', price: '', note: '' }); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  const saveCost = async (x) => {
    setMsg(''); setOk('');
    const v = ce.val.trim() ? parseTL(ce.val) : 0;
    if (ce.val.trim() && !(v > 0)) return setMsg('Birim maliyeti geçerli yazın (örn. 85,50).');
    try {
      const b = writeBatch(db);
      b.update(doc(db, 'stockItems', x.id), { costKurus: v, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Stok maliyeti: ${x.name} → ${tl(v)} / ${x.unit}`, x.id);
      await b.commit(); setCe(null); setOk('Birim maliyet kaydedildi.'); bump();
    } catch (er) { setMsg(errText(er)); }
  };
  const toggle = async (x) => {
    setMsg('');
    try {
      const b = writeBatch(db);
      b.update(doc(db, 'stockItems', x.id), { active: x.active === false, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Stok kalemi ${x.name} → ${x.active === false ? 'aktif' : 'pasif'}`, x.id);
      await b.commit(); bump();
    } catch (er) { setMsg(errText(er)); }
  };
  return (
    <>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      {low.length > 0 && <p className="note note-err">Azalan stok: {low.map((x) => `${x.name} (${fmtQty(x.qtyMilli)} ${x.unit})`).join(', ')}</p>}
      <div className="stats stats-3">
        <div className="kpi-warm"><b>{tl(totalValue)}</b><small>Envanter değeri{noCost > 0 ? ` (${noCost} kalemin maliyeti girilmemiş)` : ''}</small></div>
        <div><b>{act.length}</b><small>Aktif stok kalemi</small></div>
        <div className="kpi-ok"><b>{inStock}</b><small>Stoklu</small></div>
        <div className={act.length - inStock > 0 ? 'kpi-neg' : ''}><b>{act.length - inStock}</b><small>Stoksuz</small></div>
        <div className={low.length > 0 ? 'kpi-neg' : ''}><b>{low.length}</b><small>Alt sınırda / azalan</small></div>
      </div>
      <section className="panel"><h2>Stok durumu <span className="badge">{shownRows.length}</span></h2>
        <div className="row sup-tools">
          <input className="search" placeholder="Stok kalemi ara" value={fq} onChange={(e) => setFq(e.target.value)} aria-label="Stok kalemi ara" />
        </div>
        <div className="seg seg-sm">
          {[['hepsi', 'Tümü'], ['stoklu', 'Stoklu'], ['stoksuz', 'Stoksuz'], ['azalan', 'Azalan']].map(([k, l]) => <button key={k} className={flt === k ? 'on' : ''} onClick={() => setFlt(k)}>{l}</button>)}
        </div>
        {sorted.length === 0 && <p className="empty">Henüz stok kalemi yok. Aşağıdan hammaddeleri ekleyin.</p>}
        {sorted.length > 0 && shownRows.length === 0 && <p className="empty">Bu filtreye uyan kalem yok.</p>}
        {shownRows.length > 0 && (
          <div className="tbl-wrap"><table className="acct-tbl">
            <thead><tr><th>Kalem</th><th>Stok</th><th>Birim maliyet</th><th>Toplam değer</th><th>Alt sınır</th>{editable && <th />}</tr></thead>
            <tbody>{shownRows.map((x) => {
              const isLow = x.active !== false && x.minMilli > 0 && x.qtyMilli <= x.minMilli;
              return (
                <tr key={x.id} className={x.active === false ? 'tr-off' : ''}>
                  <td><b>{x.name}</b>{x.active === false ? <small> (pasif)</small> : null}</td>
                  <td className={x.qtyMilli < 0 || isLow ? 'neg' : ''}><b>{fmtQty(x.qtyMilli)}</b> {x.unit}</td>
                  <td>{ce && ce.id === x.id ? (<><input style={{ width: 90 }} inputMode="decimal" value={ce.val} onChange={(e) => setCe({ ...ce, val: e.target.value })} /> <button className="btn btn-sm" onClick={() => saveCost(x)}>Kaydet</button></>) : (<>{x.costKurus > 0 ? `${tl(x.costKurus)} / ${x.unit}` : <span className="neg">girilmedi</span>}{editable && <> <button className="btn btn-sm btn-ghost" onClick={() => setCe({ id: x.id, val: x.costKurus > 0 ? String((x.costKurus / 100).toFixed(2)).replace('.', ',') : '' })}>Düzenle</button></>}</>)}</td>
                  <td>{x.qtyMilli > 0 && x.costKurus > 0 ? tl(valueOf(x)) : '—'}</td>
                  <td>{x.minMilli ? `${fmtQty(x.minMilli)} ${x.unit}` : '—'}</td>
                  {editable && <td><button className="btn btn-sm btn-ghost" onClick={() => toggle(x)}>{x.active === false ? 'Aktif et' : 'Pasife al'}</button></td>}
                </tr>
              );
            })}</tbody>
          </table></div>
        )}
        <small>Birim maliyet, ürün karlılığı hesabı için gereklidir (ör. süt: 45 ₺ / lt). Stok, reçetesi olan ürünlerin satış / ikram / zayi / fire kaydıyla otomatik düşer. Alt sınıra inen kalemler kırmızı görünür.</small>
      </section>
      {editable && (
        <>
          <form className="panel" onSubmit={doOp}>
            <h2>Stok girişi / sayım</h2>
            <p className="hint">Mal aldığınızda "Giriş" yapın. Raftaki gerçek miktarı sayınca "Sayım" seçip sayılan toplam miktarı yazın; fark otomatik düzeltilir.</p>
            <div className="grid2">
              <label className="field">Stok kalemi<select value={op.item} onChange={(e) => setOp({ ...op, item: e.target.value })}><option value="">Seçin…</option>{act.map((x) => <option key={x.id} value={x.id}>{x.name} ({fmtQty(x.qtyMilli)} {x.unit})</option>)}</select></label>
              <label className="field">İşlem<select value={op.kind} onChange={(e) => setOp({ ...op, kind: e.target.value })}><option value="giris">Giriş (gelen miktar)</option><option value="sayim">Sayım (sayılan toplam)</option></select></label>
              <label className="field">Miktar{op.item ? ` (${act.find((x) => x.id === op.item)?.unit || ''})` : ''}<input inputMode="decimal" value={op.qty} onChange={(e) => setOp({ ...op, qty: e.target.value })} /></label>
              <label className="field">Tarih<input type="date" value={op.date} max={today} onChange={(e) => setOp({ ...op, date: e.target.value })} /></label>
              {op.kind === 'giris' && <label className="field">Birim alış fiyatı (₺, KDV hariç, isteğe bağlı){op.item ? ` / ${act.find((x) => x.id === op.item)?.unit || ''}` : ''}<input inputMode="decimal" value={op.price} onChange={(e) => setOp({ ...op, price: e.target.value })} /><small>Yazarsanız kalemin birim maliyeti bu fiyata güncellenir (ürün karlılığı için).</small></label>}
            </div>
            <label className="field">Not<input value={op.note} maxLength={200} onChange={(e) => setOp({ ...op, note: e.target.value })} /></label>
            <button className="btn" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Kaydet'}</button>
          </form>
          <form className="panel" onSubmit={doWaste}>
            <h2>Atık girişi (zayi / fire)</h2>
            <p className="hint">Bozulan, dökülen veya atılan hammaddeyi doğrudan stoktan düşer. <b>Para hesabına girmez</b>; Hareketler sekmesinde görünür ve silinemez. Yanlış girdiyseniz Hareketler sekmesinden "Düzelt" ile geri alın.</p>
            <div className="grid2">
              <label className="field">Stok kalemi<select value={wf.item} onChange={(e) => setWf({ ...wf, item: e.target.value })}><option value="">Seçin…</option>{act.filter((x) => x.qtyMilli > 0).map((x) => <option key={x.id} value={x.id}>{x.name} ({fmtQty(x.qtyMilli)} {x.unit})</option>)}</select></label>
              <label className="field">Tür<select value={wf.kind} onChange={(e) => setWf({ ...wf, kind: e.target.value })}><option value="zayi">Zayi (bozuldu, döküldü)</option><option value="fire">Fire (hazırlıkta kayıp)</option></select></label>
              <label className="field">Miktar{wf.item ? ` (${act.find((x) => x.id === wf.item)?.unit || ''})` : ''}<input inputMode="decimal" value={wf.qty} onChange={(e) => setWf({ ...wf, qty: e.target.value })} /></label>
              <label className="field">Tarih<input type="date" value={wf.date} max={today} onChange={(e) => setWf({ ...wf, date: e.target.value })} /></label>
            </div>
            <label className="field">Not (neden)<input value={wf.note} maxLength={200} onChange={(e) => setWf({ ...wf, note: e.target.value })} /></label>
            <button className="btn" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Atığı stoktan düş'}</button>
          </form>
          <form className="panel" onSubmit={addItem}>
            <h2>Yeni stok kalemi</h2>
            <div className="grid2">
              <label className="field">Ad<input value={nf.name} maxLength={60} onChange={(e) => setNf({ ...nf, name: e.target.value })} placeholder="Süt, Un, Fıstık…" /></label>
              <label className="field">Birim<select value={nf.unit} onChange={(e) => setNf({ ...nf, unit: e.target.value })}>{STOCK_UNITS.map((u) => <option key={u}>{u}</option>)}</select></label>
              <label className="field">Şu anki stok<input inputMode="decimal" value={nf.qty} onChange={(e) => setNf({ ...nf, qty: e.target.value })} /></label>
              <label className="field">Alt sınır (uyarı)<input inputMode="decimal" value={nf.min} onChange={(e) => setNf({ ...nf, min: e.target.value })} /></label>
            </div>
            <button className="btn" disabled={busy}>Kalem ekle</button>
          </form>
        </>
      )}
    </>
  );
}

function Recipes({ staff, editable, bump, items, recipes, menu }) {
  const [sel, setSel] = useState('');
  const [lines, setLines] = useState([]);
  const [add, setAdd] = useState({ item: '', qty: '' });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const act = items.filter((x) => x.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const dishes = menu.filter((m) => m.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const rec = new Map(recipes.map((r) => [r.id, r]));
  const pick = (id) => { setSel(id); setLines((rec.get(id)?.lines || []).map((l) => ({ ...l }))); setMsg(''); setOk(''); };
  const cur = menu.find((m) => m.id === sel);
  const unitOf = (id) => items.find((x) => x.id === id)?.unit || '';
  const addLine = () => {
    const it = act.find((x) => x.id === add.item); const q = parseQty(add.qty);
    if (!it) return setMsg('Hammaddeyi seçin.');
    if (!Number.isFinite(q) || q <= 0 || q > 1e9) return setMsg('Bir porsiyon için miktarı yazın (örn. 0,15).');
    setMsg(''); setLines((ls) => [...ls.filter((l) => l.stockItemId !== it.id), { stockItemId: it.id, name: it.name, unit: it.unit, qtyMilli: q }]);
    setAdd({ item: '', qty: '' });
  };
  const save = async () => {
    setMsg(''); setOk('');
    if (!cur) return;
    if (lines.length === 0) return setMsg('Reçetede en az bir hammadde olmalı.');
    setBusy(true);
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'recipes', cur.id), { menuItemId: cur.id, menuItemName: cur.name.slice(0, 80), lines, updatedBy: staff.uid, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Reçete kaydedildi: ${cur.name} (${lines.length} hammadde)`, cur.id);
      await b.commit(); setOk('Reçete kaydedildi.'); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  const remove = async () => {
    if (!cur || !window.confirm(`${cur.name} reçetesi silinsin mi? (Geçmiş stok hareketleri değişmez.)`)) return;
    setBusy(true);
    try {
      const b = writeBatch(db);
      b.delete(doc(db, 'recipes', cur.id));
      audit(b, staff, 'muhasebe', `Reçete silindi: ${cur.name}`, cur.id);
      await b.commit(); setLines([]); setOk('Reçete silindi.'); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  return (
    <>
      <section className="panel"><h2>Satılan ürünler ve reçeteleri</h2>
        {dishes.length === 0 && <p className="empty">Menüde ürün yok. Önce Menü sekmesinden ürün ekleyin.</p>}
        <div className="chips">{dishes.map((m) => <button key={m.id} className={'chip' + (sel === m.id ? ' on' : '')} onClick={() => pick(m.id)}>{m.name}{rec.has(m.id) ? ' ✓' : ''}</button>)}</div>
        <small>✓ işaretli ürünlerin reçetesi girilmiştir. Reçetesi olmayan ürün stoktan düşülemez.</small>
      </section>
      {cur && (
        <section className="panel"><h2>{cur.name} — 1 porsiyon reçetesi</h2>
          <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
          {lines.length === 0 && <p className="empty">Henüz hammadde eklenmedi.</p>}
          {lines.map((l) => (
            <div className="row" key={l.stockItemId}><div><b>{l.name}</b><small>{fmtQty(l.qtyMilli)} {unitOf(l.stockItemId) || l.unit}{items.find((x) => x.id === l.stockItemId)?.costKurus > 0 ? ` · ${tl(costOf(l.qtyMilli, items.find((x) => x.id === l.stockItemId).costKurus))}` : ' · maliyet girilmedi'}</small></div>
              {editable && <button className="btn btn-sm btn-ghost" onClick={() => setLines(lines.filter((x) => x.stockItemId !== l.stockItemId))}>Çıkar</button>}</div>
          ))}
          {lines.length > 0 && (() => { const c = lines.reduce((a, l) => a + costOf(l.qtyMilli, items.find((x) => x.id === l.stockItemId)?.costKurus), 0); const net = Math.round((cur.priceKurus || 0) * 10 / 11); return <p className="hint"><b>Porsiyon maliyeti {tl(c)}</b> · Satış fiyatı {tl(cur.priceKurus)} (KDV hariç {tl(net)}) · Porsiyon kârı {tl(net - c)}{net > 0 ? ` (%${Math.round((net - c) * 100 / net)})` : ''}</p>; })()}
          {editable && (
            <>
              <div className="grid2">
                <label className="field">Hammadde<select value={add.item} onChange={(e) => setAdd({ ...add, item: e.target.value })}><option value="">Seçin…</option>{act.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.unit})</option>)}</select></label>
                <label className="field">1 porsiyonda miktar{add.item ? ` (${unitOf(add.item)})` : ''}<input inputMode="decimal" value={add.qty} onChange={(e) => setAdd({ ...add, qty: e.target.value })} /></label>
              </div>
              {act.length === 0 && <p className="hint">Önce "Stok durumu" sekmesinden hammadde kalemlerini ekleyin.</p>}
              <button type="button" className="btn btn-sm" onClick={addLine}>Hammadde ekle</button>{' '}
              <button type="button" className="btn" disabled={busy} onClick={save}>{busy ? 'Kaydediliyor…' : 'Reçeteyi kaydet'}</button>{' '}
              {rec.has(cur.id) && <button type="button" className="btn btn-ghost" disabled={busy} onClick={remove}>Reçeteyi sil</button>}
            </>
          )}
        </section>
      )}
    </>
  );
}

function Consume({ staff, editable, bump, items, recipes, menu }) {
  const today = todayKey();
  const [f, setF] = useState({ kind: 'satis', date: today, menu: '', portions: '', note: '' });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const rec = new Map(recipes.map((r) => [r.id, r]));
  const dishes = menu.filter((m) => m.active !== false && rec.has(m.id)).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const r = rec.get(f.menu);
  const n = Math.floor(Number(f.portions));
  const preview = r && n >= 1 ? r.lines.map((l) => ({ ...l, deltaMilli: -l.qtyMilli * n, costKurus: items.find((x) => x.id === l.stockItemId)?.costKurus || 0 })) : [];
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const m = dishes.find((x) => x.id === f.menu);
    if (!m || !r) return setMsg('Reçetesi girilmiş bir ürün seçin.');
    if (!Number.isInteger(n) || n < 1 || n > 10000) return setMsg('Adet (porsiyon) tam sayı olmalı.');
    if (!f.date || f.date > today) return setMsg('Geçerli bir tarih seçin.');
    const bad = r.lines.find((l) => !items.some((x) => x.id === l.stockItemId));
    if (bad) return setMsg(`Reçetedeki "${bad.name}" stok kalemi bulunamadı; reçeteyi güncelleyin.`);
    setBusy(true);
    try {
      await writeMove(staff, { date: f.date, kind: f.kind, menuItem: m, portions: n, lines: preview.map((l) => ({ stockItemId: l.stockItemId, name: l.name, unit: l.unit, deltaMilli: l.deltaMilli, costKurus: l.costKurus })), note: f.note });
      setOk(`${m.name} × ${n} (${MOVE_KIND[f.kind]}) stoktan düşüldü.`); setF({ ...f, portions: '', note: '' }); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  if (!editable) return <p className="hint">Bu bölümü yalnızca müdür doldurur. Kayıtları "Hareketler" sekmesinden görebilirsiniz.</p>;
  return (
    <form className="panel" onSubmit={save}>
      <h2>Satış / ikram / zayi / fire → stok düşümü</h2>
      <p className="hint"><b>İkram, zayi ve fire para hesabına girmez</b>; yalnızca ürünün reçetesi üzerinden stoktan düşer. "Satış" ile günlük satılan adetleri girerek de stok düşürebilirsiniz (ör. kasa programındaki ürün satış raporundan).</p>
      {dishes.length === 0 && <p className="empty">Henüz reçetesi olan ürün yok. "Reçeteler" sekmesinden reçete girin.</p>}
      <div className="grid2">
        <label className="field">İşlem<select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{OUT_KINDS.map((k) => <option key={k} value={k}>{MOVE_KIND[k]}</option>)}</select></label>
        <label className="field">Tarih<input type="date" value={f.date} max={today} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
        <label className="field">Ürün<select value={f.menu} onChange={(e) => setF({ ...f, menu: e.target.value })}><option value="">Seçin…</option>{dishes.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
        <label className="field">Adet (porsiyon)<input inputMode="numeric" value={f.portions} onChange={(e) => setF({ ...f, portions: e.target.value })} /></label>
      </div>
      {preview.length > 0 && <p className="hint">Stoktan düşecek: {preview.map((l) => `${l.name} ${fmtQty(-l.deltaMilli)} ${l.unit}`).join(', ')}</p>}
      <label className="field">Not<input value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn" disabled={busy || dishes.length === 0}>{busy ? 'Kaydediliyor…' : 'Stoktan düş'}</button>
    </form>
  );
}

// Ürün bazlı karlılık: satılan adet × (KDV hariç fiyat − reçete maliyeti) − ikram / zayi / fire maliyeti.
// Maliyet, hareket anındaki birim maliyetten (yoksa kalemin şimdiki maliyetinden) hesaplanır.
function Profit({ ver, minDate, items, recipes, menu }) {
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const st = useMoves(ym, ver, minDate);
  const cost = new Map(items.map((x) => [x.id, x.costKurus || 0]));
  const rec = new Map(recipes.map((r) => [r.id, r]));
  const rows = useMemo(() => {
    const m = new Map();
    const get = (id, name) => { if (!m.has(id)) m.set(id, { id, name, sold: 0, soldCost: 0, loss: { ikram: 0, zayi: 0, fire: 0 }, lossCost: 0, lossQty: { ikram: 0, zayi: 0, fire: 0 }, noCost: false }); return m.get(id); };
    (st.rows || []).forEach((x) => {
      if (!x.menuItemId) return;
      const k = x.kind === 'iptal' ? x.ofKind : x.kind;
      if (!['satis', 'ikram', 'zayi', 'fire'].includes(k)) return;
      const sign = x.kind === 'iptal' ? -1 : 1; // düzeltme hareketi ilk kaydı geri alır
      const r = get(x.menuItemId, x.menuItemName);
      const c = x.lines.reduce((a, l) => { const u = l.costKurus > 0 ? l.costKurus : cost.get(l.stockItemId) || 0; if (!u) r.noCost = true; return a + costOf(l.deltaMilli, u); }, 0);
      if (k === 'satis') { r.sold += sign * (x.portions || 0); r.soldCost += sign * c; }
      else { r.loss[k] += sign * c; r.lossQty[k] += sign * (x.portions || 0); r.lossCost += sign * c; }
    });
    return [...m.values()].map((r) => {
      const mi = menu.find((q) => q.id === r.id); const price = mi?.priceKurus || 0;
      const net = Math.round(price * 10 / 11) * r.sold;
      const profit = net - r.soldCost - r.lossCost;
      return { ...r, price, net, profit, pct: net > 0 ? Math.round(profit * 100 / net) : null };
    }).sort((a, b) => b.profit - a.profit);
  }, [st.rows, menu, items]);
  const tot = rows.reduce((a, r) => ({ net: a.net + r.net, cost: a.cost + r.soldCost, loss: a.loss + r.lossCost, profit: a.profit + r.profit }), { net: 0, cost: 0, loss: 0, profit: 0 });
  const missing = items.filter((x) => x.active !== false && !(x.costKurus > 0));
  const noRec = menu.filter((m) => m.active !== false && !rec.has(m.id)).length;
  return (
    <>
      <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
      <Notice kind="err">{st.err}</Notice>
      {st.loading && !st.err && <Spinner />}
      {missing.length > 0 && <p className="note note-err">Birim maliyeti girilmemiş kalemler var ({missing.slice(0, 6).map((x) => x.name).join(', ')}{missing.length > 6 ? '…' : ''}). Bunlar maliyete 0 olarak girer; "Stok durumu"ndan maliyetlerini yazın.</p>}
      {!st.loading && rows.length === 0 && !st.err && <p className="empty">Bu ay reçeteli ürün için satış / fire kaydı yok. "Satış / ikram / zayi" sekmesinden satılan adetleri girin.</p>}
      {rows.length > 0 && (
        <section className="panel"><h2>Ürün bazlı kâr</h2>
          <div className="tbl-wrap"><table className="acct-tbl">
            <thead><tr><th>Ürün</th><th>Satılan</th><th>Net satış</th><th>Maliyet</th><th>İkram/zayi/fire</th><th>Kâr</th><th>Kâr %</th></tr></thead>
            <tbody>{rows.map((r) => (
              <tr key={r.id}><td><b>{r.name}</b>{r.noCost ? <small> (eksik maliyet)</small> : null}</td><td>{r.sold}</td><td>{tl(r.net)}</td><td>{tl(r.soldCost)}</td>
                <td>{r.lossCost ? `${tl(r.lossCost)} (${['ikram', 'zayi', 'fire'].filter((k) => r.lossQty[k]).map((k) => `${MOVE_KIND[k]} ${r.lossQty[k]}`).join(', ')})` : '—'}</td>
                <td className={r.profit < 0 ? 'neg' : ''}><b>{tl(r.profit)}</b></td><td className={r.pct !== null && r.pct < 0 ? 'neg' : ''}>{r.pct === null ? '—' : `%${r.pct}`}</td></tr>
            ))}</tbody>
            <tfoot><tr><td><b>Toplam</b></td><td /><td><b>{tl(tot.net)}</b></td><td><b>{tl(tot.cost)}</b></td><td><b>{tl(tot.loss)}</b></td><td><b>{tl(tot.profit)}</b></td><td><b>{tot.net > 0 ? `%${Math.round(tot.profit * 100 / tot.net)}` : '—'}</b></td></tr></tfoot>
          </table></div>
          <small>Net satış = menü fiyatı (KDV %10 hariç) × satılan adet. Kâr = net satış − reçete maliyeti − ikram/zayi/fire maliyeti. Kart komisyonu ve sabit giderler dahil değildir. Satış adedi menüdeki şimdiki fiyatla çarpılır.</small>
          {noRec > 0 && <small> Reçetesi girilmemiş {noRec} ürün bu tabloda yer almaz.</small>}
        </section>
      )}
    </>
  );
}

// ---------- Depolar ve depolar arası transfer ----------
// Toplam stok (qtyMilli) transferle DEĞİŞMEZ. Ana depo = toplam stok − diğer depolardaki miktarlar (hesaplanır).
// Diğer depolardaki miktar stockItems.depotQty.<depoKimliği> alanında tutulur. Transfer silinmez; geri almak için ters transfer yapılır.
const MAIN_DEPOT = 'main';
const depotQtyOf = (it, depotId) => (depotId === MAIN_DEPOT ? it.qtyMilli - Object.values(it.depotQty || {}).reduce((t, v) => t + (v || 0), 0) : (it.depotQty || {})[depotId] || 0);
function Depots({ staff, editable, ver, bump, minDate, items }) {
  const today = todayKey();
  const depots = useCol(() => collection(db, 'stockDepots'), [ver]);
  const [ym, setYm] = useState(today.slice(0, 7));
  const st = useMoves(ym, ver, minDate);
  const [view, setView] = useState(MAIN_DEPOT);
  const [name, setName] = useState('');
  const [f, setF] = useState({ item: '', from: MAIN_DEPOT, to: '', qty: '', date: today, note: '' });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  if (depots === null) return <Spinner />;
  const act = depots.filter((d) => d.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const all = [{ id: MAIN_DEPOT, name: 'Ana depo' }, ...act];
  const nameOf = (id) => all.find((d) => d.id === id)?.name || depots.find((d) => d.id === id)?.name || id;
  const live = items.filter((x) => x.active !== false).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  const rows = live.filter((x) => depotQtyOf(x, view) !== 0);
  const moves = (st.rows || []).filter((x) => x.kind === 'transfer').sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  const addDepot = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const n = name.trim();
    if (n.length < 2) return setMsg('Depo adını yazın (ör. Bar deposu, Mutfak, Soğuk oda).');
    if (all.some((d) => d.name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) return setMsg('Bu isimde bir depo var.');
    if (act.length >= 15) return setMsg('En fazla 15 ek depo tanımlanabilir.');
    setBusy(true);
    try {
      const b = writeBatch(db);
      const ref = doc(collection(db, 'stockDepots'));
      b.set(ref, { name: n.slice(0, 40), active: true, createdBy: staff.uid, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Depo eklendi: ${n}`, ref.id);
      await b.commit(); setName(''); setOk('Depo eklendi.'); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  const toggle = async (d) => {
    setMsg(''); setOk('');
    const has = items.some((x) => depotQtyOf(x, d.id) !== 0);
    if (d.active !== false && has) return setMsg(`"${d.name}" içinde stok var. Önce tüm stoğu başka depoya taşıyın, sonra pasife alın.`);
    try {
      const b = writeBatch(db);
      b.update(doc(db, 'stockDepots', d.id), { name: d.name, active: d.active === false, updatedAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Depo ${d.name} → ${d.active === false ? 'aktif' : 'pasif'}`, d.id);
      await b.commit(); if (view === d.id) setView(MAIN_DEPOT); bump();
    } catch (er) { setMsg(errText(er)); }
  };
  const transfer = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const it = live.find((x) => x.id === f.item);
    if (!it) return setMsg('Stok kalemini seçin.');
    if (!f.to) return setMsg('Hedef depoyu seçin.');
    if (f.from === f.to) return setMsg('Kaynak ve hedef depo aynı olamaz.');
    const q = parseQty(f.qty);
    if (!Number.isFinite(q) || q <= 0 || q > 1e9) return setMsg('Miktarı sayı olarak yazın (örn. 2,5).');
    if (!f.date || f.date > today) return setMsg('Geçerli bir tarih seçin.');
    const have = depotQtyOf(it, f.from);
    if (q > have) return setMsg(`${nameOf(f.from)} içinde ${fmtQty(Math.max(0, have))} ${it.unit} ${it.name} var; daha fazlası taşınamaz.`);
    setBusy(true);
    try {
      const b = writeBatch(db);
      const upd = { updatedAt: serverTimestamp() };
      if (f.from !== MAIN_DEPOT) upd[`depotQty.${f.from}`] = increment(-q);
      if (f.to !== MAIN_DEPOT) upd[`depotQty.${f.to}`] = increment(q);
      b.update(doc(db, 'stockItems', it.id), upd);
      b.set(doc(collection(db, 'stockMoves')), { date: f.date, kind: 'transfer', fromDepot: f.from, toDepot: f.to, fromDepotName: nameOf(f.from), toDepotName: nameOf(f.to), lines: [{ stockItemId: it.id, name: it.name, unit: it.unit, deltaMilli: q }], note: f.note.trim().slice(0, 200), createdBy: staff.uid, createdByName: staff.name, createdAt: serverTimestamp() });
      audit(b, staff, 'muhasebe', `Depo transferi: ${it.name} ${fmtQty(q)} ${it.unit} (${nameOf(f.from)} → ${nameOf(f.to)})`, it.id);
      await b.commit();
      setOk(`${it.name}: ${fmtQty(q)} ${it.unit}, ${nameOf(f.from)} → ${nameOf(f.to)} taşındı.`); setF({ ...f, qty: '', note: '' }); bump();
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  return (
    <>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <div className="stats stats-3">
        <div><b>{all.length}</b><small>Depo sayısı</small></div>
        <div><b>{moves.length}</b><small>Bu ay transfer</small></div>
        <div><b>{new Set(moves.map((x) => `${x.fromDepot}>${x.toDepot}`)).size}</b><small>Bu ay kullanılan rota</small></div>
      </div>
      <section className="panel">
        <h2>Depodaki stok</h2>
        <div className="seg seg-sm">{all.map((d) => <button key={d.id} className={view === d.id ? 'on' : ''} onClick={() => setView(d.id)}>{d.name}</button>)}</div>
        {rows.length === 0 && <p className="empty">Bu depoda stok yok.</p>}
        {rows.length > 0 && (
          <div className="tbl-wrap"><table className="acct-tbl">
            <thead><tr><th>Kalem</th><th>Bu depoda</th><th>Toplam stok</th></tr></thead>
            <tbody>{rows.map((x) => <tr key={x.id}><td><b>{x.name}</b></td><td className={depotQtyOf(x, view) < 0 ? 'neg' : ''}>{fmtQty(depotQtyOf(x, view))} {x.unit}</td><td>{fmtQty(x.qtyMilli)} {x.unit}</td></tr>)}</tbody>
          </table></div>
        )}
        <small>Ana depo, toplam stoktan diğer depolardaki miktarlar çıkarılarak hesaplanır. Satış, ikram ve zayi kayıtları toplam stoktan düşer; bu yüzden ana depo eksiye inerse "Sayım" ile düzeltin.</small>
      </section>
      {editable && (
        <>
          <form className="panel" onSubmit={transfer}>
            <h2>Depolar arası transfer</h2>
            <p className="hint">Toplam stok ve envanter değeri değişmez; yalnızca malın hangi depoda olduğu kaydedilir. Kayıt silinmez; yanlışsa ters yönde transfer yapın.</p>
            <div className="grid2">
              <label className="field">Stok kalemi<select value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })}><option value="">Seçin…</option>{live.filter((x) => x.qtyMilli > 0).map((x) => <option key={x.id} value={x.id}>{x.name} ({fmtQty(x.qtyMilli)} {x.unit})</option>)}</select></label>
              <label className="field">Miktar{f.item ? ` (${live.find((x) => x.id === f.item)?.unit || ''})` : ''}<input inputMode="decimal" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value })} /></label>
              <label className="field">Nereden<select value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })}>{all.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label className="field">Nereye<select value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })}><option value="">Seçin…</option>{all.filter((d) => d.id !== f.from).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
              <label className="field">Tarih<input type="date" value={f.date} max={today} onChange={(e) => setF({ ...f, date: e.target.value })} /></label>
            </div>
            {f.item && f.from && <small>{nameOf(f.from)} içinde: {fmtQty(Math.max(0, depotQtyOf(live.find((x) => x.id === f.item) || { qtyMilli: 0 }, f.from)))} {live.find((x) => x.id === f.item)?.unit}</small>}
            <label className="field">Not<input value={f.note} maxLength={200} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
            <button className="btn" disabled={busy}>{busy ? 'Taşınıyor…' : 'Transfer et'}</button>
          </form>
          <form className="panel" onSubmit={addDepot}>
            <h2>Depolar</h2>
            <div className="row"><div><b>Ana depo</b><small>Her zaman vardır</small></div></div>
            {act.map((d) => <div className="row" key={d.id}><div><b>{d.name}</b></div><button type="button" className="btn btn-sm btn-ghost" onClick={() => toggle(d)}>Pasife al</button></div>)}
            {depots.filter((d) => d.active === false).map((d) => <div className="row" key={d.id}><div><b>{d.name}</b><small>pasif</small></div><button type="button" className="btn btn-sm btn-ghost" onClick={() => toggle(d)}>Aktif et</button></div>)}
            <label className="field">Yeni depo adı<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Bar deposu, Mutfak, Soğuk oda…" /></label>
            <button className="btn" disabled={busy}>Depo ekle</button>
          </form>
        </>
      )}
      <section className="panel">
        <div className="row"><h2>Transferler</h2><input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" /></div>
        <Notice kind="err">{st.err}</Notice>
        {st.loading && !st.err && <Spinner />}
        {!st.loading && moves.length === 0 && !st.err && <p className="empty">Bu ay transfer yok.</p>}
        {moves.map((x) => (
          <div className="row" key={x.id}>
            <div><b>{x.lines.map((l) => `${l.name} ${fmtQty(l.deltaMilli)} ${l.unit}`).join(', ')}</b><small>{x.date} · {x.fromDepotName || x.fromDepot} → {x.toDepotName || x.toDepot}{x.note ? ` · ${x.note}` : ''} · {x.createdByName}</small></div>
          </div>
        ))}
      </section>
    </>
  );
}

function Moves({ staff, editable, ver, bump, minDate }) {
  const today = todayKey();
  const [ym, setYm] = useState(today.slice(0, 7));
  const st = useMoves(ym, ver, minDate);
  const [msg, setMsg] = useState('');
  const rows = useMemo(() => (st.rows || []).slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)), [st.rows]);
  const correct = async (x) => {
    if (x.kind === 'iptal') return;
    if (!window.confirm('Bu hareket düzeltilsin mi? Kayıt silinmez; ters yönde düzeltme hareketi eklenir.')) return;
    setMsg('');
    try {
      await writeMove(staff, { date: today, kind: 'iptal', ofKind: x.kind, menuItem: x.menuItemId ? { id: x.menuItemId, name: x.menuItemName } : null, portions: x.portions, lines: x.lines.map((l) => ({ ...l, deltaMilli: -l.deltaMilli })), note: `Düzeltme (${x.date} ${MOVE_KIND[x.kind]})` });
      bump();
    } catch (er) { setMsg(errText(er)); }
  };
  return (
    <>
      <input className="search" type="month" value={ym} min={minDate ? minDate.slice(0, 7) : undefined} max={today.slice(0, 7)} onChange={(e) => e.target.value && setYm(e.target.value)} aria-label="Ay" />
      <Notice kind="err">{st.err || msg}</Notice>
      {st.loading && !st.err && <Spinner />}
      {!st.loading && rows.length === 0 && !st.err && <p className="empty">Bu ay için stok hareketi yok.</p>}
      {rows.map((x) => (
        <div className="row panel" key={x.id}>
          <div><b>{MOVE_KIND[x.kind] || x.kind}{x.kind === 'transfer' ? ` · ${x.fromDepotName || x.fromDepot} → ${x.toDepotName || x.toDepot}` : ''}{x.menuItemName ? ` · ${x.menuItemName}${x.portions ? ` × ${x.portions}` : ''}` : ''}</b>
            <small>{x.date} · {x.lines.map((l) => `${l.name} ${l.deltaMilli > 0 && x.kind !== 'transfer' ? '+' : ''}${fmtQty(l.deltaMilli)} ${l.unit}`).join(', ')}{x.note ? ` · ${x.note}` : ''} · {x.createdByName}</small></div>
          {editable && x.kind !== 'iptal' && x.kind !== 'transfer' && <button className="btn btn-sm btn-ghost" onClick={() => correct(x)}>Düzelt</button>}
        </div>
      ))}
    </>
  );
}
