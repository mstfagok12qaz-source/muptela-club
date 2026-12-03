import { useEffect, useRef, useState } from 'react';
import { collection, doc, query, setDoc, where } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase.js';
import { closedText, openState } from './hours.js';
import { Notice, Spinner, useCol, useDocRT } from './ui.jsx';
import { ms, tl, trDate } from './lib.js';
import { addressLine, callErr, orderNo, statusText } from './Orders.jsx';

export const useOpenOrders = (enabled = true) => useCol(() => (enabled ? query(collection(db, 'orders'), where('open', '==', true)) : null), [enabled]);

// Yeni sipariş gelince sesli + titreşimli uyarı (tarayıcı izin verirse).
export function useOrderAlert(orders) {
  const seen = useRef(null);
  useEffect(() => {
    if (!orders) return;
    const ids = new Set(orders.filter((o) => o.status === 'yeni' || (o.channel === 'masa' && o.status === 'onaylandi')).map((o) => o.id)); // masa siparişi 'onaylandı' açılır
    if (seen.current && [...ids].some((id) => !seen.current.has(id))) {
      try {
        const A = window.AudioContext || window.webkitAudioContext; const ctx = new A();
        [0, 0.25].forEach((t) => { const o = ctx.createOscillator(); const g = ctx.createGain(); o.connect(g); g.connect(ctx.destination); o.frequency.value = 880; g.gain.value = 0.2; o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.15); });
      } catch { /* ses çalınamadı */ }
      try { navigator.vibrate?.([200, 100, 200]); } catch { /* yok say */ }
    }
    seen.current = ids;
  }, [orders]);
}

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Elle fiş yazdırma (Sürüm 1). Otomatik yazıcı köprüsü Sürüm 2'de gelir. Mali değeri yoktur.
export function printTicket(o, kind, businessName) {
  const when = trDate(o.createdAt, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const lines = o.items.map((x) => (kind === 'mutfak'
    ? `<div class="big">${x.qty} x ${esc(x.name)}</div>`
    : `<div class="r"><span>${x.qty} x ${esc(x.name)}</span><span>${tl(x.qty * x.priceKurus)}</span></div>`)).join('');
  const paket = o.channel === 'paket';
  const chName = paket ? 'PAKET' : o.channel === 'masa' ? 'MASA' : 'GEL-AL';
  const body = kind === 'mutfak'
    ? `<h1>MUTFAK</h1><h1>${chName} #${esc(orderNo(o))}</h1><div>${when}</div><div>${esc(o.customerName)}</div><hr>${lines}${o.note ? `<hr><div class="big">NOT: ${esc(o.note)}</div>` : ''}`
    : `<h2>${esc(businessName)}</h2><div>${chName} #${esc(orderNo(o))} · ${when}</div><div>${esc(o.customerName)}</div>${paket ? `<div>${esc(addressLine(o.address))}</div>${o.address?.note ? `<div>Tarif: ${esc(o.address.note)}</div>` : ''}<div>Tel: ${esc(o.customerPhone)}</div>` : ''}<hr>${lines}${paket ? `<div class="r"><span>Paket ücreti</span><span>${tl(o.deliveryFeeKurus || 0)}</span></div>` : ''}${o.note ? `<div>Not: ${esc(o.note)}</div>` : ''}<hr><div class="r big"><span>TOPLAM</span><span>${tl(o.totalKurus)}</span></div><div>Ödeme: ${o.payment === 'tahsil' ? (o.paymentMethod === 'pos' ? 'POS' : 'Nakit') + ' alındı' : paket ? 'Kapıda alınacak' : 'Kasada alınacak'}</div><hr><div class="c">Mali değeri yoktur (bilgi fişi)</div>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  const d = f.contentWindow.document;
  d.open();
  d.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:80mm auto;margin:3mm}body{font:13px monospace;width:72mm;margin:0}h1,h2{margin:2px 0;text-align:center}h1{font-size:22px}.big{font-size:16px;font-weight:bold;margin:3px 0}.r{display:flex;justify-content:space-between}.c{text-align:center}hr{border:0;border-top:1px dashed #000}</style></head><body>${body}</body></html>`);
  d.close();
  setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 300);
}

