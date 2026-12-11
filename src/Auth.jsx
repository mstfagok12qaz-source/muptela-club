import { useEffect, useState } from 'react';
import {
  createUserWithEmailAndPassword, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut,
} from 'firebase/auth';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { auth, db, functions } from './firebase.js';
import { KVKK_VERSION, errText, makeMemberNo, normPhone, validPhone } from './lib.js';
import { Logo, Modal, Notice, Sprig, useSettings } from './ui.jsx';
import { claimNotifBonus, getPushToken, pushStatus, requestPush, saveDevice } from './push.js';

// NOT: Aşağıdaki metin bir ŞABLONDUR. Yayına almadan önce bir avukat / KVKK danışmanı kontrol etmelidir.
export function KvkkText() {
  return (
    <div className="legal">
      <h3>Kişisel Verilerin Korunması Aydınlatma Metni</h3>
      <p><b>Veri sorumlusu:</b> Müptela Consept Cafe — Reyhanlı / Hatay · fzt.mustafagok@hotmail.com</p>
      <p><b>İşlenen veriler:</b> ad soyad, telefon, e-posta, doğum tarihi, üyelik numarası, alışveriş tutarı ve tarihi, puan ve ödül hareketleri.</p>
      <p><b>Amaçlar:</b> üyeliğinizi oluşturmak ve yönetmek, puan ve ödül sistemini işletmek, doğum günü hediyesi sunmak, işlem güvenliğini ve çift puan verilmesinin önlenmesini sağlamak. Ticari elektronik ileti ve kişiye özel kampanya bildirimleri yalnızca ayrıca verdiğiniz izinle yapılır.</p>
      <p><b>Hukuki sebep:</b> sözleşmenin kurulması ve ifası, hukuki yükümlülük, meşru menfaat ve açık rızanız.</p>
      <p><b>Aktarım:</b> Verileriniz, uygulamanın altyapı sağlayıcısı Google Firebase sunucularında (yurt dışı dahil olabilir) saklanır. Üçüncü kişilere satılmaz veya pazarlama amacıyla paylaşılmaz.</p>
      <p><b>Saklama:</b> Üyeliğiniz sürdüğü sürece; hesabınızı sildiğinizde kişisel verileriniz silinir. Yasal saklama yükümlülüğü bulunan mali kayıtlar (işlem ve sipariş kayıtları) süresi boyunca saklanabilir. Bildirim bonusunun tekrar kötüye kullanılmasını önlemek için e-posta, telefon ve cihaz bilgisinin geri döndürülemez özeti (hash) tutulabilir; bu özetlerden kimliğiniz çıkarılamaz.</p>
      <p><b>Haklarınız (KVKK m.11):</b> verilerinizin işlenip işlenmediğini öğrenme, bilgi talep etme, düzeltme, silme, itiraz etme ve zararın giderilmesini isteme. Uygulamadaki Profil bölümünden verilerinizi indirebilir ve hesabınızı silebilirsiniz. Diğer başvurular için: fzt.mustafagok@hotmail.com</p>
    </div>
  );
}

const Brand = () => (
  <div className="auth-brand">
    <Sprig className="auth-sprig" />
    <Logo />
    <p className="auth-tag">Her fincanda biraz daha kazanın.</p>
  </div>
);

