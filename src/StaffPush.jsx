import { useEffect, useState } from 'react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from './firebase.js';
import { getPushToken, isIOS, pushStatus, requestPush } from './push.js';

// Personel bildirimi: bu cihazı (telefon/tarayıcı) personel bildirimlerine kaydeder.
// Kayıtlı cihaz, uygulama kapalıyken bile rolüne düşen bildirimleri (sipariş, iptal, paket) alır.
const platformOf = () => (isIOS() ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : 'diger');
const save = (uid, token) => setDoc(doc(db, 'staff', uid, 'pushTokens', token), { uid, token, platform: platformOf(), updatedAt: serverTimestamp() }, { merge: true });

export default function StaffPush({ uid }) {
  const [st, setSt] = useState('...'); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    (async () => {
      const s = await pushStatus(); if (off) return; setSt(s);
      if (s === 'granted') { try { const t = await getPushToken(); if (t) await save(uid, t); } catch { /* sonra yeniden denenir */ } } // izin varsa kaydı sessizce yenile
    })();
    return () => { off = true; };
  }, [uid]);
  const enable = async () => {
    setBusy(true); setMsg('');
    try { const r = await requestPush(); setSt(r.perm || (await pushStatus())); if (r.ok) { await save(uid, r.token); setMsg('Bu cihaz personel bildirimlerine kaydedildi.'); } else setMsg('İzin verilmedi. Tarayıcı/telefon ayarlarından bildirime izin verin.'); }
    catch (e) { setMsg('Kaydedilemedi: ' + (e.message || e)); } finally { setBusy(false); }
  };
  if (st === '...' || st === 'unconfigured') return null;
  if (st === 'granted') return <p className="hint">🔔 Bu cihaz personel bildirimleri için kayıtlı (uygulama kapalıyken de bildirim gelir).</p>;
  return (
    <section className="panel">
      <h2>Personel bildirimleri</h2>
      {st === 'ios-install' ? <p>iPhone'da bildirim için uygulamayı ana ekrana ekleyin (Paylaş → Ana Ekrana Ekle), oradan açıp bu düğmeye basın.</p>
        : st === 'unsupported' ? <p>Bu tarayıcı bildirimi desteklemiyor.</p>
        : <p>Sipariş, iptal ve paket bildirimlerini bu cihazda uygulama kapalıyken de alın.</p>}
      {st !== 'ios-install' && st !== 'unsupported' && <button className="btn" disabled={busy || st === 'denied'} onClick={enable}>{st === 'denied' ? 'Engellendi (ayarlardan izin verin)' : 'Bildirimleri aç'}</button>}
      {msg && <p className="hint">{msg}</p>}
    </section>
  );
}
