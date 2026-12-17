import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { EmailAuthProvider, deleteUser, reauthenticateWithCredential, signOut } from 'firebase/auth';
import {
  addDoc, collection, deleteDoc, doc, getDocs, query, serverTimestamp, setDoc, updateDoc, where,
} from 'firebase/firestore';
import { auth, db } from './firebase.js';
import { KvkkText } from './Auth.jsx';
import {
  QR_PREFIX, birthdayNow, errText, isVip, ms, normPhone, num, tl, trDate, trDay, validPhone, matchZone, isStoreApp,
} from './lib.js';
import { Logo, Modal, Notice, Sprig, TabBar, Spinner, useCol, useDocRT } from './ui.jsx';
import OrderTab from './Orders.jsx';
import { claimNotifBonus, getPushToken, pushStatus, requestPush, saveDevice } from './push.js';

const TABS = [
  ['kart', 'Kartım', 'kart'], ['siparis', 'Sipariş', 'siparis'], ['odul', 'Ödüller', 'odul'], ['uyelik', 'Üyelik', 'uyelik'],
  ['gecmis', 'Geçmiş', 'gecmis'], ['profil', 'Profil', 'profil'],
];

export default function Customer({ user, customer, staff, settings, openPanel }) {
  const [tab, setTab] = useState('kart');
  // Bildirim izni verilmişse bu cihazın kaydı güncel tutulur.
  useEffect(() => {
    (async () => {
      if ((await pushStatus()) !== 'granted') return;
      const t = await getPushToken();
      const key = 'mc_push_' + customer.id;
      if (t && localStorage.getItem(key) !== t) { await saveDevice(customer.id, t); localStorage.setItem(key, t); }
      if (t && !customer.notifBonusAt) await claimNotifBonus(); // bildirimi açmış üyeye bir kereye mahsus bonus
    })().catch(() => {});
  }, [customer.id]);
  const redemptions = useCol(() => query(collection(db, 'redemptions'), where('customerId', '==', customer.id)), [customer.id]);
  const txs = useCol(() => query(collection(db, 'transactions'), where('customerId', '==', customer.id)), [customer.id]);
  const props = { customer, settings, redemptions, txs };
  return (
    <div className="app">
      <header className="topbar">
        <Logo small />
        {staff && <button className="btn btn-sm btn-ghost-light" onClick={openPanel}>{['admin', 'manager', 'cashier', 'owner'].includes(staff.role) ? 'Yönetim paneli' : 'POS'}</button>}
      </header>
      <main className="content">
        {tab === 'kart' && <CardTab {...props} />}
        {tab === 'siparis' && <OrderTab customer={customer} goProfile={() => setTab('profil')} />}
        {tab === 'odul' && <RewardsTab {...props} />}
        {tab === 'uyelik' && <MembershipTab {...props} />}
        {tab === 'gecmis' && <HistoryTab {...props} />}
        {tab === 'profil' && <ProfileTab {...props} user={user} />}
      </main>
      <TabBar tabs={TABS} tab={tab} setTab={setTab} />
    </div>
  );
}

function PushCard({ customer, settings }) {
  const bonus = settings?.notifBonusPoints ?? 100;
  const [st, setSt] = useState(null);
  const [msg, setMsg] = useState('');
  useEffect(() => { pushStatus().then(setSt); }, []);
  const on = async () => {
    setMsg('');
    try {
      const r = await requestPush();
      if (r.ok) { await saveDevice(customer.id, r.token); setSt('granted'); await claimNotifBonus(); } else setSt(r.perm || 'denied');
    } catch { setMsg('Bildirimler açılamadı. Daha sonra tekrar deneyin.'); }
  };
  if (st === 'default') {
    return (
      <section className="panel">
        <h2>Bildirimleri açın</h2>
        <p>Puanınız eklenince ve size özel kampanyalarda haberiniz olsun.{bonus > 0 && !customer.notifBonusAt ? <> <b>Bildirimleri açın, {bonus} puan kazanın!</b> (Bir kereye mahsus.)</> : null}</p>
        <Notice kind="err">{msg}</Notice>
        <button className="btn" onClick={on}>Bildirimleri aç</button>
      </section>
    );
  }
  if (st === 'ios-install') return <p className="hint">Bildirim almak için uygulamayı Safari'de Paylaş → Ana Ekrana Ekle ile ekleyip oradan açın.</p>;
  if (st === 'denied') return <p className="hint">Bildirimler kapalı. Telefon ayarlarından bu uygulamanın bildirim iznini açabilirsiniz.</p>;
  if (st === 'unconfigured') return <p className="hint">Bildirimler şu an kullanılamıyor (kod: kurulum). İşletmeye haber verin.</p>;
  if (st === 'unsupported') return <p className="hint">Bu cihaz veya tarayıcı bildirimleri desteklemiyor (kod: destek). iPhone'da iOS 16.4 veya üstü gerekir ve uygulama Ana Ekran simgesinden açılmalıdır.</p>;
  if (st === 'granted') return <p className="hint">Bildirimler açık.</p>;
  return null;
}