export function Auth() {
  const [mode, setMode] = useState('giris');
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault(); setMsg(''); setOk(''); setBusy(true);
    try {
      if (mode === 'giris') {
        const id = email.trim(); // personel kullanıcı adıyla da girer (POS'tan eklenen hesaplar)
        let loginEmail = id;
        if (!id.includes('@')) { // kullanıcı adı: sunucu doğrular ve bu kişinin giriş e-postasını verir (kullanıcı adı gerçek e-postaya bağlı olabilir)
          try { const r = await httpsCallable(functions, 'kullaniciGiris')({ username: id.toLowerCase(), password: pass, apiKey: auth.app.options.apiKey }); loginEmail = (r.data && r.data.email) || `${id.toLowerCase()}@personel.muptela.local`; }
          catch (fe) {
            const c = String((fe && fe.code) || '');
            if (c.includes('resource-exhausted')) { setMsg('Çok fazla hatalı deneme. 15 dakika sonra tekrar deneyin.'); setBusy(false); return; }
            if (c.includes('permission-denied') || c.includes('invalid-argument')) throw { code: 'auth/invalid-credential' }; // kullanıcı adı / şifre hatalı
            setMsg(`Giriş servisine ulaşılamadı (${c || 'bilinmiyor'}). Sunucu fonksiyonları güncel olmayabilir: npm run test-yayinla.`); setBusy(false); return;
          }
        }
        await signInWithEmailAndPassword(auth, loginEmail, pass);
      } else if (mode === 'uye') {
        if (pass.length < 8) throw { code: 'auth/weak-password' };
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), pass);
        sendEmailVerification(cred.user).catch(() => {});
      } else {
        await sendPasswordResetEmail(auth, email.trim());
        setOk('Şifre yenileme bağlantısı e-posta adresinize gönderildi (gelen kutusu ve istenmeyen klasörünü kontrol edin).');
      }
    } catch (err) { setMsg(errText(err)); }
    setBusy(false);
  };

  return (
    <div className="auth">
      <Brand />
      <form className="panel auth-form" onSubmit={submit}>
        {mode !== 'sifre' && (
          <div className="seg">
            <button type="button" className={mode === 'giris' ? 'on' : ''} onClick={() => setMode('giris')}>Giriş yap</button>
            <button type="button" className={mode === 'uye' ? 'on' : ''} onClick={() => setMode('uye')}>Üye ol</button>
          </div>
        )}
        {mode === 'sifre' && <h2>Şifreni yenile</h2>}
        <label className="field">{mode === 'giris' ? 'E-posta veya kullanıcı adı' : 'E-posta'}
          <input type={mode === 'giris' ? 'text' : 'email'} autoCapitalize="none" autoComplete={mode === 'giris' ? 'username' : 'email'} required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'sifre' && (
          <label className="field">Şifre
            <span className="pw-wrap">
              <input type={showPass ? 'text' : 'password'} autoComplete={mode === 'uye' ? 'new-password' : 'current-password'} required minLength={mode === 'uye' ? 8 : undefined}
                value={pass} onChange={(e) => setPass(e.target.value)} />
              <button type="button" className="pw-eye" onClick={() => setShowPass((v) => !v)} aria-label={showPass ? 'Şifreyi gizle' : 'Şifreyi göster'} aria-pressed={showPass}>
                {showPass ? (
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.9 10.9 0 0 1 12 20C5 20 1 12 1 12a18.5 18.5 0 0 1 5.06-5.94M9.9 4.24A10.9 10.9 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19M14.12 14.12a3 3 0 1 1-4.24-4.24"/><path d="M1 1l22 22"/></svg>
                ) : (
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>
                )}
              </button>
            </span>
            {mode === 'uye' && <small>En az 8 karakter.</small>}
          </label>
        )}
        <Notice kind="err">{msg}</Notice>
        <Notice kind="ok">{ok}</Notice>
        <button className="btn" disabled={busy}>
          {mode === 'giris' ? 'Giriş yap' : mode === 'uye' ? 'Üyeliği başlat' : 'Bağlantı gönder'}
        </button>
        {mode === 'giris' && <button type="button" className="link" onClick={() => setMode('sifre')}>Şifremi unuttum</button>}
        {mode === 'sifre' && <button type="button" className="link" onClick={() => setMode('giris')}>Girişe dön</button>}
      </form>
    </div>
  );
}

