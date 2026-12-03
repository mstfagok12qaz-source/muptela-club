import { useEffect, useState } from 'react';
import { collection, doc, limit, orderBy, query, writeBatch } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase.js';
import { Notice, Spinner, useCol, useDocRT } from './ui.jsx';
import { audit, errText, ms, trDate } from './lib.js';

const MODES = [
  ['manuel', 'Elle yazdırma', 'Kasiyer siparişteki "Fiş yazdır" düğmesine basar.'],
  ['onay', 'Onaydan sonra otomatik (önerilen)', 'Kasiyer siparişi onaylayınca kasa ve mutfak fişi kendiliğinden çıkar.'],
  ['gelir', 'Sipariş gelir gelmez otomatik', 'Yeni sipariş düşer düşmez fiş çıkar. Önce iki yazıcının da test baskısı başarılı olmalı.'],
];
const ST = { bekliyor: 'Sırada', basiliyor: 'Basılıyor', gonderildi: 'Yazıcıya gönderildi', hata: 'BASILAMADI', 'suresi-doldu': 'Süresi doldu' };
const KIND = { fis: 'Fiş', tekrar: 'Tekrar baskı', iptal: 'İptal fişi', odeme: 'Ödeme fişi', tasi: 'Masa değişti', test: 'Test' };