function MemberCard({ customer }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    QRCode.toDataURL(QR_PREFIX + customer.id, { margin: 1, width: 520, color: { dark: '#0E2B22', light: '#F4ECD8' } }).then(setSrc);
  }, [customer.id]);
  const vip = isVip(customer);
  return (
    <section className={'mcard' + (vip ? ' mcard-vip' : '')} aria-label="Dijital üyelik kartı">
      <Sprig className="mcard-sprig" />
      <div className="mcard-top">
        <span className="mcard-brand">Müptela Club</span>
        <span className="mcard-tier">{vip ? 'VIP üye' : 'Üye'}</span>
      </div>
      <div className="mcard-arch">{src ? <img src={src} alt="Kasada okutacağınız QR kodu" /> : <div className="spin" />}</div>
      <div className="mcard-name">{customer.name}</div>
      <div className="mcard-no">{customer.memberNo}</div>
    </section>
  );
}

function CardTab({ customer, settings, redemptions, txs }) {
  const rewards = useCol(() => query(collection(db, 'rewards'), where('active', '==', true)), []);
  const campaigns = useCol(() => query(collection(db, 'campaigns'), where('active', '==', true)), []);
  const offers = useCol(() => collection(db, 'customers', customer.id, 'offers'), [customer.id]);
  const [msg, setMsg] = useState('');
  const vip = isVip(customer);
  const year = new Date().getUTCFullYear();
  const bdayId = `bday_${customer.id}_${year}`;
  const bday = (redemptions || []).find((r) => r.id === bdayId);
  const now = Date.now();
  const next = (rewards || []).filter((r) => r.pointsCost > customer.points && !r.vipOnly).sort((a, b) => a.pointsCost - b.pointsCost)[0];
  const pending = (redemptions || []).filter((r) => r.status === 'bekliyor');
  const myCampaigns = (campaigns || [])
    .filter((c) => (c.segment !== 'vip' || vip) && (!c.until || ms(c.until) > now))
    .concat((offers || []).filter((o) => !o.until || ms(o.until) > now).map((o) => ({ ...o, personal: true })));

  const claimBirthday = async () => {
    setMsg('');
    try {
      await setDoc(doc(db, 'redemptions', bdayId), {
        customerId: customer.id, type: 'dogum_gunu', title: settings.birthdayGiftTitle,
        pointsCost: 0, status: 'bekliyor', createdAt: serverTimestamp(),
      });
    } catch (e) { setMsg(errText(e)); }
  };
  const cancel = (r) => updateDoc(doc(db, 'redemptions', r.id), { status: 'iptal' }).catch((e) => setMsg(errText(e)));

  return (
    <>
      <MemberCard customer={customer} />
      <div className="balance">
        <div>
          <span className="balance-n">{num(customer.points)}</span>
          <span className="balance-l">puan</span>
        </div>
        {next ? (
          <div className="balance-next">
            <div className="bar"><i style={{ width: Math.min(100, (customer.points / next.pointsCost) * 100) + '%' }} /></div>
            <small>{next.title} için {num(next.pointsCost - customer.points)} puan kaldı</small>
          </div>
        ) : <small>Tüm ödüllere ulaşabilirsiniz.</small>}
      </div>
      <Notice kind="err">{msg}</Notice>
      <PushCard customer={customer} settings={settings} />

      {settings.birthdayGift && birthdayNow(customer) && (
        <section className="panel gift">
          <h2>Doğum gününüz kutlu olsun</h2>
          <p>{settings.birthdayGiftTitle}</p>
          {!bday && <button className="btn" onClick={claimBirthday}>Hediyemi al</button>}
          {bday?.status === 'bekliyor' && <p className="hint">Hediyeniz hazır. Kasada kartınızı okutmanız yeterli.</p>}
          {bday?.status === 'onaylandi' && <p className="hint">Hediyeniz kullanıldı. Afiyet olsun.</p>}
        </section>
      )}

      {pending.length > 0 && (
        <section className="panel">
          <h2>Kasada onay bekleyenler</h2>
          {pending.map((r) => (
            <div className="row" key={r.id}>
              <div><b>{r.title}</b><small>{r.pointsCost ? `${num(r.pointsCost)} puan` : 'Hediye'}</small></div>
              <button className="btn btn-sm btn-ghost" onClick={() => cancel(r)}>Vazgeç</button>
            </div>
          ))}
          <p className="hint">Kasiyere kartınızı okutun, ödülünüz onaylanınca puanınız düşer.</p>
        </section>
      )}

      <section>
        <h2 className="sec">Sana özel</h2>
        {!campaigns || !offers ? <Spinner /> : myCampaigns.length === 0
          ? <p className="empty">Şu an aktif kampanya yok. Yenileri eklenince burada görünür.</p>
          : myCampaigns.map((c) => (
            <article className={'panel camp' + (c.personal ? ' camp-p' : '')} key={c.id}>
              <h3>{c.title}</h3>
              <p>{c.body}</p>
              <small>{c.personal ? 'Yalnızca size özel' : c.segment === 'vip' ? 'VIP üyelere özel' : 'Tüm üyeler'}{c.until ? ` · ${trDay(c.until)} tarihine kadar` : ''}</small>
            </article>
          ))}
      </section>
    </>
  );
}

