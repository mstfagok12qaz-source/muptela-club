import { useEffect, useState } from 'react';

// Sürüm bekçisi.
// • Web / ana ekrana eklenmiş uygulama: yeni sürüm yayınlanınca sayfa kendiliğinden sert yenilenir (önbellek temizlenir).
// • App Store uygulaması: sunucudaki "minNative" sürümünden eskiyse uygulama kilitlenir, güncelleme zorunlu olur.
// Ağ yoksa ya da dosya okunamazsa hiçbir şey yapmaz (uygulama kullanılmaya devam eder).
const native = () => !!(typeof window !== 'undefined' && window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const cmp = (a, b) => { const x = String(a).split('.').map(Number); const y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d; } return 0; };
// Pakete gömülü (iOS: capacitor://localhost) ile canlı siteyi yükleyen kabuk (Android: server.url) farklıdır:
// gömülü olan kilitlenir, canlıyı yükleyen web gibi kendini yeniler.
const bundled = () => native() && /^(localhost|127\.0\.0\.1)$/.test(window.location.hostname);
const origin = () => (bundled() ? `https://${import.meta.env.VITE_FIREBASE_PROJECT_ID || 'muptela-clup'}.web.app` : '');

async function hardReload() {
  try { const k = await caches.keys(); await Promise.all(k.map((x) => caches.delete(x))); } catch { /* yok say */ }
  try { const r = await navigator.serviceWorker.getRegistrations(); await Promise.all(r.map((x) => x.update().catch(() => {}))); } catch { /* yok say */ }
  window.location.reload();
}

export default function UpdateGate() {
  const [block, setBlock] = useState(null); const [note, setNote] = useState(false);
  useEffect(() => {
    let stop = false;
    const check = async () => {
      try {
        const r = await fetch(`${origin()}/version.json?t=${Date.now()}`, { cache: 'no-store' }); if (!r.ok) return;
        const v = await r.json(); if (stop) return;
        if (bundled()) { if (v.minNative && cmp(__APP_VER__, v.minNative) < 0) setBlock(v); else setBlock(null); return; }
        if (v.build && v.build !== __BUILD_ID__) {
          const n = Number(sessionStorage.getItem('mp_reload') || 0); const last = Number(sessionStorage.getItem('mp_reload_at') || 0);
          if (Date.now() - last < 60000 && n >= 2) return; // döngüye girmesin
          sessionStorage.setItem('mp_reload', String(Date.now() - last < 60000 ? n + 1 : 1)); sessionStorage.setItem('mp_reload_at', String(Date.now()));
          setNote(true); setTimeout(hardReload, 1500);
        }
      } catch { /* ağ yok: sessiz */ }
    };
    check();
    const t = setInterval(check, 5 * 60 * 1000);
    const vis = () => { if (document.visibilityState === 'visible') check(); };
    document.addEventListener('visibilitychange', vis); window.addEventListener('focus', check);
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', vis); window.removeEventListener('focus', check); };
  }, []);
  if (block) {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 2147483647, background: '#0d2a1f', color: '#fff', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 28, textAlign: 'center', gap: 14 }}>
        <div style={{ fontSize: 44 }}>⬆️</div>
        <h2 style={{ margin: 0 }}>Yeni sürüm mevcut</h2>
        <p style={{ maxWidth: 320, margin: 0, opacity: 0.9 }}>Uygulamayı kullanmaya devam etmek için lütfen güncelleyin.</p>
        <button className="btn" style={{ minWidth: 200 }} onClick={() => { window.location.href = block.iosUrl || 'itms-apps://apps.apple.com/app/id6842692248'; }}>Güncelle</button>
      </div>
    );
  }
  if (note) return <div style={{ position: 'fixed', left: '50%', top: 14, transform: 'translateX(-50%)', zIndex: 2147483647, background: '#0d2a1f', color: '#fff', padding: '12px 20px', borderRadius: 12, fontWeight: 700 }}>Yeni sürüm yükleniyor…</div>;
  return null;
}
