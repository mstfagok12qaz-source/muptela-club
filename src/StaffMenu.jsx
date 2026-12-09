import { useEffect, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';
import { CHANNELS, DAYS, DAY_ORDER, defaultChannel } from './hours.js';
import { Notice, Spinner, useCol, useDocRT } from './ui.jsx';
import { audit, errText, parseTL, tl } from './lib.js';

// Yönetici: çalışma saatleri + menü
export default function StaffMenu({ staff }) {
  return (<><DeliveryEditor staff={staff} /><HoursEditor staff={staff} /><MenuEditor staff={staff} /></>);
}

export function DeliveryEditor({ staff }) {
  const saved = useDocRT(() => doc(db, 'settings', 'delivery'), []);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => {
    if (saved === undefined) return;
    setF({
      enabled: saved?.enabled === true,
      fee: String(((Number.isInteger(saved?.feeKurus) ? saved.feeKurus : 5000) / 100)).replace('.', ','),
      min: String(((Number.isInteger(saved?.minOrderKurus) ? saved.minOrderKurus : 0) / 100)).replace('.', ','),
      zones: (saved?.zones || []).join('\n'),
    });
  }, [saved]);
  if (!f) return <Spinner />;
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const fee = parseTL(f.fee); const min = f.min.trim() === '' ? 0 : parseTL(f.min);
    if (!Number.isFinite(fee) || fee < 0 || fee > 50000) return setMsg('Paket ücreti 0 ile 500 ₺ arasında olmalı.');
    if (!Number.isFinite(min) || min < 0 || min > 500000) return setMsg('En az sipariş tutarı geçerli değil.');
    const zones = [...new Set(f.zones.split('\n').map((z) => z.trim()).filter(Boolean))].slice(0, 60);
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'settings', 'delivery'), { enabled: f.enabled, feeKurus: fee, minOrderKurus: min, zones });
      audit(b, staff, 'ayar', `Paket servis: ${f.enabled ? 'açık' : 'kapalı'}, ücret ${tl(fee)}, en az ${tl(min)}, ${zones.length} mahalle`);
      await b.commit(); setOk('Paket servis ayarları kaydedildi.');
    } catch (err) { setMsg(errText(err)); }
  };
  return (
    <form className="panel" onSubmit={save}><h2>Paket servis ayarları</h2>
      <small>Yalnızca Reyhanlı içine servis yapılır. Paket ücretine puan verilmez. Saatleri aşağıdaki Çalışma saatleri bölümünden girin.</small>
      <label className="check"><input type="checkbox" checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} /><span>Paket servis siparişi alınsın</span></label>
      <label className="field">Paket ücreti (₺)<input inputMode="decimal" value={f.fee} onChange={(e) => setF({ ...f, fee: e.target.value })} /></label>
      <label className="field">En az sipariş tutarı (₺, paket ücreti hariç; boş = yok)<input inputMode="decimal" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value })} /></label>
      <label className="field">Hizmet verilen mahalleler (her satıra bir mahalle; boş bırakırsanız müşteri mahalleyi kendisi yazar)<textarea rows="5" value={f.zones} onChange={(e) => setF({ ...f, zones: e.target.value })} /></label>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn">Paket servis ayarlarını kaydet</button>
    </form>
  );
}

const TIME = /^([01]?\d|2[0-3]):[0-5]\d$/;

