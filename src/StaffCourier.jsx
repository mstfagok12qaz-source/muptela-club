// Kurye ekranı (Club uygulaması, rol: courier). Staff.jsx'te: if (s.role === 'courier') return <StaffCourier user={user} staff={s} exit={exit} />;
import { useEffect, useRef, useState } from 'react';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase.js';

const call = (n, d) => httpsCallable(functions, n)(d);
const tl = (k) => (k / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
const PAYS = [['nakit', 'Kapıda Nakit'], ['pos', 'Ödeal POS'], ['havale', 'Havale']];

export default function StaffCourier({ user, staff, exit }) {
  const [list, setList] = useState([]); const [err, setErr] = useState(''); const [busy, setBusy] = useState('');
  const [ask, setAsk] = useState(null); const [loc, setLoc] = useState('kapali'); const watch = useRef(null);
  const seen = useRef(new Set());

  useEffect(() => onSnapshot(query(collection(db, 'kuryeSiparis'), where('courierUid', '==', user.uid)), (s) => {
    const rows = s.docs.map((d) => ({ id: d.id, ...d.data() })).filter((r) => r.status !== 'teslim').sort((a, b) => (a.assignedAt?.seconds || 0) - (b.assignedAt?.seconds || 0));
    if (seen.current.size && rows.some((r) => !seen.current.has(r.id))) { try { navigator.vibrate?.([200, 100, 200]); } catch { /* yok say */ } }
    seen.current = new Set(rows.map((r) => r.id)); setList(rows);
  }, (e) => setErr('Siparişler okunamadı: ' + e.message)), [user.uid]);

  // Konum: yalnızca teslim edilecek sipariş varken ve ekran açıkken, en fazla 15 sn'de bir gönderilir.
  const active = list.length > 0;
  useEffect(() => {
    if (!active || !navigator.geolocation) { if (watch.current != null) { navigator.geolocation?.clearWatch(watch.current); watch.current = null; } setLoc(active ? 'yok' : 'kapali'); return undefined; }
    let last = 0;
    watch.current = navigator.geolocation.watchPosition((p) => {
      setLoc('acik'); if (Date.now() - last < 15000) return; last = Date.now();
      call('kuryeKonum', { lat: p.coords.latitude, lng: p.coords.longitude, acc: p.coords.accuracy }).catch(() => {});
    }, (e) => setLoc(e.code === 1 ? 'izin' : 'yok'), { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
    return () => { if (watch.current != null) navigator.geolocation.clearWatch(watch.current); watch.current = null; };
  }, [active]);

  const set = async (o, status, pay) => {
    setBusy(o.id); setErr('');
    try { await call('kuryeDurum', { ticketId: o.id, status, pay }); } catch (e) { setErr(e.message || 'İşlem yapılamadı.'); }
    setBusy(''); setAsk(null);
  };
  const done = (o) => (o.dueKurus > 0 ? setAsk(o) : set(o, 'teslim', ''));
  const maps = (o) => (o.lat != null ? `https://www.google.com/maps/dir/?api=1&destination=${o.lat},${o.lng}` : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(o.address)}`);

  return (
    <div className="app">
      <header className="topbar"><b>🛵 {staff.name}</b><button className="btn btn-sm" onClick={exit}>Çıkış</button></header>
      <main className="content">
        {err && <div className="notice err">{err}</div>}
        {active && loc === 'izin' && <div className="notice">Konum izni kapalı. Telefon ayarlarından konuma izin verirseniz kasadaki harita sizi gösterir.</div>}
        {!list.length && <div className="empty">Şu an size atanmış sipariş yok. Yeni sipariş gelince bildirim alacaksınız.</div>}
        {list.map((o) => (
          <div className="card" key={o.id} style={{ marginBottom: 12 }}>
            <b>{o.name || 'Müşteri'}</b> <span className="muted">{o.status === 'yolda' ? '· yolda' : '· yeni'}</span>
            <p style={{ margin: '6px 0' }}>📍 {o.address || '—'}</p>
            {o.note && <p className="muted">📝 {o.note}</p>}
            <small>{(o.lines || []).join(' · ')}</small>
            <p style={{ margin: '8px 0' }}>{o.dueKurus > 0 ? <b>Tahsil edilecek: {tl(o.dueKurus)}</b> : <span className="muted">Ödeme alındı</span>}</p>
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              {o.phone && <a className="btn btn-sm" href={`tel:${o.phone}`}>📞 Ara</a>}
              <a className="btn btn-sm" href={maps(o)} target="_blank" rel="noreferrer">🗺 Yol tarifi</a>
              {o.status === 'atandi' && <button className="btn btn-primary" disabled={busy === o.id} onClick={() => set(o, 'yolda')}>Yola çıktım</button>}
              {o.status === 'yolda' && <button className="btn btn-primary" disabled={busy === o.id} onClick={() => done(o)}>Teslim ettim</button>}
            </div>
          </div>
        ))}
      </main>
      {ask && (
        <div className="modal-back" onClick={() => setAsk(null)}><div className="modal" onClick={(e) => e.stopPropagation()}>
          <h3>Ödeme nasıl alındı?</h3><p>{tl(ask.dueKurus)}</p>
          {PAYS.map(([k, l]) => <button key={k} className="btn btn-primary" style={{ display: 'block', width: '100%', marginBottom: 8 }} disabled={busy === ask.id} onClick={() => set(ask, 'teslim', k)}>{l}</button>)}
          <button className="btn" onClick={() => setAsk(null)}>Vazgeç</button>
        </div></div>
      )}
    </div>
  );
}
