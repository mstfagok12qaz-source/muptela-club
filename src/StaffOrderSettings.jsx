import { useState } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { closedText, openState } from './hours.js';
import { Notice, useDocRT } from './ui.jsx';
import { callErr } from './Orders.jsx';
import { DeliveryEditor, HoursEditor } from './StaffMenu.jsx';

// Gel-Al ve Paket servis: aç/kapat, çalışma saatleri, ücret ve bölgeler (siparişleri POS alır; ayar burada)
export default function OrderSettings({ staff, hours }) {
  const [msg, setMsg] = useState('');
  const delivery = useDocRT(() => doc(db, 'settings', 'delivery'), []);
  const toggleTemp = (ch) => {
    const cur = hours && hours[ch] ? hours[ch].tempClosed === true : false;
    setDoc(doc(db, 'settings', 'hours'), { [ch]: { tempClosed: !cur } }, { merge: true }).catch((e) => setMsg(callErr(e)));
  };
  return (
    <>
      <section className="panel"><h2>Sipariş kabul durumu</h2>
        {[['gelal', 'Gel-Al'], ['paket', 'Paket servis']].map(([ch, name]) => {
          const off = ch === 'paket' && delivery?.enabled !== true;
          const op = openState(hours, ch).open && !off;
          return (
            <div className="row" key={ch}>
              <div><b>{name}: <span className={op ? 'chip-open' : 'chip-closed'}>{op ? 'Açık' : 'Kapalı'}</span></b>{off ? <small>Paket servis kapalı. Aşağıdaki ayardan açın.</small> : !op && <small>{closedText(hours, ch)}</small>}</div>
              {!off && <button className="btn btn-sm btn-ghost" onClick={() => toggleTemp(ch)}>{hours?.[ch]?.tempClosed ? 'Tekrar aç' : 'Geçici kapat'}</button>}
            </div>
          );
        })}
        <Notice kind="err">{msg}</Notice>
      </section>
      <DeliveryEditor staff={staff} />
      <HoursEditor staff={staff} />
    </>
  );
}