export function HoursEditor({ staff }) {
  const saved = useDocRT(() => doc(db, 'settings', 'hours'), []);
  const [h, setH] = useState(null);
  const [date, setDate] = useState('');
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  useEffect(() => {
    if (saved === undefined) return;
    setH({
      gelal: { ...defaultChannel(), ...(saved?.gelal || {}) },
      paket: { ...defaultChannel(), ...(saved?.paket || {}) },
      closedDates: saved?.closedDates || [],
    });
  }, [saved]);
  if (!h) return <Spinner />;
  const setDay = (ch, d, patch) => setH((x) => ({ ...x, [ch]: { ...x[ch], days: { ...x[ch].days, [d]: { ...x[ch].days[d], ...patch } } } }));
  const save = async () => {
    setMsg(''); setOk('');
    for (const [ch] of CHANNELS) {
      for (let d = 0; d < 7; d += 1) {
        const x = h[ch].days[String(d)];
        if (!x.closed && (!TIME.test(x.open) || !TIME.test(x.close) || x.open === x.close)) return setMsg(`${CHANNELS.find((c) => c[0] === ch)[1]} · ${DAYS[d]}: açılış ve kapanış saati geçerli ve farklı olmalı.`);
      }
    }
    try {
      const b = writeBatch(db);
      b.set(doc(db, 'settings', 'hours'), h);
      audit(b, staff, 'ayar', 'Çalışma saatleri güncellendi');
      await b.commit(); setOk('Çalışma saatleri kaydedildi.');
    } catch (e) { setMsg(errText(e)); }
  };
  return (
    <section className="panel"><h2>Çalışma saatleri</h2>
      <small>Saatler Türkiye saatine göredir. Kapanış saati açılıştan önceyse (ör. 18:00 – 02:00) gece yarısını geçen vardiya sayılır. Paket servis siparişi ayrıca yukarıdaki ayardan açılır.</small>
      {CHANNELS.map(([ch, name]) => (
        <div key={ch} className="hours-block"><h3>{name}</h3>
          {DAY_ORDER.map((d) => {
            const x = h[ch].days[String(d)];
            return (
              <div className="hours-row" key={d}>
                <span>{DAYS[d]}</span>
                <label className="check"><input type="checkbox" checked={!!x.closed} onChange={(e) => setDay(ch, String(d), { closed: e.target.checked })} /><span>Kapalı</span></label>
                <input type="time" value={x.open} disabled={x.closed} onChange={(e) => setDay(ch, String(d), { open: e.target.value })} aria-label={`${name} ${DAYS[d]} açılış`} />
                <input type="time" value={x.close} disabled={x.closed} onChange={(e) => setDay(ch, String(d), { close: e.target.value })} aria-label={`${name} ${DAYS[d]} kapanış`} />
              </div>
            );
          })}
          <label className="check"><input type="checkbox" checked={!!h[ch].tempClosed} onChange={(e) => setH((x) => ({ ...x, [ch]: { ...x[ch], tempClosed: e.target.checked } }))} /><span>Geçici olarak kapat (saatlere bakılmaz)</span></label>
        </div>
      ))}
      <h3>Kapalı günler (ikisi için de)</h3>
      <div className="chips">{h.closedDates.map((d) => <button key={d} className="chip on" onClick={() => setH((x) => ({ ...x, closedDates: x.closedDates.filter((y) => y !== d) }))}>{d} ×</button>)}</div>
      <div className="row"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button className="btn btn-sm btn-ghost" onClick={() => { if (date && !h.closedDates.includes(date)) setH((x) => ({ ...x, closedDates: [...x.closedDates, date].sort() })); setDate(''); }}>Gün ekle</button></div>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn" onClick={save}>Saatleri kaydet</button>
    </section>
  );
}