// Hesap açıldıktan sonra profil + KVKK onayı. Müşteri kaydı burada oluşur.
export function ProfileSetup({ user }) {
  const [f, setF] = useState({ name: '', phone: '', birth: '' });
  const [kvkk, setKvkk] = useState(false);
  const [mkt, setMkt] = useState(false);
  const [show, setShow] = useState(false);
  const settings = useSettings();
  const [pstat, setPstat] = useState(null);
  const [token, setToken] = useState(null);
  const [pmsg, setPmsg] = useState('');
  const need = pstat !== 'unconfigured'; // bildirim bölümü gösterilir ama üyelik için ZORUNLU DEĞİLDİR
  useEffect(() => {
    pushStatus().then(async (st) => {
      setPstat(st);
      if (st === 'granted') { try { setToken(await getPushToken()); } catch { /* düğme gösterilir */ } }
    });
  }, []);
  const enable = async () => {
    setPmsg('');
    try {
      const r = await requestPush();
      if (r.ok) { setToken(r.token); setPstat('granted'); } else setPstat(r.perm || 'denied');
    } catch { setPmsg('Bildirimler açılamadı. Sayfayı yenileyip tekrar deneyin.'); }
  };
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setMsg('');
    const name = f.name.trim().replace(/\s+/g, ' ');
    if (name.length < 2) return setMsg('Lütfen adınızı ve soyadınızı yazın.');
    if (!validPhone(f.phone)) return setMsg('Telefon numarasını 05XX XXX XX XX biçiminde yazın.');
    const b = new Date(f.birth);
    if (!f.birth || Number.isNaN(b.getTime())) return setMsg('Doğum tarihinizi seçin.');
    const age = (Date.now() - b.getTime()) / (365.25 * 24 * 3600 * 1000);
    if (age < 18) return setMsg('Üyelik için 18 yaşını doldurmuş olmanız gerekir.');
    if (!kvkk) return setMsg('Devam etmek için aydınlatma metnini onaylamanız gerekir.');
    // Bildirim izni üyelik şartı değildir; isteyen üyelik sırasında ya da sonra açabilir.
    setBusy(true);
    try {
      await setDoc(doc(db, 'customers', user.uid), {
        name, phone: normPhone(f.phone), email: user.email, birthDate: f.birth,
        birthMonth: Number(f.birth.slice(5, 7)), memberNo: makeMemberNo(),
        points: 0, totalSpentKurus: 0, marketingConsent: mkt,
        kvkkVersion: KVKK_VERSION, kvkkAcceptedAt: serverTimestamp(), createdAt: serverTimestamp(),
      });
      if (token) saveDevice(user.uid, token).then(() => claimNotifBonus()).catch(() => {});
    } catch (err) { setMsg(errText(err)); setBusy(false); }
  };

  return (
    <div className="auth">
      <Brand />
      <form className="panel auth-form" onSubmit={submit}>
        <h2>Üyeliğini tamamla</h2>
        <label className="field">Ad soyad
          <input autoComplete="name" required value={f.name} onChange={set('name')} />
        </label>
        <label className="field">Telefon
          <input type="tel" inputMode="tel" autoComplete="tel" placeholder="05XX XXX XX XX" required value={f.phone} onChange={set('phone')} />
        </label>
        <label className="field">Doğum tarihi
          <input type="date" required value={f.birth} onChange={set('birth')} max={new Date().toISOString().slice(0, 10)} />
          <small>Doğum günü hediyeniz için gerekir. Sonradan değiştirilemez.</small>
        </label>
        {need && pstat !== null && (
          <div className="push-box">
            <h3>{pstat === 'ios-install' ? 'Bildirim izni' : 'Bildirim izni (isteğe bağlı)'}</h3>
            <p>Puanınız eklendiğinde, ödülünüz onaylandığında ve size özel kampanyalarda haberdar olmanız için bildirimleri açabilirsiniz.{(settings.notifBonusPoints ?? 100) > 0 ? <> <b>Bildirimleri açana {settings.notifBonusPoints ?? 100} puan hediye!</b> (Bir kereye mahsus.)</> : null} İsterseniz şimdi atlayıp üyeliğinizi tamamlayabilirsiniz.</p>
            {token ? <Notice kind="ok">Bildirimler açık.</Notice>
              : pstat === 'ios-install' ? (
                <div className="hint-steps"><b>iPhone'da Safari bildirim izni veremez. Üyeliğinizi şimdi tamamlayabilirsiniz; sonra bildirimler için uygulamayı Ana Ekrana ekleyin:</b>
                  <ol>
                    <li>Safari'de Paylaş simgesine dokunun, "Ana Ekrana Ekle"yi seçin.</li>
                    <li>Ana ekrandaki Müptela simgesinden uygulamayı açın.</li>
                    <li>Aynı e-posta ve şifrenizle giriş yapın; kaldığınız yerden devam edersiniz.</li>
                  </ol></div>)
              : pstat === 'unsupported' ? <Notice kind="err">Bu tarayıcı bildirimleri desteklemiyor. Android'de Chrome, iPhone'da Safari (Ana Ekrana ekleyerek) kullanın.</Notice>
              : pstat === 'denied' ? <Notice kind="err">Bildirim izni engellenmiş. Telefon veya tarayıcı ayarlarından bu uygulamanın bildirim iznini açıp sayfayı yenileyin.</Notice>
              : <button type="button" className="btn btn-ghost" onClick={enable}>Bildirimleri aç</button>}
            <Notice kind="err">{pmsg}</Notice>
          </div>
        )}
        <label className="check">
          <input type="checkbox" checked={kvkk} onChange={(e) => setKvkk(e.target.checked)} />
          <span><button type="button" className="link inline" onClick={() => setShow(true)}>Aydınlatma metnini</button> okudum; verilerimin belirtilen amaçlarla ve yurt dışındaki sunucularda işlenmesine onay veriyorum.</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={mkt} onChange={(e) => setMkt(e.target.checked)} />
          <span>Bana özel kampanya ve duyuruların gönderilmesine izin veriyorum. (İsteğe bağlı)</span>
        </label>
        <Notice kind="err">{msg}</Notice>
        <button className="btn" disabled={busy}>Kulübe katıl</button>
        <button type="button" className="link" onClick={() => signOut(auth)}>Vazgeç ve çıkış yap</button>
      </form>
      {show && <Modal title="Aydınlatma metni" onClose={() => setShow(false)}><KvkkText /></Modal>}
    </div>
  );
}
