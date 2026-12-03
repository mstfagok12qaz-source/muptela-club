import { useEffect, useRef, useState } from 'react';
import { collection, doc, query, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase.js';
import { closedText, openState } from './hours.js';
import { Notice, Spinner, useCol, useDocRT } from './ui.jsx';
import { matchZone, ms, tl, trDate } from './lib.js';

export const ORDER_PHONE = '05306776878';
const PHONE_TEXT = '0530 677 68 78';
export const STATUS_TEXT = {
  yeni: 'Onay bekliyor', onaylandi: 'Onaylandı', hazirlaniyor: 'Hazırlanıyor', hazir: 'Hazır',
  yolda: 'Yolda', teslim: 'Teslim edildi', iptal: 'İptal edildi',
};
export const statusText = (o) => (o.status === 'hazir' ? (o.channel === 'paket' ? 'Hazır, kurye alacak' : 'Hazır, kasadan alabilirsiniz') : STATUS_TEXT[o.status]);
export const orderNo = (o) => o.noText || String(o.no);
export const callErr = (e) => (String(e?.code || '').startsWith('functions/') && e.code !== 'functions/internal' && e.message
  ? e.message : 'Bir sorun oluştu. İnternet bağlantınızı kontrol edip tekrar deneyin.');
const newKey = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '') : String(Date.now()) + Math.random().toString(36).slice(2, 12));
export const addressLine = (a) => (a ? [a.neighborhood && `${a.neighborhood} Mah.`, a.street, a.detail, 'Reyhanlı'].filter(Boolean).join(', ') : '');

