import { useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase.js';
import { Notice, Spinner, useCol } from './ui.jsx';
import { audit, errText, tl } from './lib.js';
import { callErr, orderNo, STATUS_TEXT } from './Orders.jsx';

// Ürün arama: büyük/küçük harf ve Türkçe karakter farkı önemsiz; "2 latte" yazılırsa adet 2 olarak alınır.
const nf = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z0-9 ]/g, ' ').replace(/(.)\1+/g, '$1').replace(/\s+/g, ' ').trim();
const noV = (s) => s.replace(/[aeiou ]/g, '');
const parseQuery = (q) => { const m = String(q).trim().match(/^(\d{1,2})\s*[x×*]?\s*(.+)$/i); return m ? { n: Math.min(50, Number(m[1])), term: m[2] } : { n: 1, term: String(q).trim() }; };
const FREQ_KEY = 'muptela_freq';
const readFreq = () => { try { return JSON.parse(localStorage.getItem(FREQ_KEY) || '{}'); } catch { return {}; } };
const bumpFreq = (ids) => { try { const f = readFreq(); ids.forEach((i) => { f[i] = (f[i] || 0) + 1; }); localStorage.setItem(FREQ_KEY, JSON.stringify(f)); } catch { /* yok say */ } };

const newKey = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Date.now()) + Math.random().toString(36).slice(2, 12));
export const AREAS = ['Salon', 'Bahçe', 'Teras'];

