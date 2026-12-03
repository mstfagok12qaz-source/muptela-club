import { useState } from 'react';
import { collection } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase.js';
import { Notice, Spinner, useCol } from './ui.jsx';
import { ms, trDate } from './lib.js';
import { callErr } from './Orders.jsx';

// Verileri sıfırlama: işletme sahibi talep eder, FARKLI bir kişi (müdür veya başka bir işletme sahibi) onaylar.
// Silme işlemini sunucu yapar; bu ekran yalnızca talep/onay düğmeleri sunar.
const SCOPES = [
  ['muhasebe', 'Muhasebe: gün sonu kayıtları, giderler, toptancı hareketleri ve bakiyeler, avans/maaş, cafe satışı'],
  ['stok', 'Stok: hareketler silinir, stok miktarları 0 olur (kalemler ve reçeteler kalır)'],
  ['siparis', 'Siparişler ve yazdırma kuyruğu (sipariş numaraları yeniden 1\'den başlar)'],
  ['musteri', 'Müşteri puanları ve işlem geçmişi (üyelikler kalır, puanlar 0 olur)'],
];
const STATUS = { bekliyor: 'Onay bekliyor', calisiyor: 'Çalışıyor', tamam: 'Tamamlandı', iptal: 'İptal edildi', hata: 'Hata', suresi_doldu: 'Süresi doldu' };
const label = (k) => SCOPES.find((s) => s[0] === k)?.[1].split(':')[0] || k;

export default function ResetPanel({ staff }) {
  const reqs = useCol(() => collection(db, 'resetRequests'), []);
  const [sel, setSel] = useState({ muhasebe: true, stok: true, siparis: true, musteri: false });
  const [word, setWord] = useState('');
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  if (reqs === null) return <Spinner />;
  const owner = staff.role === 'owner';
  const list = reqs.slice().sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const pending = list.find((x) => x.status === 'bekliyor' && ms(x.expiresAt) > Date.now());
  const run = async (fn, data, done) => {
    setMsg(''); setOk(''); setBusy(true);
    try { await httpsCallable(functions, fn)(data); setOk(done); setWord(''); } catch (e) { setMsg(callErr(e)); }
    setBusy(false);
  };
  const names = (x) => x.scopes.map(label).join(', ');
  return (
    <section className="panel"><h2>Verileri sıfırla (iki kişi onayı)</h2>
      <p className="hint">Sıfırlama geri alınamaz. İşletme sahibi talep eder; <b>farklı bir kişi</b> (müdür veya başka bir işletme sahibi) onaylamadan hiçbir şey silinmez. Personel yetkileri, menü, ayarlar, masalar, toptancı/çalışan/stok tanımları ve reçeteler silinmez. Sıfırlamadan önce Gelir-Gider ve Toptancı ekranlarından Excel (CSV) yedeği indirmeniz önerilir.</p>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      {pending ? (
        <div className="note note-err">
          <b>Onay bekleyen talep</b><br />
          Talep eden: {pending.requestedByName} · {trDate(pending.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}<br />
          Sıfırlanacak: {names(pending)}
          {pending.requestedBy === staff.uid
            ? <p>İkinci bir kişinin onayı bekleniyor. Kendi talebinizi siz onaylayamazsınız.</p>
            : (
              <>
                <p>Onaylarsanız bu veriler <b>hemen ve kalıcı olarak</b> silinir.</p>
                <label className="field">Onaylamak için SIFIRLA yazın<input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" /></label>
                <button className="btn" disabled={busy || word.trim().length < 7} onClick={() => run('sifirlaOnay', { id: pending.id, word }, 'Onaylandı; veriler sıfırlandı.')}>{busy ? 'Sıfırlanıyor… (birkaç dakika sürebilir)' : 'Onayla ve sıfırla'}</button>
              </>
            )}
          <p><button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => run('sifirlaIptal', { id: pending.id }, 'Talep iptal edildi.')}>Talebi iptal et</button></p>
        </div>
      ) : owner ? (
        <>
          <h3>Yeni sıfırlama talebi</h3>
          {SCOPES.map(([k, l]) => <label className="check" key={k}><input type="checkbox" checked={!!sel[k]} onChange={(e) => setSel({ ...sel, [k]: e.target.checked })} /><span>{l}</span></label>)}
          <label className="field">Talep için SIFIRLA yazın<input value={word} onChange={(e) => setWord(e.target.value)} autoComplete="off" /></label>
          <button className="btn" disabled={busy || word.trim().length < 7 || !Object.values(sel).some(Boolean)}
            onClick={() => window.confirm('Talep oluşturulacak. İkinci kişi onaylayana kadar hiçbir veri silinmez. Devam edilsin mi?') && run('sifirlaIstek', { scopes: Object.keys(sel).filter((k) => sel[k]), word }, 'Talep oluşturuldu. İkinci kişinin onayı bekleniyor (24 saat geçerli).')}>Talep oluştur</button>
        </>
      ) : <p className="empty">Onay bekleyen talep yok. Talebi işletme sahibi oluşturur.</p>}
      {list.length > 0 && (
        <>
          <h3>Geçmiş talepler</h3>
          {list.slice(0, 8).map((x) => (
            <div className="row" key={x.id}><div><b>{STATUS[x.status === 'bekliyor' && ms(x.expiresAt) <= Date.now() ? 'suresi_doldu' : x.status] || x.status}</b>
              <small>{trDate(x.createdAt, { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })} · {names(x)} · talep: {x.requestedByName}{x.approvedByName ? ` · onay: ${x.approvedByName}` : ''}</small></div></div>
          ))}
        </>
      )}
    </section>
  );
}