function MenuEditor({ staff }) {
  const cats = useCol(() => collection(db, 'menuCategories'), []);
  const items = useCol(() => collection(db, 'menuItems'), []);
  const [cn, setCn] = useState('');
  const [ni, setNi] = useState({ name: '', categoryId: '', price: '', description: '' });
  const [bulk, setBulk] = useState('');
  const [edit, setEdit] = useState(null);
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  if (cats === null || items === null) return <Spinner />;
  const sortedCats = cats.slice().sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name, 'tr'));
  const w = async (fn, done, log) => {
    setMsg(''); setOk('');
    try { await fn(); const b = writeBatch(db); audit(b, staff, 'menu', log); await b.commit(); setOk(done); } catch (e) { setMsg(errText(e)); }
  };
  const addCat = (e) => { e.preventDefault(); if (!cn.trim()) return;
    w(async () => { await addDoc(collection(db, 'menuCategories'), { name: cn.trim().slice(0, 40), order: cats.length + 1, active: true, createdAt: serverTimestamp() }); setCn(''); }, 'Kategori eklendi.', `Kategori: ${cn}`); };
  const addItem = (e) => { e.preventDefault();
    const p = parseTL(ni.price);
    if (!ni.name.trim() || !ni.categoryId || !(p > 0)) return setMsg('Ürün adı, kategori ve fiyat gerekli.');
    w(async () => { await addDoc(collection(db, 'menuItems'), { name: ni.name.trim().slice(0, 80), description: ni.description.trim().slice(0, 120), categoryId: ni.categoryId, priceKurus: p, active: true, available: true, order: items.length + 1, createdAt: serverTimestamp() }); setNi({ ...ni, name: '', price: '', description: '' }); }, 'Ürün eklendi.', `Ürün: ${ni.name} ${tl(p)}`); };
  const importBulk = (e) => { e.preventDefault();
    const rows = bulk.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => l.split(/[|;\t]/).map((x) => x.trim()));
    const bad = rows.findIndex((r) => r.length < 3 || !r[0] || !r[1] || !(parseTL(r[2]) > 0));
    if (!rows.length) return setMsg('Satır yok.');
    if (bad >= 0) return setMsg(`${bad + 1}. satır geçersiz. Biçim: Kategori | Ürün | Fiyat`);
    if (rows.length > 400) return setMsg('Bir seferde en fazla 400 satır ekleyin.');
    w(async () => {
      const b = writeBatch(db); const map = new Map(cats.map((c) => [c.name.toLocaleLowerCase('tr'), c.id])); let n = cats.length; let k = items.length;
      for (const [cname, iname, price] of rows) {
        const key = cname.toLocaleLowerCase('tr');
        if (!map.has(key)) { const r = doc(collection(db, 'menuCategories')); b.set(r, { name: cname.slice(0, 40), order: ++n, active: true, createdAt: serverTimestamp() }); map.set(key, r.id); }
        k += 1;
        b.set(doc(collection(db, 'menuItems')), { name: iname.slice(0, 80), description: '', categoryId: map.get(key), priceKurus: parseTL(price), active: true, available: true, order: k, createdAt: serverTimestamp() });
      }
      await b.commit(); setBulk('');
    }, `${rows.length} ürün eklendi.`, `Toplu menü: ${rows.length} ürün`);
  };
  const saveEdit = (x) => {
    const p = parseTL(edit.price);
    if (!edit.name.trim() || !(p > 0)) return setMsg('Ad ve fiyat geçerli olmalı.');
    w(async () => { await updateDoc(doc(db, 'menuItems', x.id), { name: edit.name.trim().slice(0, 80), priceKurus: p, categoryId: edit.categoryId, description: edit.description.trim().slice(0, 120) }); setEdit(null); }, 'Ürün güncellendi.', `Ürün düzenlendi: ${edit.name} ${tl(p)}`);
  };

  return (
    <>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <section className="panel"><h2>Menü kategorileri</h2>
        {sortedCats.map((c) => (
          <div className="row" key={c.id}><div><b>{c.name}</b><small>{items.filter((i) => i.categoryId === c.id).length} ürün{c.active === false ? ' · gizli' : ''}</small></div>
            <div className="row-r2">
              <select value={c.station || ''} aria-label="Hazırlayan" onChange={(e) => w(() => updateDoc(doc(db, 'menuCategories', c.id), { station: e.target.value }), 'Güncellendi.', `Kategori ${c.name} → hazırlayan: ${e.target.value || 'hepsi'}`)}><option value="">Hazırlayan: hepsi</option><option value="barista">Barista</option><option value="asci">Aşçı</option></select>
              <button className="btn btn-sm btn-ghost" onClick={() => w(() => updateDoc(doc(db, 'menuCategories', c.id), { active: c.active === false }), 'Güncellendi.', `Kategori ${c.name} → ${c.active === false ? 'görünür' : 'gizli'}`)}>{c.active === false ? 'Göster' : 'Gizle'}</button>
              <button className="btn btn-sm btn-ghost" onClick={() => {
                if (items.some((i) => i.categoryId === c.id)) return setMsg('Önce bu kategorideki ürünleri silin veya taşıyın.');
                if (window.confirm(`"${c.name}" silinsin mi?`)) w(() => deleteDoc(doc(db, 'menuCategories', c.id)), 'Kategori silindi.', `Kategori silindi: ${c.name}`);
              }}>Sil</button></div></div>
        ))}
        <form onSubmit={addCat} className="inline-form"><input placeholder="Yeni kategori (ör. Sıcak içecekler)" value={cn} onChange={(e) => setCn(e.target.value)} /><button className="btn btn-sm">Kategori ekle</button></form>
      </section>

      <section className="panel"><h2>Ürünler</h2>
        {sortedCats.map((c) => (
          <div key={c.id}><h3>{c.name}</h3>
            {items.filter((i) => i.categoryId === c.id).sort((a, b) => (a.order || 0) - (b.order || 0)).map((x) => (
              edit && edit.id === x.id ? (
                <div className="inline-form" key={x.id}>
                  <input value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
                  <input inputMode="decimal" value={edit.price} onChange={(e) => setEdit({ ...edit, price: e.target.value })} placeholder="Fiyat (₺)" />
                  <input value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} placeholder="Açıklama (isteğe bağlı)" />
                  <select value={edit.categoryId} onChange={(e) => setEdit({ ...edit, categoryId: e.target.value })}>{sortedCats.map((k) => <option key={k.id} value={k.id}>{k.name}</option>)}</select>
                  <div className="row-r2 left"><button className="btn btn-sm" onClick={() => saveEdit(x)}>Kaydet</button><button className="btn btn-sm btn-ghost" onClick={() => setEdit(null)}>Vazgeç</button></div>
                </div>
              ) : (
                <div className="row" key={x.id}><div><b>{x.name}</b><small>{tl(x.priceKurus)}{x.active ? '' : ' · satışta değil'}{x.available === false ? ' · tükendi' : ''}</small></div>
                  <div className="row-r2">
                    <button className="btn btn-sm btn-ghost" onClick={() => setEdit({ id: x.id, name: x.name, price: String((x.priceKurus / 100).toFixed(2)).replace('.', ','), categoryId: x.categoryId, description: x.description || '' })}>Düzenle</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => w(() => updateDoc(doc(db, 'menuItems', x.id), { available: x.available === false }), 'Güncellendi.', `${x.name} → ${x.available === false ? 'var' : 'tükendi'}`)}>{x.available === false ? 'Var' : 'Tükendi'}</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => w(() => updateDoc(doc(db, 'menuItems', x.id), { active: !x.active }), 'Güncellendi.', `${x.name} → ${x.active ? 'satıştan kalktı' : 'satışta'}`)}>{x.active ? 'Kaldır' : 'Satışa al'}</button>
                    <button className="btn btn-sm btn-ghost" onClick={() => window.confirm(`"${x.name}" kalıcı silinsin mi?`) && w(() => deleteDoc(doc(db, 'menuItems', x.id)), 'Ürün silindi.', `Ürün silindi: ${x.name}`)}>Sil</button></div></div>
              )
            ))}
          </div>
        ))}
        <form onSubmit={addItem} className="inline-form">
          <select value={ni.categoryId} onChange={(e) => setNi({ ...ni, categoryId: e.target.value })}><option value="">Kategori seçin</option>{sortedCats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
          <input placeholder="Ürün adı" value={ni.name} onChange={(e) => setNi({ ...ni, name: e.target.value })} />
          <input placeholder="Fiyat (₺)" inputMode="decimal" value={ni.price} onChange={(e) => setNi({ ...ni, price: e.target.value })} />
          <input placeholder="Açıklama (isteğe bağlı)" value={ni.description} onChange={(e) => setNi({ ...ni, description: e.target.value })} />
          <button className="btn btn-sm">Ürün ekle</button>
        </form>
      </section>

      <section className="panel"><h2>Toplu ürün ekleme</h2>
        <small>Her satıra bir ürün yazın: Kategori | Ürün | Fiyat. Örnek: Sıcak içecekler | Filtre Kahve | 95</small>
        <form onSubmit={importBulk} className="inline-form"><textarea rows="6" value={bulk} onChange={(e) => setBulk(e.target.value)} placeholder="Kategori | Ürün | Fiyat" /><button className="btn btn-sm">Ekle</button></form>
      </section>
    </>
  );
}