// Garson / kasiyer / müdür: masa seç, menüden ürün ekle, siparişi gönder.
export default function TablesView({ staff, orders }) {
  const tables = useCol(() => collection(db, 'tables'), []);
  const cats = useCol(() => collection(db, 'menuCategories'), []);
  const items = useCol(() => collection(db, 'menuItems'), []);
  const [sel, setSel] = useState(null);
  const [cat, setCat] = useState('');
  const [cart, setCart] = useState({});
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState(false);
  const [moveTo, setMoveTo] = useState('');
  const [freq, setFreq] = useState(readFreq);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  const key = useRef(newKey());
  if (tables === null || cats === null || items === null) return <Spinner />;

  const open = (orders || []).filter((o) => o.channel === 'masa');
  const tableOrders = (t) => open.filter((o) => o.tableId === t.id);
  const act = tables.filter((t) => t.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0) || String(a.name).localeCompare(String(b.name), 'tr', { numeric: true }));
  const areas = [...new Set(act.map((t) => t.area || 'Diğer'))];
  const shownCats = cats.filter((c) => c.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
  const curCat = shownCats.find((c) => c.id === cat) || shownCats[0];
  const list = curCat ? items.filter((i) => i.categoryId === curCat.id && i.active === true).sort((a, b) => (a.order || 0) - (b.order || 0)) : [];
  const byId = new Map(items.map((i) => [i.id, i]));
  const lines = Object.entries(cart).filter(([, q]) => q > 0).map(([id, qty]) => ({ id, qty, ...byId.get(id) })).filter((l) => l.name);
  const total = lines.reduce((a, l) => a + l.qty * l.priceKurus, 0);
  const setQty = (id, d) => setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(50, (c[id] || 0) + d)) }));
  const sellable = items.filter((i) => i.active === true && i.available !== false);
  const { n: qn, term } = parseQuery(q);
  const tq = nf(term);
  const found = tq ? (() => {
    const toks = tq.split(' ');
    let r = sellable.filter((i) => { const nm = nf(i.name); return toks.every((t) => nm.includes(t)); });
    if (!r.length) r = sellable.filter((i) => { const nm = noV(nf(i.name)); return toks.every((t) => nm.includes(noV(t))); });
    return r.sort((a, b) => (nf(a.name).startsWith(tq) ? 0 : 1) - (nf(b.name).startsWith(tq) ? 0 : 1)).slice(0, 30);
  })() : [];
  const top = sellable.filter((i) => freq[i.id] > 0).sort((a, b) => freq[b.id] - freq[a.id]).slice(0, 12);
  const addFound = (e) => { e.preventDefault(); if (found[0]) { setCart((c) => ({ ...c, [found[0].id]: Math.min(50, (c[found[0].id] || 0) + qn) })); setQ(''); } };
  const cancelOrder = async (o) => {
    if (!window.confirm(`#${orderNo(o)} iptal edilsin mi? Mutfağa iptal fişi gider.`)) return;
    setMsg(''); setOk('');
    try { await httpsCallable(functions, 'siparisDurum')({ orderId: o.id, action: 'iptal' }); setOk(`#${orderNo(o)} iptal edildi.`); } catch (e) { setMsg(callErr(e)); }
  };
  const moveTable = async () => {
    const to = act.find((t) => t.id === moveTo);
    if (!to || !window.confirm(`${sel.name} masasındaki tüm açık siparişler ${to.name} masasına taşınsın mı?`)) return;
    setMsg(''); setOk(''); setBusy(true);
    try { const r = await httpsCallable(functions, 'masaTasi')({ fromId: sel.id, toId: to.id }); setOk(`${r.data.moved} sipariş ${r.data.to} masasına taşındı.`); setSel(to); setMoveTo(''); } catch (e) { setMsg(callErr(e)); }
    setBusy(false);
  };

  const send = async () => {
    setMsg(''); setOk(''); setBusy(true);
    try {
      const r = await httpsCallable(functions, 'masaSiparis')({ tableId: sel.id, clientKey: key.current, note, items: lines.map((l) => ({ id: l.id, qty: l.qty })) });
      setOk(`${sel.name}: sipariş #${r.data.no} gönderildi (${tl(r.data.totalKurus)}).`);
      bumpFreq(lines.map((l) => l.id)); setFreq(readFreq()); setQ('');
      setCart({}); setNote(''); key.current = newKey();
    } catch (e) { setMsg(callErr(e)); }
    setBusy(false);
  };

  if (!sel) {
    return (
      <>
        <h1 className="page">Masalar</h1>
        <Notice kind="ok">{ok}</Notice>
        {act.length === 0 && <p className="empty">Henüz masa tanımlanmadı. Müdür veya işletme sahibi Ayarlar bölümünden masa ekler.</p>}
        {areas.map((a) => (
          <section className="panel" key={a}><h2>{a}</h2>
            <div className="chips">
              {act.filter((t) => (t.area || 'Diğer') === a).map((t) => {
                const os = tableOrders(t);
                return <button key={t.id} className={'chip' + (os.length ? ' on' : '')} onClick={() => { setSel(t); setMsg(''); setOk(''); }}>{t.name}{os.length ? ` · ${os.length} sipariş` : ''}</button>;
              })}
            </div>
          </section>
        ))}
        <small>Dolu masalar koyu renkte görünür.</small>
      </>
    );
  }
  const os = tableOrders(sel);
  return (
    <>
      <div className="row"><h1 className="page">{sel.name}{sel.area ? ` · ${sel.area}` : ''}</h1><button className="btn btn-sm btn-ghost" onClick={() => { setSel(null); setCart({}); setNote(''); }}>‹ Masalar</button></div>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      {os.length > 0 && (
        <section className="panel"><h2>Bu masanın açık siparişleri</h2>
          {os.sort((a, b) => a.no - b.no).map((o) => (
            <div className="row" key={o.id}><div><b>#{orderNo(o)} · {tl(o.totalKurus)}</b><small>{STATUS_TEXT[o.status]}{o.payment === 'tahsil' ? ' · Ödendi' : ''} · {o.items.map((x) => `${x.qty}× ${x.name}`).join(', ')}</small></div>{o.payment !== 'tahsil' && o.status !== 'teslim' && <button className="btn btn-sm btn-ghost" onClick={() => cancelOrder(o)}>İptal</button>}</div>
          ))}
        </section>
      )}
      {os.length > 0 && act.length > 1 && (
        <section className="panel"><h2>Masayı taşı</h2>
          <div className="inline-form"><select value={moveTo} onChange={(e) => setMoveTo(e.target.value)}><option value="">Hedef masa…</option>{act.filter((t) => t.id !== sel.id).map((t) => <option key={t.id} value={t.id}>{t.name}{t.area ? ` · ${t.area}` : ''}{tableOrders(t).length ? ' (dolu — birleşir)' : ''}</option>)}</select>
            <button className="btn btn-sm" disabled={!moveTo || busy} onClick={moveTable}>Taşı</button></div>
          <small>Bu masanın tüm açık siparişleri hedef masaya geçer. Hedef masa doluysa siparişler birleşir. Mutfağa bilgi fişi gider.</small>
        </section>
      )}
      <form className="panel" onSubmit={addFound}>
        <input className="search" type="search" placeholder="Ürün ara… (ör. latte, 2 tost)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Ürün ara" />
        {tq && found.length === 0 && <p className="empty">Ürün bulunamadı.</p>}
        {found.map((i) => (
          <div className="row" key={i.id}><div><b>{i.name}</b><small>{tl(i.priceKurus)}</small></div>
            <div className="qty"><button type="button" className="btn btn-sm btn-ghost" onClick={() => setQty(i.id, -1)} disabled={!cart[i.id]} aria-label="Azalt">−</button><span>{cart[i.id] || 0}</span><button type="button" className="btn btn-sm" onClick={() => setQty(i.id, qn)} aria-label="Ekle">+{qn > 1 ? qn : ''}</button></div></div>
        ))}
        {tq && found.length > 0 && <small>Enter: ilk ürünü{qn > 1 ? ` ${qn} adet` : ''} ekler.</small>}
        {!tq && top.length > 0 && (<><small>Sık kullanılanlar</small><div className="chips">{top.map((i) => <button type="button" key={i.id} className={'chip' + (cart[i.id] ? ' on' : '')} onClick={() => setQty(i.id, 1)}>{i.name}{cart[i.id] ? ` ×${cart[i.id]}` : ''}</button>)}</div></>)}
        <label className="check"><input type="checkbox" checked={quick} onChange={(e) => setQuick(e.target.checked)} /><span>Hızlı giriş (dokununca +1)</span></label>
      </form>
      {shownCats.length === 0 ? <p className="empty">Menü henüz hazırlanmadı.</p> : (
        <>
          <div className="chips" role="tablist">
            {shownCats.map((c) => <button key={c.id} className={'chip' + (curCat && curCat.id === c.id ? ' on' : '')} onClick={() => setCat(c.id)}>{c.name}</button>)}
          </div>
          <section className="panel">
            {list.length === 0 && <p className="empty">Bu kategoride ürün yok.</p>}
            {quick && list.length > 0 && (
              <div className="chips">{list.filter((i) => i.available !== false).map((i) => (
                <button type="button" key={i.id} className={'chip' + (cart[i.id] ? ' on' : '')} onClick={() => setQty(i.id, 1)} onContextMenu={(e) => { e.preventDefault(); setQty(i.id, -1); }}>{i.name} · {tl(i.priceKurus)}{cart[i.id] ? ` ×${cart[i.id]}` : ''}</button>
              ))}</div>
            )}
            {!quick && list.map((i) => (
              <div className="row" key={i.id}>
                <div><b>{i.name}</b><small>{tl(i.priceKurus)}</small></div>
                {i.available === false ? <span className="muted">Tükendi</span> : (
                  <div className="qty">
                    <button className="btn btn-sm btn-ghost" onClick={() => setQty(i.id, -1)} disabled={!cart[i.id]} aria-label="Azalt">−</button>
                    <span>{cart[i.id] || 0}</span>
                    <button className="btn btn-sm" onClick={() => setQty(i.id, 1)} aria-label="Artır">+</button>
                  </div>
                )}
              </div>
            ))}
          </section>
        </>
      )}
      {lines.length > 0 && (
        <section className="panel"><h2>Sipariş — {sel.name}</h2>
          {lines.map((l) => <div className="row" key={l.id}><div><b>{l.qty} × {l.name}</b><small>{tl(l.qty * l.priceKurus)}</small></div><div className="qty"><button className="btn btn-sm btn-ghost" onClick={() => setQty(l.id, -1)} aria-label="Azalt">−</button><span>{l.qty}</span><button className="btn btn-sm" onClick={() => setQty(l.id, 1)} aria-label="Artır">+</button></div></div>)}
          <div className="row"><b>Toplam</b><b>{tl(total)}</b></div>
          <textarea rows="2" maxLength="200" placeholder="Not (ör. şekersiz, soğansız)" value={note} onChange={(e) => setNote(e.target.value)} />
          <button className="btn" disabled={busy} onClick={send}>{busy ? 'Gönderiliyor…' : 'Siparişi gönder'}</button>
          <small>Sipariş gönderilince mutfak yazıcısından otomatik çıkar ve mutfağa/bara düşer. Ödemeyi kasiyer alınca kasa fişi çıkar. Hızlı girişte yanlış eklediğinizi alttaki sipariş kutusundan silebilirsiniz.</small>
        </section>
      )}
    </>
  );
}

