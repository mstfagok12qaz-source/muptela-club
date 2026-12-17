import { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, configured } from './firebase.js';
import { Auth, ProfileSetup } from './Auth.jsx';
import Customer from './Customer.jsx';
import Staff from './Staff.jsx';
import StaffPush from './StaffPush.jsx';
import AddToHome from './AddToHome.jsx';
import { Logo, Spinner, useDocRT, useSettings } from './ui.jsx';

function SetupNeeded() {
  return (
    <div className="auth">
      <Logo />
      <div className="panel">
        <h2>Kurulum tamamlanmadı</h2>
        <p>Firebase ayarları bulunamadı. Proje klasöründeki <b>.env</b> dosyasına Firebase bilgilerinizi yazın (KURULUM.md, 3. adım) ve uygulamayı yeniden başlatın.</p>
      </div>
    </div>
  );
}

export default function App() {
  if (window.location.pathname.replace(/\/+$/, '') === '/ekle') return <AddToHome />;
  if (!configured) return <SetupNeeded />;
  return <Main />;
}

function Main() {
  const [user, setUser] = useState(undefined);
  const [staff, setStaff] = useState(null);
  const [panel, setPanel] = useState(false);
  const [staffDone, setStaffDone] = useState(false);
  const embed = new URLSearchParams(window.location.search).get('embed'); // POS içinde gömülü yönetim ekranı
  const settings = useSettings();

  useEffect(() => onAuthStateChanged(auth, setUser), []);

  const customer = useDocRT(() => (user ? doc(db, 'customers', user.uid) : null), [user?.uid]);

  useEffect(() => {
    setStaff(null); setPanel(false); setStaffDone(false);
    if (!user) return;
    getDoc(doc(db, 'staff', user.uid))
      .then((s) => { if (s.exists() && s.data().active === true) setStaff({ uid: user.uid, ...s.data() }); })
      .catch(() => {}).finally(() => setStaffDone(true));
  }, [user?.uid]);

  if (user === undefined || (user && customer === undefined)) return <Spinner />;
  if (!user) return <Auth />;
  if (embed) { if (!staffDone) return <Spinner />; if (staff) return <Staff user={user} staff={staff} settings={settings} exit={() => signOut(auth)} embed={embed} />; }
  // POS'tan eklenen personelin üye kaydı olmaz: üyelik formu açmadan doğrudan çalıştığı ekrana gider.
  if (!staffDone) return <Spinner />;
  const PANEL = ['admin', 'manager', 'cashier', 'owner'];
  // Garson/mutfak/barista/aşçı POS'ta çalışır; yalnızca telefonlarına bildirim kaydı için bu sayfaya "?bildirim" ile gelirler.
  if (staff && staff.role !== 'courier' && !PANEL.includes(staff.role) && /[?&]bildirim/.test(window.location.search)) {
    return <div className="app"><main className="content"><Logo small /><StaffPush uid={user.uid} /><button className="btn" onClick={() => { window.location.href = '/pos/index.html'; }}>POS'a dön</button></main></div>;
  }
  if (staff && staff.role !== 'courier' && !PANEL.includes(staff.role)) { window.location.replace('/pos/index.html'); return <Spinner />; }
  if (customer === null) {
    if (staff && (PANEL.includes(staff.role) || staff.role === 'courier')) return <Staff user={user} staff={staff} settings={settings} exit={() => signOut(auth)} />;
    return <ProfileSetup user={user} />;
  }

  const me = { ...customer, id: user.uid };
  if (panel && staff) return <Staff user={user} staff={staff} settings={settings} exit={() => setPanel(false)} />;
  return (
    <Customer user={user} customer={me} staff={staff} settings={settings} openPanel={() => { if (staff && !['admin', 'manager', 'cashier', 'owner', 'courier'].includes(staff.role)) window.location.href = '/pos/index.html'; else setPanel(true); }} />
  );
}
