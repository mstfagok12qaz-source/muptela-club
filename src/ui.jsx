import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, onSnapshot } from 'firebase/firestore';
import { db } from './firebase.js';
import { DEFAULT_SETTINGS } from './lib.js';

// ---- Canlı veri yardımcıları ----
export function useCol(makeQuery, deps) {
  const [rows, setRows] = useState(null);
  useEffect(() => {
    const q = makeQuery();
    if (!q) { setRows([]); return undefined; }
    return onSnapshot(q, (s) => setRows(s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      (e) => { console.error(e); setRows([]); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return rows;
}

export function useDocRT(makeRef, deps) {
  const [data, setData] = useState(undefined);
  useEffect(() => {
    const r = makeRef();
    if (!r) { setData(null); return undefined; }
    return onSnapshot(r, (s) => setData(s.exists() ? { id: s.id, ...s.data() } : null),
      (e) => { console.error(e); setData(null); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return data;
}

export function useSettings() {
  const s = useDocRT(() => doc(db, 'settings', 'main'), []);
  return { ...DEFAULT_SETTINGS, ...(s || {}) };
}

// ---- Görsel parçalar ----
export function Sprig({ className }) {
  const ys = [190, 158, 126, 94, 62, 30];
  return (
    <svg className={className} viewBox="0 0 120 220" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" aria-hidden="true">
      <path d="M60 218 C57 150 63 90 60 8" />
      {ys.map((y) => (
        <g key={y}>
          <path d={`M60 ${y} C44 ${y - 4} 32 ${y - 16} 28 ${y - 30} C46 ${y - 28} 58 ${y - 14} 60 ${y}`} />
          <path d={`M60 ${y - 14} C76 ${y - 18} 88 ${y - 30} 92 ${y - 44} C74 ${y - 42} 62 ${y - 28} 60 ${y - 14}`} />
        </g>
      ))}
    </svg>
  );
}

export function Logo({ small }) {
  return (
    <div className={'logo' + (small ? ' logo-sm' : '')}>
      <img className="logo-img" src="/logo-muptela.png" alt="Müptela Concept Cafe" />
      <span className="logo-club">CLUB</span>
    </div>
  );
}

export const Spinner = ({ text = 'Yükleniyor…' }) => <div className="center-msg"><div className="spin" /><p>{text}</p></div>;
export const Notice = ({ kind = 'err', children }) => (children ? <p className={'note note-' + kind} role="status">{children}</p> : null);

export function Modal({ title, onClose, children }) {
  // Pencere doğrudan <body> altında çizilir: iOS'ta kaydırılan alanın içinde 'fixed' öğe kırpılıp alt menünün arkasında kalıyordu.
  const node = (
    <div className="modal-bg" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head"><h2>{title}</h2><button className="btn-x" onClick={onClose} aria-label="Kapat">×</button></div>
        <div className="modal-body">{children}</div>
      </div>
    </div>
  );
  return typeof document !== 'undefined' && document.body ? createPortal(node, document.body) : node;
}

const ICONS = {
  kart: <><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3 10h18" /></>,
  odul: <><path d="M4 11h16v9H4z" /><path d="M3 7.5h18V11H3z" /><path d="M12 7.5V20" /><path d="M12 7.5C9 7.5 8 3.5 10.5 3.5S12 7.5 12 7.5zm0 0c3 0 4-4 1.5-4S12 7.5 12 7.5z" /></>,
  uyelik: <><path d="M3 8l4.5 4L12 5l4.5 7L21 8v11H3z" /></>,
  gecmis: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
  profil: <><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.5 3.6-7 8-7s8 2.5 8 7" /></>,
  tara: <><path d="M4 8V5a1 1 0 011-1h3M16 4h3a1 1 0 011 1v3M20 16v3a1 1 0 01-1 1h-3M8 20H5a1 1 0 01-1-1v-3" /><path d="M4 12h16" /></>,
  musteri: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6" /><path d="M16 5a3.5 3.5 0 010 6.5M18 14.5c2 .7 3.5 2.4 3.5 5.5" /></>,
  rapor: <><path d="M4 20V10M10 20V4M16 20v-7M22 20H2" /></>,
  muhasebe: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 7h8M8 12h2M12 12h2M16 12h0M8 16h2M12 16h2M16 16h0" /></>,
  kayit: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 12h7M9 16h7M9 8h3" /></>,
  bildirim: <><path d="M6 16v-5a6 6 0 0112 0v5l2 2H4z" /><path d="M10 21h4" /></>,
  siparis: <><path d="M5 8h14l-1.2 11H6.2z" /><path d="M9 8V6.5a3 3 0 016 0V8" /></>,
  menu: <><path d="M6 3v8a3 3 0 003 3v7M12 3v6M9 3v6M18 3c-2 1.5-3 4-3 7h3v11" /></>,
  qr: <><rect x="4" y="4" width="6" height="6" /><rect x="14" y="4" width="6" height="6" /><rect x="4" y="14" width="6" height="6" /><path d="M14 14h3v3h-3zM20 14v6M14 20h3" /></>,
  ayar: <><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2" /></>,
};
export const Icon = ({ name }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{ICONS[name]}</svg>
);

export function TabBar({ tabs, tab, setTab }) {
  return (
    <nav className="tabbar" aria-label="Ana menü">
      {tabs.map(([id, label, icon]) => (
        <button key={id} className={tab === id ? 'on' : ''} onClick={() => setTab(id)} aria-current={tab === id ? 'page' : undefined}>
          <Icon name={icon} /><span>{label}</span>
        </button>
      ))}
    </nav>
  );
}

export function InstallBanner() {
  const [evt, setEvt] = useState(null);
  const [hide, setHide] = useState(() => { try { return localStorage.getItem('mc_hide_install') === '1'; } catch { return false; } });
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone;
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  useEffect(() => {
    const h = (e) => { e.preventDefault(); setEvt(e); };
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  const close = () => { try { localStorage.setItem('mc_hide_install', '1'); } catch { /* yok say */ } setHide(true); };
  if (standalone || hide || (!evt && !ios)) return null;
  return (
    <div className="install">
      <div>
        <strong>Müptela Club'ı telefonunuza ekleyin</strong>
        <p>{evt ? 'Kartınıza tek dokunuşla ulaşın.' : 'Safari\'de alttaki Paylaş simgesine, sonra "Ana Ekrana Ekle"ye dokunun.'}</p>
      </div>
      {evt && <button className="btn btn-sm" onClick={() => evt.prompt()}>Ekle</button>}
      <button className="btn-x" onClick={close} aria-label="Kapat">×</button>
    </div>
  );
}