// kitchen: mutfak (fiyatsız, hazırlama düğmeleri) · waiter: garson (hazır/teslim düğmeleri) · viewOnly + station: barista / aşçı (yalnızca görür, kendi ürünleri)
export default function StaffOrders({ orders, hours, admin, kitchen, waiter = false, viewOnly = false, station = '', settings }) {
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState('');
  const [, tick] = useState(0);
  const delivery = useDocRT(() => doc(db, 'settings', 'delivery'), []);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);
  if (orders === null) return <Spinner />;
  const lite = kitchen || viewOnly; // fiyatsız, sade görünüm
  const mineLines = (o) => (viewOnly ? o.items.filter((x) => !x.station || x.station === station) : o.items);
  const list = orders
    .filter((o) => (!lite || o.status !== 'yeni') && (!viewOnly || (o.status !== 'iptal' && mineLines(o).length > 0)))
    .sort((a, b) => ms(a.createdAt) - ms(b.createdAt));

  const call = async (name, data, done, id) => {
    setMsg(''); setOk(''); setBusy(id);
    try { const r = await httpsCallable(functions, name)(data); setOk(typeof done === 'function' ? done(r.data) : done); } catch (e) { setMsg(callErr(e)); }
    setBusy('');
  };
  const act = (o, action, label) => {
    if (action === 'iptal' && !window.confirm(`#${orderNo(o)} iptal edilsin mi?`)) return;
    call('siparisDurum', { orderId: o.id, action }, label, o.id + action);
  };
  const pay = (o, method) => {
    if (!window.confirm(`#${orderNo(o)}: ${tl(o.totalKurus)} ${method === 'pos' ? 'POS ile' : 'nakit'} tahsil edildi mi?`)) return;
    call('tahsilat', { orderId: o.id, method }, (r) => (o.channel === 'masa' ? 'Ödeme alındı.' : `Ödeme alındı. Müşteriye +${r.points} puan eklendi.`), o.id + method);
  };
  const toggleTemp = (ch) => {
    const cur = hours && hours[ch] ? hours[ch].tempClosed === true : false;
    setDoc(doc(db, 'settings', 'hours'), { [ch]: { tempClosed: !cur } }, { merge: true }).catch((e) => setMsg(callErr(e)));
  };

  return (
    <>
      {!lite && !waiter && (
        <section className="panel"><h2>Sipariş kabul durumu</h2>
          {[['gelal', 'Gel-Al'], ['paket', 'Paket servis']].map(([ch, name]) => {
            const off = ch === 'paket' && delivery?.enabled !== true;
            const op = openState(hours, ch).open && !off;
            return (
              <div className="row" key={ch}>
                <div><b>{name}: <span className={op ? 'chip-open' : 'chip-closed'}>{op ? 'Açık' : 'Kapalı'}</span></b>{off ? <small>Paket servis kapalı. Menü sekmesinden açın.</small> : !op && <small>{closedText(hours, ch)}</small>}</div>
                {admin && !off && <button className="btn btn-sm btn-ghost" onClick={() => toggleTemp(ch)}>{hours?.[ch]?.tempClosed ? 'Tekrar aç' : 'Geçici kapat'}</button>}
              </div>
            );
          })}
          <small>Saatleri ve paket servis ayarlarını Menü sekmesinden yönetici değiştirir.</small>
        </section>
      )}
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      {list.length === 0 && <p className="empty">Açık sipariş yok.</p>}
      {list.map((o) => {
        const wait = Math.max(0, Math.round((Date.now() - ms(o.createdAt)) / 60000));
        const b = (action, text, cls = '') => <button key={action} className={'btn btn-sm ' + cls} disabled={busy.startsWith(o.id)} onClick={() => act(o, action, `#${orderNo(o)}: ${text}`)}>{text}</button>;
        const canPay = !lite && !waiter && o.payment === 'bekliyor' && ['onaylandi', 'hazirlaniyor', 'hazir', 'yolda', 'teslim'].includes(o.status);
        return (
          <section className={'panel order' + (o.status === 'yeni' ? ' order-new' : '')} key={o.id}>
            <div className="row"><b>#{orderNo(o)} · {o.channel === 'paket' ? 'PAKET · ' : o.channel === 'masa' ? 'MASA · ' : ''}{o.customerName}</b><span className="muted">{wait} dk</span></div>
            <small>{statusText(o)} · {viewOnly ? '' : o.payment === 'tahsil' ? `Ödendi (${o.paymentMethod === 'pos' ? 'POS' : 'Nakit'}) · ` : 'Ödeme bekliyor · '}{o.channel === 'masa' && o.waiterName ? `Garson: ${o.waiterName} · ` : ''}{trDate(o.createdAt, { hour: '2-digit', minute: '2-digit' })}</small>
            <ul className="lines">{mineLines(o).map((x) => <li key={x.id}>{x.qty} × {x.name}{lite ? '' : ` · ${tl(x.qty * x.priceKurus)}`}</li>)}</ul>
            {o.note && <p className="note note-ok">Not: {o.note}</p>}
            {!lite && !waiter && o.channel === 'paket' && (
              <p className="note note-ok">{addressLine(o.address)}{o.address?.note ? ` · Tarif: ${o.address.note}` : ''}<br />Tel: <a href={`tel:${o.customerPhone}`}>{o.customerPhone}</a></p>
            )}
            {!lite && !waiter && o.deliveryFeeKurus > 0 && <div className="row"><span>Paket ücreti (puansız)</span><span>{tl(o.deliveryFeeKurus)}</span></div>}
            {!lite && <div className="row"><b>Toplam</b><b>{tl(o.totalKurus)}</b></div>}
            {!viewOnly && <div className="row-r2 left">
              {!kitchen && !waiter && o.status === 'yeni' && b('onayla', 'Onayla')}
              {o.status === 'onaylandi' && b('hazirlaniyor', 'Hazırlanıyor')}
              {o.status === 'hazirlaniyor' && b('hazir', 'Hazır')}
              {!kitchen && !waiter && o.status === 'hazir' && o.channel === 'paket' && b('yolda', 'Yola çıktı')}
              {!kitchen && ((o.status === 'hazir' && o.channel !== 'paket') || (o.status === 'yolda' && !waiter)) && b('teslim', o.channel === 'masa' ? 'Servis edildi' : 'Teslim edildi')}
              {canPay && <><button className="btn btn-sm" disabled={busy.startsWith(o.id)} onClick={() => pay(o, 'nakit')}>Nakit tahsil</button><button className="btn btn-sm" disabled={busy.startsWith(o.id)} onClick={() => pay(o, 'pos')}>POS tahsil</button></>}
              {!kitchen && !waiter && <button className="btn btn-sm btn-ghost" disabled={busy.startsWith(o.id)} onClick={() => call('fisYazdir', { orderId: o.id }, `#${orderNo(o)}: fiş yazıcılara gönderildi.`, o.id + 'fis')}>Fiş yazdır</button>}
              <button className="btn btn-sm btn-ghost" onClick={() => printTicket(o, 'mutfak', settings.businessName)}>Mutfak (tarayıcı)</button>
              {!kitchen && !waiter && <button className="btn btn-sm btn-ghost" onClick={() => printTicket(o, 'kasa', settings.businessName)}>Kasa (tarayıcı)</button>}
              {!kitchen && (!waiter || o.status === 'yeni' || o.channel === 'masa') && o.status !== 'iptal' && o.payment !== 'tahsil' && b('iptal', 'İptal', 'btn-ghost')}
            </div>}
          </section>
        );
      })}
    </>
  );
}