// ---------- Ödül Cüzdanım: kazanılan ödül paketleri ve kalan haklar (yalnızca sunucu değiştirir) ----------
function PackCard({ p }) {
  const [open, setOpen] = useState(false);
  const uses = useCol(() => (open ? query(collection(db, 'rewardPacks', p.id, 'uses'), where('customerId', '==', p.customerId)) : null), [open, p.id, p.usedCount]);
  const total = p.totalUses || 1; const used = p.usedCount || 0; const pct = Math.round((used / total) * 100);
  const done = p.status === 'tamamlandi'; const unit = p.unit || 'hak';
  const exp = p.expiresAt && String(p.expiresAt) < new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
  return (
    <article className={'wallet-card' + (done || exp ? ' done' : '')}>
      <div className="wallet-top">
        <div><h3>{p.title}</h3><small>{trDate(p.createdAt)} tarihinde kazanıldı{p.expiresAt ? ` · son kullanım ${p.expiresAt.split('-').reverse().join('.')}` : ''}</small></div>
        <span className={'wallet-badge' + (done ? ' ok' : exp ? ' bad' : '')}>{done ? 'Tamamlandı' : exp ? 'Süresi doldu' : 'Aktif'}</span>
      </div>
      <div className="wallet-count"><b>{p.remaining}</b><span> / {total} {unit} kaldı</span></div>
      <div className="wallet-bar"><i style={{ width: pct + '%' }} /></div>
      <small>{used} {unit} kullanıldı{p.terms ? ` · ${p.terms}` : ''}</small>
      <button className="link" onClick={() => setOpen(!open)}>{open ? 'Geçmişi gizle' : 'Kullanım geçmişi'}</button>
      {open && (
        <div className="wallet-hist">
          {!uses ? <Spinner /> : uses.length === 0 ? <small>Henüz kullanım yok.</small> : uses.slice().sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).map((u) => (
            <div className="row" key={u.id}><div><b>{u.qty} {unit}</b><small>{trDate(u.createdAt)} · {u.staffName || 'Kasa'} onayladı</small></div><span>kalan {u.remainingAfter}</span></div>
          ))}
        </div>
      )}
    </article>
  );
}

