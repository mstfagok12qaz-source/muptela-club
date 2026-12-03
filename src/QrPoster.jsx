import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Notice } from './ui.jsx';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Kasada okutulacak QR: müşteriyi "Ana Ekrana ekle" rehberine (/ekle) götürür.
export default function QrPoster({ settings }) {
  const [base, setBase] = useState(window.location.origin);
  const url = `${base.replace(/\/+$/, '')}/ekle`;
  const [png, setPng] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => {
    setErr('');
    QRCode.toDataURL(url, { width: 900, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#0E2B22', light: '#FFFFFF' } })
      .then(setPng).catch(() => setErr('QR kod oluşturulamadı. Adresi kontrol edin.'));
  }, [url]);

  const print = () => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
    document.body.appendChild(f);
    const d = f.contentWindow.document;
    d.open();
    d.write(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A5;margin:12mm}body{font-family:Georgia,serif;text-align:center;color:#0E2B22}h1{font-size:34px;margin:6px 0}h2{font-size:20px;font-weight:normal;margin:4px 0 14px}img{width:78%;max-width:340px}p{font-size:17px;margin:8px 0}.u{font:13px monospace;color:#555;margin-top:10px}</style></head><body><h1>${esc(settings.businessName)}</h1><h2>Müptela Club</h2><img src="${png}" /><p><b>QR'ı telefonunuzun kamerasıyla okutun</b></p><p>Uygulamayı Ana Ekranınıza ekleyin, puan kazanın, siparişinizi kolayca verin.</p><div class="u">${esc(url)}</div></body></html>`);
    d.close();
    setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 2000); }, 400);
  };

  return (
    <>
      <section className="panel">
        <h2>Müşteri QR kodu</h2>
        <small>Müşteri bu kodu telefonunun kamerasıyla okutur, "Ana Ekrana ekle" rehberi açılır. Kasaya veya masalara basıp koyabilirsiniz.</small>
        {png ? <img className="qr-big" src={png} alt={`${url} adresi için QR kod`} /> : <p className="empty">Hazırlanıyor…</p>}
        <Notice kind="err">{err}</Notice>
        <p className="muted">{url}</p>
        <div className="row-r2 left">
          <button className="btn btn-sm" onClick={print} disabled={!png}>Afişi yazdır</button>
          <a className="btn btn-sm btn-ghost" href={png} download="muptela-club-qr.png">PNG indir</a>
        </div>
      </section>
      <section className="panel">
        <h2>Adres</h2>
        <label className="field">Uygulamanın adresi<input value={base} onChange={(e) => setBase(e.target.value)} /></label>
        <small>İleride kendi alan adınızı bağlarsanız (ör. https://club.muptela.com) buraya yazın, QR kod güncellenir.</small>
      </section>
    </>
  );
}