// Müdür / işletme sahibi: masa tanımları (Ayarlar içinde).
export function TableAdmin({ staff }) {
  const tables = useCol(() => collection(db, 'tables'), []);
  const [f, setF] = useState({ area: 'Salon', from: '1', count: '10', prefix: 'Masa' });
  const [name, setName] = useState('');
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  if (tables === null) return <Spinner />;
  const sorted = tables.slice().sort((a, b) => String(a.area).localeCompare(String(b.area), 'tr') || (a.order || 0) - (b.order || 0));
  const w = async (fn, done, log) => { setMsg(''); setOk(''); try { await fn(); const b = writeBatch(db); audit(b, staff, 'ayar', log); await b.commit(); setOk(done); } catch (e) { setMsg(errText(e)); } };
  const addOne = (e) => { e.preventDefault(); if (!name.trim()) return;
    w(async () => { await addDoc(collection(db, 'tables'), { name: name.trim().slice(0, 40), area: f.area.trim().slice(0, 30), order: tables.length + 1, active: true, createdAt: serverTimestamp() }); setName(''); }, 'Masa eklendi.', `Masa eklendi: ${name} (${f.area})`); };
  const addMany = (e) => { e.preventDefault();
    const n = Math.floor(Number(f.count)); const s = Math.floor(Number(f.from));
    if (!(n >= 1 && n <= 60) || !(s >= 0 && s <= 999)) return setMsg('Başlangıç numarası ve masa sayısı (en fazla 60) geçerli olmalı.');
    w(async () => {
      const b = writeBatch(db);
      for (let i = 0; i < n; i += 1) b.set(doc(collection(db, 'tables')), { name: `${f.prefix.trim() || 'Masa'} ${s + i}`.slice(0, 40), area: f.area.trim().slice(0, 30), order: tables.length + i + 1, active: true, createdAt: serverTimestamp() });
      await b.commit();
    }, `${n} masa eklendi.`, `${n} masa eklendi (${f.area})`); };
  return (
    <section className="panel"><h2>Masalar</h2>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      {sorted.map((t) => (
        <div className="row" key={t.id}><div><b>{t.name}</b><small>{t.area}{t.active === false ? ' · pasif' : ''}</small></div>
          <div className="row-r2">
            <button className="btn btn-sm btn-ghost" onClick={() => w(() => updateDoc(doc(db, 'tables', t.id), { active: t.active === false }), 'Güncellendi.', `Masa ${t.name} → ${t.active === false ? 'aktif' : 'pasif'}`)}>{t.active === false ? 'Aç' : 'Kapat'}</button>
            <button className="btn btn-sm btn-ghost" onClick={() => window.confirm(`"${t.name}" silinsin mi?`) && w(() => deleteDoc(doc(db, 'tables', t.id)), 'Masa silindi.', `Masa silindi: ${t.name}`)}>Sil</button></div></div>
      ))}
      <h3>Toplu masa ekle</h3>
      <form onSubmit={addMany} className="inline-form">
        <input list="areas" placeholder="Bölüm (Salon, Bahçe…)" value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} />
        <datalist id="areas">{AREAS.map((a) => <option key={a} value={a} />)}</datalist>
        <input placeholder="Ön ad (Masa)" value={f.prefix} onChange={(e) => setF({ ...f, prefix: e.target.value })} />
        <input inputMode="numeric" placeholder="İlk no" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <input inputMode="numeric" placeholder="Adet" value={f.count} onChange={(e) => setF({ ...f, count: e.target.value })} />
        <button className="btn btn-sm">Ekle</button>
      </form>
      <h3>Tek masa ekle</h3>
      <form onSubmit={addOne} className="inline-form"><input placeholder="Masa adı (ör. VIP köşe)" value={name} onChange={(e) => setName(e.target.value)} /><button className="btn btn-sm">Masa ekle</button></form>
      <small>Masalar bölümlere ayrılır (Salon, Bahçe, Teras gibi). Garson ekranında bölüm bölüm görünür.</small>
    </section>
  );
}
