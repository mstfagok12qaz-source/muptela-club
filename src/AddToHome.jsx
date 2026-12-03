import { useEffect, useState } from 'react';
import { Logo, Modal, Sprig } from './ui.jsx';

// Tarayıcının "yükle" olayı sayfa açılırken bir kez gelir; kaçırmamak için burada (modül düzeyinde) yakalanır.
let deferred = null;
const subs = new Set();
if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; subs.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; subs.forEach((f) => f()); });
}
function useInstallEvt() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); subs.add(f); return () => subs.delete(f); }, []);
  const install = async () => { if (!deferred) return; const e = deferred; deferred = null; e.prompt(); try { await e.userChoice; } catch { /* yok say */ } subs.forEach((f) => f()); };
  return [deferred, install];
}

const ua = () => navigator.userAgent || '';
const isIOS = () => /iphone|ipad|ipod/i.test(ua()) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;
// Instagram, Facebook, WhatsApp vb. uygulama içi tarayıcılar ve iPhone'da Safari dışı tarayıcılar Ana Ekrana ekleyemez.
const inApp = () => /FBAN|FBAV|Instagram|Line\/|WhatsApp|Twitter|Snapchat/i.test(ua());
const iosNotSafari = () => isIOS() && /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua());

// Herkese açık sayfa (/ekle): giriş gerektirmez. Kasadaki QR kod bu sayfayı açar.
function Steps({ evt, install }) {
  const ios = isIOS();
  return (
    <>
      {inApp() && <p className="note note-err">Bu sayfa bir uygulamanın içinde açılmış. Sağ üstteki menüden <b>"Tarayıcıda aç"</b> (iPhone'da Safari, Android'de Chrome) seçip aynı adresi orada açın.</p>}
      {ios ? (
        <>
          {iosNotSafari() && <p className="note note-err">iPhone'da yalnızca <b>Safari</b> ile eklenebilir. Bu adresi Safari'de açın.</p>}
          <ol className="steps">
            <li>Ekranın altındaki <b>Paylaş</b> simgesine dokunun (kareden yukarı çıkan ok).</li>
            <li>Aşağı kaydırıp <b>"Ana Ekrana Ekle"</b>yi seçin.</li>
            <li>Sağ üstte <b>"Ekle"</b>ye dokunun.</li>
            <li>Ana ekranınızdaki <b>Müptela</b> simgesinden açıp giriş yapın. Bildirimler yalnızca bu şekilde çalışır.</li>
          </ol>
        </>
      ) : (
        <>
          {evt && <button type="button" className="btn" onClick={install}>Telefonuma ekle</button>}
          <ol className="steps">
            {!evt && <li>Chrome'da sağ üstteki <b>⋮ menüye</b> dokunun.</li>}
            {!evt && <li><b>"Uygulamayı yükle"</b> veya <b>"Ana ekrana ekle"</b>yi seçin.</li>}
            {!evt && <li><b>"Yükle"</b>ye dokunun.</li>}
            <li>Ana ekranınızdaki <b>Müptela</b> simgesinden açıp giriş yapın.</li>
          </ol>
        </>
      )}
    </>
  );
}

// Düğme: Android'de doğrudan yükleme penceresini açar; iPhone'da (kısayol eklemek programla yapılamaz) adımları gösterir.
export function InstallButton({ className = 'btn btn-ghost', label = 'Ana Ekrana Ekle' }) {
  const [evt, install] = useInstallEvt();
  const [open, setOpen] = useState(false);
  if (isStandalone()) return null;
  const click = () => { if (evt && !isIOS()) install(); else setOpen(true); };
  return (
    <>
      <button type="button" className={className} onClick={click}>{label}</button>
      {open && <Modal title="Ana Ekrana ekleyin" onClose={() => setOpen(false)}><Steps evt={evt} install={async () => { await install(); setOpen(false); }} /></Modal>}
    </>
  );
}

// Herkese açık sayfa (/ekle): giriş gerektirmez. Kasadaki QR kod bu sayfayı açar.
export default function AddToHome() {
  const [evt, install] = useInstallEvt();
  // iPhone, Ana Ekrana ekleme sırasında o an açık olan adresi (/ekle) kaydedebilir; simgeden açılınca doğrudan uygulamaya geç.
  useEffect(() => { if (isStandalone()) window.location.replace('/'); }, []);
  return (
    <div className="auth">
      <div className="auth-brand"><Sprig className="auth-sprig" /><Logo /><p className="auth-tag">Telefonunuza ekleyin, kartınız her zaman yanınızda olsun.</p></div>
      <div className="panel auth-form">
        <h2>Ana Ekrana ekleyin</h2>
        <Steps evt={evt} install={install} />
        <a className="btn btn-ghost" href="/">Şimdilik tarayıcıda devam et</a>
      </div>
    </div>
  );
}