// Müşteri: menü, sepet ve siparişlerim (Gel-Al ve Paket servis)
export default function OrderTab({ customer, goProfile }) {
  const hours = useDocRT(() => doc(db, 'settings', 'hours'), []);
  const delivery = useDocRT(() => doc(db, 'settings', 'delivery'), []);
  const cats = useCol(() => collection(db, 'menuCategories'), []);
  const items = useCol(() => collection(db, 'menuItems'), []);
  const orders = useCol(() => query(collection(db, 'orders'), where('customerId', '==', customer.id)), [customer.id]);
  const [channel, setChannel] = useState('gelal');
  const [cart, setCart] = useState({});
  const [note, setNote] = useState('');
  const [cat, setCat] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  const [, tick] = useState(0);
  const key = useRef(newKey());
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);

  if (cats === null || items === null || hours === undefined || delivery === undefined) return <Spinner />;
  const paket = channel === 'paket';
  const paketOn = delivery?.enabled === true;
  const open = openState(hours, channel).open && (!paket || paketOn);
  const fee = paket ? (Number.isInteger(delivery?.feeKurus) && delivery.feeKurus >= 0 ? delivery.feeKurus : 5000) : 0;
  const minOrder = paket && Number.isInteger(delivery?.minOrderKurus) ? delivery.minOrderKurus : 0;
  const zones = Array.isArray(delivery?.zones) ? delivery.zones : [];
  const a = customer.address || {};
  const addrOk = !!(a.neighborhood && a.street && a.detail);
  const zoneOk = !zones.length || !!matchZone(zones, a.neighborhood);

  const shownCats = cats.filter((c) => c.active !== false).sort((x, y) => (x.order || 0) - (y.order || 0));
  const cur = shownCats.find((c) => c.id === cat) || shownCats[0];
  const list = items.filter((i) => i.active === true && cur && i.categoryId === cur.id).sort((x, y) => (x.order || 0) - (y.order || 0) || x.name.localeCompare(y.name, 'tr'));
  const byId = Object.fromEntries(items.map((i) => [i.id, i]));
  const lines = Object.entries(cart).filter(([id, q]) => q > 0 && byId[id]).map(([id, q]) => ({ ...byId[id], qty: q }));
  const sub = lines.reduce((s, l) => s + l.qty * l.priceKurus, 0);
  const total = sub + fee;
  const setQty = (id, d) => { setMsg(''); setOk(''); setCart((c) => ({ ...c, [id]: Math.max(0, Math.min(20, (c[id] || 0) + d)) })); };
  const blocked = paket && (!addrOk || !zoneOk);
  const tooLow = paket && sub < minOrder;

  const send = async () => {
    setMsg(''); setOk(''); setBusy(true);
    try {
      const r = await httpsCallable(functions, 'siparisVer')({ clientKey: key.current, channel, note, items: lines.map((l) => ({ id: l.id, qty: l.qty })) });
      setCart({}); setNote(''); key.current = newKey();
      setOk(`Siparişiniz alındı (#${r.data.no}). Onaylanınca bildirim alacaksınız. Ödeme ${paket ? 'kapıda, kuryeye' : 'teslim alırken kasada'} nakit veya POS ile yapılır.`);
    } catch (e) { setMsg(callErr(e)); }
    setBusy(false);
  };
  const cancel = async (o) => {
    if (!window.confirm('Siparişiniz iptal edilsin mi?')) return;
    setMsg(''); setOk('');
    try { await httpsCallable(functions, 'siparisDurum')({ orderId: o.id, action: 'iptal' }); setOk('Sipariş iptal edildi.'); } catch (e) { setMsg(callErr(e)); }
  };
  const mine = (orders || []).slice().sort((x, y) => ms(y.createdAt) - ms(x.createdAt)).slice(0, 8);

  return (
    <>
      <div className="chips" role="tablist" aria-label="Sipariş türü">
        <button className={'chip' + (!paket ? ' on' : '')} onClick={() => { setChannel('gelal'); setMsg(''); setOk(''); }}>Gel-Al</button>
        <button className={'chip' + (paket ? ' on' : '')} onClick={() => { setChannel('paket'); setMsg(''); setOk(''); }}>Paket servis</button>
      </div>
      <section className="panel">
        <h2>{paket ? 'Paket servis sipariş' : 'Gel-Al sipariş'}</h2>
        <p className={open ? 'chip-open' : 'chip-closed'}>
          {open ? 'Şu an sipariş alıyoruz' : paket && !paketOn ? 'Paket servis şu an kapalı.' : closedText(hours, channel)}
        </p>
        <small>{paket
          ? `Yalnızca Reyhanlı içine servis yapıyoruz. Paket ücreti ${tl(fee)} (bu ücrete puan verilmez). Ödeme kapıda nakit veya POS ile alınır.`
          : 'Siparişinizi verin, hazır olunca bildirim gelsin. Ödeme kasada nakit veya POS ile alınır; puanınız ödeme alındığında eklenir.'}</small>
        {paket && minOrder > 0 && <small>En az sipariş tutarı: {tl(minOrder)} (paket ücreti hariç).</small>}
      </section>

      {paket && (
        <section className="panel"><h2>Teslimat adresiniz</h2>
          {addrOk ? <p>{a.neighborhood} Mah., {a.street}, {a.detail}, Reyhanlı{a.note ? ` · ${a.note}` : ''}<br />Telefon: {customer.phone}</p>
            : <p className="note note-err">Paket servis için adresinizi Profil sekmesinden kaydedin.</p>}
          {addrOk && !zoneOk && <p className="note note-err">Mahalleniz ({a.neighborhood}) paket servis bölgemizin dışında.</p>}
          <button className="btn btn-sm btn-ghost" onClick={goProfile}>{addrOk ? 'Adresi değiştir' : 'Adresi gir'}</button>
        </section>
      )}
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      {mine.some((o) => o.open) && (
        <a className="btn btn-ghost" href={`tel:${ORDER_PHONE}`}>Sipariş durumunu öğrenmek için ara · {PHONE_TEXT}</a>
      )}

      {shownCats.length === 0 ? <p className="empty">Menü henüz hazırlanmadı.</p> : (
        <>
          <div className="chips" role="tablist">
            {shownCats.map((c) => <button key={c.id} className={'chip' + (cur && cur.id === c.id ? ' on' : '')} onClick={() => setCat(c.id)}>{c.name}</button>)}
          </div>
          <section className="panel">
            {list.length === 0 && <p className="empty">Bu kategoride ürün yok.</p>}
            {list.map((i) => (
              <div className="row" key={i.id}>
                <div><b>{i.name}</b>{i.description ? <small>{i.description}</small> : null}<small>{tl(i.priceKurus)}</small></div>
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
        <section className="panel">
          <h2>Sepetiniz</h2>
          {lines.map((l) => <div className="row" key={l.id}><div><b>{l.qty} × {l.name}</b></div><span>{tl(l.qty * l.priceKurus)}</span></div>)}
          {paket && <div className="row"><span>Paket ücreti</span><span>{tl(fee)}</span></div>}
          <div className="row"><b>Toplam</b><b>{tl(total)}</b></div>
          <textarea rows="2" maxLength="200" placeholder="Sipariş notu (isteğe bağlı)" value={note} onChange={(e) => setNote(e.target.value)} />
          {tooLow && <p className="note note-err">Paket servis için en az {tl(minOrder)} ürün siparişi gerekir.</p>}
          <button className="btn" disabled={busy || !open || blocked || tooLow} onClick={send}>
            {busy ? 'Gönderiliyor…' : !open ? 'Şu an sipariş alınmıyor' : blocked ? 'Adres gerekli' : 'Siparişi ver'}
          </button>
          <small>Fiyatlar sipariş verildiğinde sistemde yeniden hesaplanır.</small>
        </section>
      )}

      {mine.length > 0 && (
        <section className="panel"><h2>Siparişlerim</h2>
          {mine.map((o) => (
            <div className="row" key={o.id}>
              <div><b>#{orderNo(o)} · {o.channel === 'paket' ? 'Paket · ' : ''}{tl(o.totalKurus)}</b>
                <small>{o.items.map((x) => `${x.qty}× ${x.name}`).join(', ')}{o.deliveryFeeKurus ? ` + paket ücreti ${tl(o.deliveryFeeKurus)}` : ''}</small>
                <small>{statusText(o)}{o.status !== 'iptal' ? (o.payment === 'tahsil' ? ' · Ödendi' : o.channel === 'paket' ? ' · Ödeme kapıda' : ' · Ödeme kasada') : ''} · {trDate(o.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</small></div>
              <div className="row-r2">
                {o.open && <a className="btn btn-sm btn-ghost" href={`tel:${ORDER_PHONE}`}>Ara</a>}
                {o.status === 'yeni' && <button className="btn btn-sm btn-ghost" onClick={() => cancel(o)}>İptal</button>}
              </div>
            </div>
          ))}
        </section>
      )}
    </>
  );
}