function Wallet({ customer, rewards }) {
  const packs = useCol(() => query(collection(db, 'rewardPacks'), where('customerId', '==', customer.id)), [customer.id]);
  if (packs === null) return <Spinner />;
  const sorted = packs.slice().sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const active = sorted.filter((p) => p.status === 'aktif');
  const past = sorted.filter((p) => p.status !== 'aktif');
  const rights = active.reduce((a, p) => a + (p.remaining || 0), 0);
  const usedAll = sorted.reduce((a, p) => a + (p.usedCount || 0), 0);
  const next = (rewards || []).filter((r) => r.pointsCost > customer.points && !r.vipOnly).sort((a, b) => a.pointsCost - b.pointsCost)[0];
  return (
    <section className="wallet">
      <h2 className="sec">Ödül Cüzdanım</h2>
      <div className="wallet-stats">
        <div><b>{active.length}</b><small>Aktif ödül</small></div>
        <div><b>{rights}</b><small>Kullanılabilir hak</small></div>
        <div><b>{usedAll}</b><small>Kullanılan hak</small></div>
        <div><b>{past.length}</b><small>Biten ödül</small></div>
      </div>
      {next && <p className="hint">Bir sonraki ödül: <b>{next.title}</b> için <b>{num(next.pointsCost - customer.points)}</b> puan kaldı.</p>}
      {active.length === 0 && <p className="empty">Şu an aktif ödülünüz yok. Aşağıdan puanınızla ödül alabilirsiniz.</p>}
      {active.map((p) => <PackCard key={p.id} p={p} />)}
      {past.length > 0 && <><h3 className="sec">Tamamlanan / biten ödüller</h3>{past.map((p) => <PackCard key={p.id} p={p} />)}</>}
    </section>
  );
}

function RewardsTab({ customer, redemptions }) {
  const rewards = useCol(() => query(collection(db, 'rewards'), where('active', '==', true)), []);
  const [msg, setMsg] = useState('');
  const [ok, setOk] = useState('');
  const vip = isVip(customer);
  const todayS = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
  const sorted = (rewards || []).filter((r) => !r.expiresAt || String(r.expiresAt) >= todayS).slice().sort((a, b) => a.pointsCost - b.pointsCost);

  const ask = async (r) => {
    setMsg(''); setOk('');
    try {
      await addDoc(collection(db, 'redemptions'), {
        customerId: customer.id, type: 'odul', rewardId: r.id, title: r.title,
        pointsCost: r.pointsCost, status: 'bekliyor', createdAt: serverTimestamp(),
      });
      setOk('Ödül talebiniz hazır. Kasada kartınızı okutun, kasiyer onaylasın.');
    } catch (e) { setMsg(errText(e)); }
  };

  return (
    <>
      <h1 className="page">Ödüller</h1>
      <p className="lead">Bakiyeniz: <b>{num(customer.points)} puan</b></p>
      <Wallet customer={customer} rewards={rewards} />
      <h2 className="sec">Ödül kataloğu</h2>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      {!rewards ? <Spinner /> : sorted.length === 0 && <p className="empty">Henüz ödül tanımlanmamış.</p>}
      {sorted.map((r) => {
        const waiting = (redemptions || []).some((x) => x.rewardId === r.id && x.status === 'bekliyor');
        const locked = r.vipOnly && !vip;
        const short = customer.points < r.pointsCost;
        return (
          <article className="panel reward" key={r.id}>
            <div className="reward-main">
              <h3>{r.title}</h3>
              <p>{r.description}</p>
              {r.pack && r.totalUses > 1 && <span className="badge">{r.totalUses} {r.unit || 'hak'}</span>}
              {r.vipOnly && <span className="badge">VIP</span>}
            </div>
            <div className="reward-side">
              <b>{num(r.pointsCost)}</b><small>puan</small>
              {waiting ? <span className="hint">Kasada bekliyor</span>
                : locked ? <span className="hint">VIP gerekir</span>
                : short ? <span className="hint">{num(r.pointsCost - customer.points)} puan eksik</span>
                : <button className="btn btn-sm" onClick={() => ask(r)}>İste</button>}
            </div>
          </article>
        );
      })}
    </>
  );
}