// Yönetici: yazıcı ayarları, durum ve son baskılar.
export default function PrinterSettings({ staff }) {
  const saved = useDocRT(() => doc(db, 'settings', 'printing'), []);
  const status = useDocRT(() => doc(db, 'settings', 'printerStatus'), []);
  const jobs = useCol(() => query(collection(db, 'printJobs'), orderBy('createdAt', 'desc'), limit(15)), []);
  const [f, setF] = useState(null);
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState('');
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 20000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (saved === undefined) return;
    const p = saved?.printers || {};
    const one = (k) => ({ enabled: p[k]?.enabled !== false, host: p[k]?.host || '', port: String(p[k]?.port || 9100), cols: String(p[k]?.cols || 42) });
    setF({ mode: saved?.mode || 'onay', stationId: saved?.stationId || 'kasa-pc', kasa: one('kasa'), mutfak: one('mutfak') });
  }, [saved]);
  if (!f || status === undefined || jobs === null) return <Spinner />;

  const alive = status && status.lastSeen && Date.now() - ms(status.lastSeen) < 3 * 60000;
  const tested = (k) => !!status?.printers?.[k]?.testOkAt;
  const verified = tested('kasa') && tested('mutfak');
  const setP = (k, patch) => setF({ ...f, [k]: { ...f[k], ...patch } });

  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const ip = /^(\d{1,3}\.){3}\d{1,3}$/;
    for (const [k, name] of [['kasa', 'Kasa'], ['mutfak', 'Mutfak']]) {
      const x = f[k];
      if (x.enabled && !ip.test(x.host.trim())) return setMsg(`${name} yazıcısının IP adresi 192.168.1.50 gibi olmalı.`);
      const pt = Number(x.port); if (!(pt >= 1 && pt <= 65535)) return setMsg(`${name} yazıcısının portu geçersiz.`);
      const c = Number(x.cols); if (![32, 42, 48].includes(c)) return setMsg(`${name} yazıcısı için karakter genişliği 32, 42 veya 48 olmalı.`);
    }
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(f.stationId.trim())) return setMsg('İstasyon adı harf, rakam, - veya _ içermeli (örn. kasa-pc).');
    if (f.mode === 'gelir' && !verified) return setMsg('"Sipariş gelir gelmez" modu için önce iki yazıcının da test baskısı başarılı olmalı.');
    try {
      const b = writeBatch(db);
      const out = (k) => ({ enabled: f[k].enabled, host: f[k].host.trim(), port: Number(f[k].port), cols: Number(f[k].cols) });
      b.set(doc(db, 'settings', 'printing'), { mode: f.mode, stationId: f.stationId.trim(), printers: { kasa: out('kasa'), mutfak: out('mutfak') } });
      audit(b, staff, 'ayar', `Yazıcı ayarları: mod ${f.mode}, kasa ${f.kasa.host}, mutfak ${f.mutfak.host}`);
      await b.commit(); setOk('Yazıcı ayarları kaydedildi.');
    } catch (err) { setMsg(errText(err)); }
  };
  const call = async (name, data, done, id) => {
    setMsg(''); setOk(''); setBusy(id);
    try { await httpsCallable(functions, name)(data); setOk(done); } catch (e) { setMsg(e?.message || 'İşlem başarısız.'); }
    setBusy('');
  };

  return (
    <form className="panel" onSubmit={save}>
      <h2>Yazıcı ayarları</h2>
      <div className="row"><b>Yazıcı köprüsü: <span className={alive ? 'chip-open' : 'chip-closed'}>{alive ? 'Bağlı' : 'Bağlı değil'}</span></b>
        <small>{status?.lastSeen ? `Son haber: ${trDate(status.lastSeen, { hour: '2-digit', minute: '2-digit' })}` : 'Henüz hiç bağlanmadı'}</small></div>
      {!alive && <small>Kasa bilgisayarında "BASLAT.bat" çalışıyor olmalı (kurulum için docs/YAZICI-KURULUM.md).</small>}
      {alive && status?.authorized === false && <p className="note note-err">Köprü bağlı ama bu bilgisayarın adı aşağıdaki "Yetkili istasyon" ile aynı değil; baskı yapılmaz.</p>}

      <h3>Yazdırma modu</h3>
      {MODES.map(([v, t, d]) => (
        <label className="check" key={v}><input type="radio" name="pmode" checked={f.mode === v} disabled={v === 'gelir' && !verified} onChange={() => setF({ ...f, mode: v })} />
          <span><b>{t}</b><br /><small>{d}</small></span></label>
      ))}
      {!verified && <small>"Sipariş gelir gelmez" modu, iki yazıcının da test baskısı başarılı olunca açılır.</small>}

      <label className="field">Yetkili istasyon (baskıyı yalnızca bu adlı bilgisayar yapar)<input value={f.stationId} onChange={(e) => setF({ ...f, stationId: e.target.value })} /></label>

      {[['kasa', 'Kasa yazıcısı'], ['mutfak', 'Mutfak yazıcısı']].map(([k, name]) => (
        <fieldset className="panel" key={k}><legend>{name}</legend>
          <label className="check"><input type="checkbox" checked={f[k].enabled} onChange={(e) => setP(k, { enabled: e.target.checked })} /><span>Bu yazıcı kullanılsın</span></label>
          <label className="field">IP adresi<input inputMode="decimal" placeholder="192.168.1.50" value={f[k].host} onChange={(e) => setP(k, { host: e.target.value })} /></label>
          <label className="field">Port (çoğunlukla 9100)<input inputMode="numeric" value={f[k].port} onChange={(e) => setP(k, { port: e.target.value })} /></label>
          <label className="field">Karakter genişliği (80 mm kâğıt: 42 veya 48, 58 mm: 32)<input inputMode="numeric" value={f[k].cols} onChange={(e) => setP(k, { cols: e.target.value })} /></label>
          <div className="row"><small>Durum: {status?.printers?.[k]?.online ? 'ağda görünüyor' : 'ulaşılamıyor / bilinmiyor'} · Test: {tested(k) ? 'başarılı' : 'yapılmadı'}</small>
            <button type="button" className="btn btn-sm btn-ghost" disabled={busy === 't' + k || !alive} onClick={() => call('yaziciTest', { printer: k }, `${name} için test fişi sıraya alındı. Birkaç saniyede çıkmalı.`, 't' + k)}>Test fişi bas</button></div>
        </fieldset>
      ))}
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn">Yazıcı ayarlarını kaydet</button>
      <small>Önce ayarları kaydedin, sonra test fişi basın. Köprü ayarları kaydedilince birkaç saniye içinde alır.</small>

      <h3>Son baskılar</h3>
      {jobs.length === 0 && <small>Henüz baskı yok.</small>}
      {jobs.map((j) => (
        <div className="row" key={j.id}>
          <div><b>{j.printer === 'kasa' ? 'Kasa' : 'Mutfak'} · {KIND[j.kind] || j.kind}{j.orderNo ? ` #${j.orderNo}` : ''}</b>
            <small>{ST[j.status] || j.status}{j.lastError ? ` — ${j.lastError}` : ''}{j.status === 'gonderildi' ? ' (fiziksel çıktı yazıcıdan teyit edilemez; kâğıt/bağlantı sorunu varsa çıkmamış olabilir)' : ''}</small></div>
          {['hata', 'suresi-doldu'].includes(j.status) && <button type="button" className="btn btn-sm" disabled={busy === j.id} onClick={() => call('yaziciIsTekrar', { jobId: j.id }, 'İş yeniden sıraya alındı.', j.id)}>Yeniden dene</button>}
        </div>
      ))}
    </form>
  );
}