function MembershipTab({ customer }) {
  const plans = useCol(() => query(collection(db, 'plans'), where('active', '==', true)), []);
  const vip = isVip(customer);
  const sorted = (plans || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  return (
    <>
      <h1 className="page">Üyelik</h1>
      {customer.membership?.until && (
        <section className={'panel ' + (vip ? 'gift' : '')}>
          <h2>{vip ? customer.membership.planName : 'Üyeliğiniz sona erdi'}</h2>
          <p>{vip ? `${trDay(customer.membership.until)} tarihine kadar geçerli.` : `${customer.membership.planName} paketiniz ${trDay(customer.membership.until)} tarihinde bitti.`}</p>
        </section>
      )}
      <p className="lead">{isStoreApp() ? 'Üyelik paketleri kafemizde, kasada tanımlanır. Ayrıntılar için kasiyerimize danışabilirsiniz.' : 'Paketler kasada ödenir ve kasiyer tarafından anında hesabınıza tanımlanır.'}</p>
      {!plans ? <Spinner /> : sorted.length === 0 && <p className="empty">Şu an aktif paket yok.</p>}
      {sorted.map((p) => (
        <article className="panel plan" key={p.id}>
          <div className="plan-head"><h3>{p.name}</h3>{isStoreApp() ? <div><small>{p.durationDays} gün geçerli</small></div> : <div><b>{num(p.priceTL)} ₺</b><small>/ {p.durationDays} gün</small></div>}</div>
          <ul>{(p.perks || []).map((x) => <li key={x}>{x}</li>)}</ul>
        </article>
      ))}
    </>
  );
}

function HistoryTab({ customer, txs }) {
  const rows = (txs || []).slice().sort((a, b) => ms(b.createdAt) - ms(a.createdAt));
  const label = { earn: 'Alışveriş', redeem: 'Ödül kullanımı', gift: 'Hediye', bonus: 'Bonus', adjust: 'Düzeltme' };
  return (
    <>
      <h1 className="page">Geçmiş</h1>
      <div className="stats">
        <div><b>{num(customer.points)}</b><small>Mevcut puan</small></div>
        <div><b>{tl(customer.totalSpentKurus)}</b><small>Toplam harcama</small></div>
      </div>
      {!txs ? <Spinner /> : rows.length === 0 && <p className="empty">Henüz işlem yok. İlk alışverişinizde kartınızı okutun.</p>}
      {rows.map((t) => (
        <div className="row panel" key={t.id}>
          <div>
            <b>{label[t.type] || 'İşlem'}{t.note ? ` · ${t.note}` : ''}</b>
            <small>{trDate(t.createdAt)}{t.amountKurus ? ` · ${tl(t.amountKurus)}` : ''}</small>
          </div>
          {t.points !== 0 && <span className={'pts ' + (t.points > 0 ? 'plus' : 'minus')}>{t.points > 0 ? '+' : ''}{num(t.points)}</span>}
        </div>
      ))}
    </>
  );
}

function ProfileTab({ customer, user }) {
  const [name, setName] = useState(customer.name);
  const [phone, setPhone] = useState(customer.phone);
  const [mkt, setMkt] = useState(customer.marketingConsent);
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  const [showK, setShowK] = useState(false);
  const [del, setDel] = useState(false);
  const [pw, setPw] = useState('');

  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    if (name.trim().length < 2) return setMsg('Adınızı yazın.');
    if (!validPhone(phone)) return setMsg('Telefon numarasını 05XX XXX XX XX biçiminde yazın.');
    try {
      await updateDoc(doc(db, 'customers', customer.id), { name: name.trim(), phone: normPhone(phone), marketingConsent: mkt });
      setOk('Bilgileriniz güncellendi.');
    } catch (err) { setMsg(errText(err)); }
  };

  const download = async () => {
    const own = (c) => getDocs(query(collection(db, c), where('customerId', '==', customer.id)));
    const [t, r] = await Promise.all([own('transactions'), own('redemptions')]);
    const out = {
      profil: { ...customer, id: undefined },
      islemler: t.docs.map((d) => ({ id: d.id, ...d.data() })),
      oduller: r.docs.map((d) => ({ id: d.id, ...d.data() })),
    };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    a.download = 'muptela-verilerim.json'; a.click();
  };

  const remove = async (e) => {
    e.preventDefault(); setMsg('');
    try {
      await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(user.email, pw));
      // Bildirim cihazı kayıtlarını önce sil (alt koleksiyonlar üst belgeyle birlikte silinmez).
      const dv = await getDocs(collection(db, 'customers', customer.id, 'devices'));
      await Promise.all(dv.docs.map((d) => deleteDoc(d.ref)));
      await deleteDoc(doc(db, 'customers', customer.id));
      await deleteUser(auth.currentUser);
    } catch (err) { setMsg(errText(err)); }
  };

  return (
    <>
      <h1 className="page">Profil</h1>
      <form className="panel" onSubmit={save}>
        <label className="field">E-posta<input value={customer.email} disabled /></label>
        <label className="field">Ad soyad<input value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="field">Telefon<input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <label className="field">Doğum tarihi<input value={customer.birthDate} disabled /><small>Hatalıysa kasiyere başvurun.</small></label>
        <label className="check"><input type="checkbox" checked={mkt} onChange={(e) => setMkt(e.target.checked)} /><span>Kampanya ve duyuru iletileri almak istiyorum.</span></label>
        <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
        <button className="btn">Kaydet</button>
      </form>
      <AddressForm customer={customer} />
      <section className="panel">
        <h2>Verilerim</h2>
        <div className="stack">
          <button className="btn btn-ghost" onClick={() => setShowK(true)}>Aydınlatma metni</button>
          <button className="btn btn-ghost" onClick={download}>Verilerimi indir</button>
          <button className="btn btn-ghost" onClick={() => signOut(auth)}>Çıkış yap</button>
          <button className="btn btn-danger" onClick={() => setDel(true)}>Hesabımı sil</button>
        </div>
      </section>
      {showK && <Modal title="Aydınlatma metni" onClose={() => setShowK(false)}><KvkkText /></Modal>}
      {del && (
        <Modal title="Hesabı sil" onClose={() => setDel(false)}>
          <form onSubmit={remove}>
            <p>Üyeliğiniz, puanlarınız ve kişisel bilgileriniz silinir. Bu işlem geri alınamaz. Yasal olarak saklanması gereken mali kayıtlar süresince kalabilir.</p>
            <label className="field">Onaylamak için şifreniz<input type="password" required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
            <Notice kind="err">{msg}</Notice>
            <button className="btn btn-danger">Hesabımı kalıcı olarak sil</button>
          </form>
        </Modal>
      )}
    </>
  );
}

function AddressForm({ customer }) {
  const delivery = useDocRT(() => doc(db, 'settings', 'delivery'), []);
  const zones = Array.isArray(delivery?.zones) ? delivery.zones : [];
  const a = customer.address || {};
  const [f, setF] = useState({ neighborhood: a.neighborhood || '', street: a.street || '', detail: a.detail || '', note: a.note || '' });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const v = { neighborhood: f.neighborhood.trim(), street: f.street.trim(), detail: f.detail.trim(), note: f.note.trim() };
    if (!v.neighborhood || !v.street || !v.detail) return setMsg('Mahalle, sokak/cadde ve bina/daire no gerekli.');
    if (zones.length) { const zm = matchZone(zones, v.neighborhood); if (!zm) return setMsg('Bu mahalle paket servis bölgemizin dışında. Listeden seçebilirsiniz.'); v.neighborhood = zm; setF((o) => ({ ...o, neighborhood: zm })); }
    try { await updateDoc(doc(db, 'customers', customer.id), { address: v }); setOk('Adresiniz kaydedildi.'); } catch (err) { setMsg(errText(err)); }
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>Teslimat adresi (Paket servis)</h2>
      <small>Yalnızca Reyhanlı içine paket servis yapıyoruz. Adresiniz yalnızca siparişinizi teslim etmek için kullanılır.</small>
      {zones.length ? (
        <label className="field">Mahalle<input maxLength="60" list="zone-list" value={f.neighborhood} onChange={(e) => setF({ ...f, neighborhood: e.target.value })} placeholder="Mahalle adını yazın veya seçin" /><datalist id="zone-list">{zones.map((z) => <option key={z} value={z} />)}</datalist><small>Küçük/büyük harf ve Türkçe karakter farkı önemli değil.</small></label>
      ) : (
        <label className="field">Mahalle<input maxLength="60" value={f.neighborhood} onChange={(e) => setF({ ...f, neighborhood: e.target.value })} /></label>
      )}
      <label className="field">Sokak / cadde<input maxLength="100" value={f.street} onChange={(e) => setF({ ...f, street: e.target.value })} /></label>
      <label className="field">Bina, kat, daire no<input maxLength="80" value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>
      <label className="field">Adres tarifi (isteğe bağlı)<input maxLength="120" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn">Adresi kaydet</button>
    </form>
  );
}
