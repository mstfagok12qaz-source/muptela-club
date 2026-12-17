import ResetPanel from './StaffReset.jsx';
import StaffTables, { TableAdmin } from './StaffTables.jsx';
import { useEffect, useMemo, useState } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import {
  Timestamp, addDoc, collection, collectionGroup, deleteDoc, doc, getDoc, getDocs, increment, limit, orderBy, query, serverTimestamp, setDoc,
  updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from './firebase.js';
import {
  QR_PREFIX, SEED, audit, queuePush, birthdayNow, calcPoints, errText, isVip, ms, multiplier, normPhone, normReceipt, num, parseTL, tl,
  todayKey, trDate, trDay, validPhone,
} from './lib.js';
import { Logo, Notice, Spinner, TabBar, useCol, useDocRT } from './ui.jsx';
import OrderSettings from './StaffOrderSettings.jsx';
import StaffOrders, { useOpenOrders, useOrderAlert } from './StaffOrders.jsx';
import StaffMenu from './StaffMenu.jsx';
import PrinterSettings from './StaffPrint.jsx';
import Accounting from './StaffAccounting.jsx';
import StaffCourier from './StaffCourier.jsx';
import StaffPush from './StaffPush.jsx';

const ROLE_NAME = { admin: 'Müdür', manager: 'Müdür', cashier: 'Kasiyer', kitchen: 'Mutfak', owner: 'İşletme sahibi', courier: 'Kurye', waiter: 'Garson', barista: 'Barista', cook: 'Aşçı' };

// Yönetim paneli kategorileri: [kimlik, başlık, simge, içindeki sekmeler]
// Yönetici bu bölümlere basınca POS ekranı açılır (aynı oturum, tekrar giriş yok).
const POS_GO = {}; // sipariş, masa, menü, muhasebe, kayıtlar POS'ta; Club'ta yalnızca müşteri takibi ve sadakat kalır
const TAB_GROUPS = [
  ['op', 'Operasyon', 'siparis', ['pos', 'siparis', 'masa', 'tara']],
  ['mus', 'Müşteriler', 'musteri', ['musteri', 'rapor', 'bildirim']],
  ['menu', 'Menü', 'menu', ['menu']],
  ['fin', 'Finans', 'muhasebe', ['muhasebe']],
  ['yon', 'Yönetim', 'ayar', ['ayar', 'kayit']],  // kayıt: yalnızca işletme sahibi
];

// İşletme sahibi için salt okunur sarmalayıcı: içindeki tüm düğme ve alanlar devre dışı kalır.
function RO({ on, children }) {
  if (!on) return <>{children}</>;
  return <><p className="hint">Salt okunur görünüm: işletme sahibi bu ekranda değişiklik yapamaz.</p><fieldset disabled className="ro-box">{children}</fieldset></>;
}

function StaffMain({ user, staff: s, settings, exit, embed }) {
  // Yönetici rolü kaldırıldı: eski 'admin' belgeleri Müdür olarak çalışır.
  // Sipariş/masa/mutfak/menü/muhasebe/personel POS'a taşındı. Club'ta yalnızca müşteri takibi, QR tarama, ödül, kampanya ve bildirim kalır.
  // Eski 'admin' ve 'owner' belgeleri Müdür olarak çalışır.
  const staff = { ...s, role: s.role === 'admin' || s.role === 'owner' ? 'manager' : s.role, name: s.name || user.email };
  const kitchen = false; const waiter = false; const viewOnly = false; const station = ''; const orderOnly = false; const owner = false;
  const manager = staff.role === 'manager';
  const admin = manager;
  const [tab, setTab] = useState(embed || 'bildirim');
  const [sel, setSel] = useState(null);
  const posOnly = true; // sipariş ve masa işleri artık yalnızca POS'ta
  const orders = useOpenOrders(false);
  const hours = useDocRT(() => doc(db, 'settings', 'hours'), []);
  useOrderAlert(owner || waiter || posOnly ? null : orders);
  const waiting = (orders || []).filter((o) => o.status === 'yeni').length;
  const orderTab = ['siparis', waiting ? `Sipariş (${waiting})` : 'Sipariş', 'siparis'];
  const masaTab = ['masa', 'Masalar', 'menu'];
  // Club'ta yalnızca bildirim gönderme kaldı. Müşteri arama / QR, puan, ödül, üyelik, kampanya, rapor ve ayarlar POS'ta (Finans → Müşteriler).
  const tabs = [...(admin ? [['bildirim', 'Bildirim', 'bildirim']] : []), ['pos', 'POS', 'siparis']];
  // Yönetim ve kasiyer ekranları kategoriye ayrılır; mutfak ve garson sade menüde kalır.
  const grouped = false;
  const [lastIn] = useState(() => ({}));
  const go = (t) => { if (t === 'pos') { window.location.href = '/pos/index.html'; return; } setSel(null); setTab(t); const g = TAB_GROUPS.find((x) => x[3].includes(t)); if (g) lastIn[g[0]] = t; };
  const avail = grouped ? TAB_GROUPS.map(([gid, gl, gi, ids]) => [gid, gl, gi, tabs.filter((it) => ids.includes(it[0]))]).filter((g) => g[3].length) : [];
  const curGroup = avail.find((g) => g[3].some((it) => it[0] === tab));
  const barTabs = grouped ? avail.map(([gid, gl, gi]) => [gid, gid === 'op' && waiting ? `${gl} (${waiting})` : gl, gi]) : tabs;
  const goGroup = (gid) => { if (manager && POS_GO[gid]) { window.location.href = POS_GO[gid]; return; } const g = avail.find((x) => x[0] === gid); if (!g) return; go(lastIn[gid] && g[3].some((it) => it[0] === lastIn[gid]) ? lastIn[gid] : g[3][0][0]); };
  const body = (<>{tab === 'muhasebe' && (owner || admin) ? <Accounting staff={staff} editable={manager} noReports={manager} />
          : tab === 'siparis' && !sel ? <RO on={owner}><StaffOrders orders={orders} hours={hours} admin={admin} kitchen={kitchen} waiter={waiter} viewOnly={viewOnly} station={station} settings={settings} /></RO>
          : tab === 'sipay' && admin && !sel ? <OrderSettings staff={staff} hours={hours} />
          : tab === 'masa' && !sel ? <RO on={owner}><StaffTables staff={staff} orders={orders} /></RO>
          : tab === 'menu' && admin && !sel ? <RO on={owner}><StaffMenu staff={staff} /></RO>
          : sel ? <>{owner && <button className="btn btn-sm" onClick={() => setSel(null)}>‹ Geri</button>}<RO on={owner}><CustomerPanel id={sel} staff={staff} admin={admin} settings={settings} onClose={() => setSel(null)} /></RO></>
          : tab === 'tara' && !orderOnly && !waiter ? <ScanTab onFound={setSel} />
          : tab === 'musteri' && !orderOnly && !waiter ? <CustomerList onPick={setSel} />
          : tab === 'rapor' && admin ? <Reports />
          : tab === 'kayit' && admin ? <Logs />
          : tab === 'bildirim' && admin ? <><p className="hint">Müşteri arama, QR okutma, puan, ödül, üyelik, kampanya ve raporlar artık POS'ta: Finans → Müşteriler. Burada yalnızca bildirim gönderilir.</p><RO on={owner}><Notify staff={staff} /></RO></>
          : tab === 'ayar' && admin ? <Settings staff={staff} settings={settings} /> : <section className="panel"><h2>Yönetim POS'a taşındı</h2><p>Bu ekran yalnızca bildirim göndermek içindir. Diğer işlemler için POS'u açın.</p><button className="btn" onClick={() => { window.location.href = '/pos/index.html'; }}>POS'a git</button></section>}</>);
  if (embed) return <div className="app app-wide embed"><main className="content">{body}</main></div>;
  return (
    <div className="app app-wide">
      <header className="topbar">
        <Logo small />
        <div className="topbar-r"><span className="who">{staff.name} · {ROLE_NAME[staff.role] || 'Kasiyer'}</span>
          <button className="btn btn-sm btn-ghost-light" onClick={exit}>Müşteri görünümü</button></div>
      </header>
      <main className="content">
        <StaffPush uid={user.uid} />
        {grouped && curGroup && curGroup[3].length > 1 && (
          <div className="seg seg-sm seg-scroll seg-sub" role="tablist">
            {curGroup[3].map(([id, label]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => go(id)}>{label}</button>
            ))}
          </div>
        )}
        {body}
      </main>
      <TabBar tabs={barTabs} tab={grouped ? (curGroup ? curGroup[0] : '') : tab} setTab={grouped ? goGroup : go} />
    </div>
  );
}

// ---------- QR okuma + elle arama ----------
function Scanner({ onFound }) {
  const [err, setErr] = useState('');
  useEffect(() => {
    let stopped = false; let started = false;
    const sc = new Html5Qrcode('qr-reader');
    sc.start({ facingMode: 'environment' }, { fps: 10, qrbox: { width: 230, height: 230 } },
      (txt) => { if (!stopped && txt.startsWith(QR_PREFIX)) { stopped = true; onFound(txt.slice(QR_PREFIX.length)); } }, () => {})
      .then(() => { started = true; if (stopped) sc.stop().catch(() => {}); })
      .catch(() => setErr('Kamera açılamadı. Tarayıcıda kamera iznini verin veya aşağıdan üye numarasıyla arayın.'));
    return () => { stopped = true; if (started) sc.stop().then(() => sc.clear()).catch(() => {}); };
    // eslint-disable-next-line
  }, []);
  return <><div id="qr-reader" className="scanner" /><Notice kind="err">{err}</Notice></>;
}

function ScanTab({ onFound }) {
  const [on, setOn] = useState(false);
  const [term, setTerm] = useState('');
  const [msg, setMsg] = useState('');
  const find = async (e) => {
    e.preventDefault(); setMsg('');
    const t = term.trim(); if (!t) return;
    const tries = [['memberNo', t.toUpperCase()], ['phone', t.replace(/[\s()-]/g, '')], ['email', t.toLowerCase()]];
    try {
      for (const [f, v] of tries) {
        const r = await getDocs(query(collection(db, 'customers'), where(f, '==', v), limit(1)));
        if (!r.empty) return onFound(r.docs[0].id);
      }
      setMsg('Bu bilgiyle üye bulunamadı.');
    } catch (err) { setMsg(errText(err)); }
  };
  return (
    <>
      <h1 className="page">Müşteri kartını okut</h1>
      {on ? <Scanner onFound={onFound} /> : <button className="btn" onClick={() => setOn(true)}>Kamerayı aç</button>}
      <form className="panel" onSubmit={find}>
        <label className="field">Üye no, telefon veya e-posta
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="MC-XXXXXX" /></label>
        <Notice kind="err">{msg}</Notice>
        <button className="btn btn-ghost">Üyeyi bul</button>
      </form>
    </>
  );
}

// ---------- Müşteri listesi ----------
function CustomerList({ onPick }) {
  const rows = useCol(() => query(collection(db, 'customers'), orderBy('createdAt', 'desc'), limit(300)), []);
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('tumu');
  const [sort, setSort] = useState('yeni');
  const list = useMemo(() => {
    const t = q.trim().toLocaleLowerCase('tr-TR');
    let r = (rows || []).filter((c) => !t || [c.name, c.memberNo, c.phone, c.email].some((x) => String(x || '').toLocaleLowerCase('tr-TR').includes(t)));
    if (flt === 'vip') r = r.filter(isVip);
    if (flt === 'dogum') r = r.filter(birthdayNow);
    if (flt === 'pasif') r = r.filter((c) => !c.lastVisit || Date.now() - ms(c.lastVisit) > 30 * 86400000);
    if (sort === 'puan') r = r.slice().sort((a, b) => b.points - a.points);
    if (sort === 'harcama') r = r.slice().sort((a, b) => b.totalSpentKurus - a.totalSpentKurus);
    return r;
  }, [rows, q, flt, sort]);
  return (
    <>
      <h1 className="page">Müşteriler</h1>
      <input className="search" placeholder="Ad, telefon, üye no veya e-posta ara" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="seg seg-sm">
        {[['tumu', 'Tümü'], ['vip', 'VIP'], ['dogum', 'Doğum günü bu ay'], ['pasif', '30+ gün gelmeyen']].map(([k, l]) => (
          <button key={k} className={flt === k ? 'on' : ''} onClick={() => setFlt(k)}>{l}</button>))}
      </div>
      <div className="seg seg-sm">
        {[['yeni', 'En yeni'], ['puan', 'En çok puan'], ['harcama', 'En çok harcama']].map(([k, l]) => (
          <button key={k} className={sort === k ? 'on' : ''} onClick={() => setSort(k)}>{l}</button>))}
      </div>
      {!rows ? <Spinner /> : <p className="lead">{list.length} üye{rows.length >= 300 ? ' (en yeni 300 üye taranır)' : ''}</p>}
      {list.map((c) => (
        <button className="row panel row-btn" key={c.id} onClick={() => onPick(c.id)}>
          <div><b>{c.name}</b><small>{c.memberNo} · {c.phone} · {tl(c.totalSpentKurus)}</small></div>
          <div className="row-r">{isVip(c) && <span className="badge">VIP</span>}<b>{num(c.points)}</b><small>puan</small></div>
        </button>
      ))}
    </>
  );
}

// ---------- Müşteri paneli: puan ekle, ödül onayla, üyelik ----------
function CustomerPanel({ id, staff, admin, settings, onClose }) {
  const c = useDocRT(() => doc(db, 'customers', id), [id]);
  const pend = useCol(() => query(collection(db, 'redemptions'), where('customerId', '==', id), where('status', '==', 'bekliyor')), [id]);
  const txs = useCol(() => query(collection(db, 'transactions'), where('customerId', '==', id)), [id]);
  const plans = useCol(() => (admin ? query(collection(db, 'plans'), where('active', '==', true)) : null), [admin]);
  const offers = useCol(() => (admin ? collection(db, 'customers', id, 'offers') : null), [id, admin]);
  const [amount, setAmount] = useState('');
  const [receipt, setReceipt] = useState('');
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const [offer, setOffer] = useState({ title: '', body: '', until: '', push: false });

  if (c === undefined) return <Spinner />;
  if (c === null) return <><button className="link" onClick={onClose}>‹ Geri</button><p className="empty">Üye bulunamadı.</p></>;

  const cref = doc(db, 'customers', id);
  const base = { customerId: id, customerName: c.name, staffId: staff.uid, staffName: staff.name, createdAt: serverTimestamp() };
  const vip = isVip(c);
  const kurus = parseTL(amount);
  const preview = Number.isFinite(kurus) && kurus > 0 ? calcPoints(kurus, settings, c) : 0;
  const run = async (fn, done) => {
    setMsg(''); setOk(''); setBusy(true);
    try { await fn(); if (done) setOk(done); } catch (e) { setMsg(e.code === 'permission-denied' && fn.name === 'earn' ? 'Bu fiş numarası bugün zaten işlenmiş olabilir. Fiş numarasını kontrol edin.' : errText(e)); }
    setBusy(false);
  };

  const earn = async () => {
    const rn = normReceipt(receipt);
    const key = todayKey().replace(/-/g, '') + '_' + rn;
    const b = writeBatch(db);
    b.set(doc(db, 'transactions', key), { ...base, type: 'earn', receiptKey: key, receiptNo: rn, amountKurus: kurus, points: preview, multiplier: multiplier(c) });
    b.update(cref, { points: increment(preview), totalSpentKurus: increment(kurus), lastVisit: serverTimestamp(), lastTxId: key });
    audit(b, staff, 'puan_ekle', `${c.memberNo} · ${tl(kurus)} · +${preview} puan · fiş ${rn}`, id);
    await b.commit();
    setAmount(''); setReceipt('');
  };
  const onEarn = (e) => {
    e.preventDefault();
    if (!Number.isFinite(kurus) || kurus <= 0 || kurus > 1000000) return setMsg('Tutarı doğru yazın (en fazla 10.000 ₺).');
    if (normReceipt(receipt).length < 3) return setMsg('Fiş numarasını yazın (en az 3 karakter).');
    if (preview < 1) return setMsg('Bu tutar puan kazandırmıyor.');
    run(earn, `+${preview} puan eklendi.`);
  };

  const approve = (r) => r.pointsCost > c.points ? setMsg('Müşterinin puanı bu ödül için yetersiz.') : run(async () => {
    // Paket (çoklu kullanım) ödülleri sunucuda onaylanır: puan bir kez düşer, hak paketi açılır.
    if (r.rewardId) {
      const rw = await getDoc(doc(db, 'rewards', r.rewardId));
      if (rw.exists() && rw.data().pack === true) { await httpsCallable(functions, 'odulSatinAl')({ customerId: id, rewardId: r.rewardId, redemptionId: r.id }); return; }
    }
    const b = writeBatch(db);
    const tx = doc(collection(db, 'transactions'));
    b.set(tx, { ...base, type: r.type === 'dogum_gunu' ? 'gift' : 'redeem', redemptionId: r.id, note: r.title, amountKurus: 0, points: r.pointsCost > 0 ? -r.pointsCost : 0 });
    if (r.pointsCost > 0) b.update(cref, { points: increment(-r.pointsCost), lastVisit: serverTimestamp(), lastTxId: tx.id });
    b.update(doc(db, 'redemptions', r.id), { status: 'onaylandi', approvedBy: staff.uid, approvedByName: staff.name, approvedAt: serverTimestamp() });
    audit(b, staff, 'odul_onay', `${c.memberNo} · ${r.title} · -${r.pointsCost} puan`, id);
    await b.commit();
  }, 'Ödül onaylandı.');

  const todayStr = todayKey();
  const usedToday = (txs || []).some((t) => t.type === 'gift' && String(t.note || '').endsWith(' hakkı')
    && t.createdAt?.toDate && t.createdAt.toDate().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }) === todayStr);
  const useSub = () => run(async () => {
    const b = writeBatch(db);
    b.set(doc(collection(db, 'transactions')), { ...base, type: 'gift', note: `${c.membership.planName} hakkı`, amountKurus: 0, points: 0 });
    audit(b, staff, 'abonelik_hakki', `${c.memberNo} · ${c.membership.planName}`, id);
    await b.commit();
  }, 'Abonelik hakkı kaydedildi.');

  const activate = (p) => run(async () => {
    const cur = vip ? c.membership.until.toDate() : new Date();
    const until = new Date(cur.getTime() + p.durationDays * 86400000);
    const b = writeBatch(db);
    b.update(cref, { membership: { planId: p.id, planName: p.name, kind: p.kind || 'vip', multiplier: p.multiplier || 1, until: Timestamp.fromDate(until) } });
    audit(b, staff, 'uyelik_ac', `${c.memberNo} · ${p.name} · ${trDay(until)}`, id);
    await b.commit();
  }, 'Üyelik tanımlandı.');
  const endMembership = () => run(async () => {
    const b = writeBatch(db);
    b.update(cref, { membership: null });
    audit(b, staff, 'uyelik_bitir', `${c.memberNo}`, id);
    await b.commit();
  }, 'Üyelik sonlandırıldı.');

  const sendOffer = (e) => {
    e.preventDefault();
    if (!offer.title.trim() || !offer.body.trim()) return setMsg('Başlık ve açıklama yazın.');
    run(async () => {
      await addDoc(collection(db, 'customers', id, 'offers'), {
        title: offer.title.trim(), body: offer.body.trim(),
        until: offer.until ? Timestamp.fromDate(new Date(offer.until + 'T23:59:59')) : null, createdAt: serverTimestamp(),
      });
      const b = writeBatch(db); audit(b, staff, 'ozel_teklif', `${c.memberNo} · ${offer.title}`, id); await b.commit();
      if (offer.push) await queuePush(staff, { title: offer.title, body: offer.body, target: 'uye', targetUid: id });
      setOffer({ title: '', body: '', until: '', push: false });
    }, 'Teklif müşteriye gönderildi.');
  };

  const delOffer = (o) => window.confirm(`"${o.title}" teklifi silinsin mi?`) && run(async () => {
    const b = writeBatch(db);
    b.delete(doc(db, 'customers', id, 'offers', o.id));
    audit(b, staff, 'ozel_teklif', `${c.memberNo} · teklif silindi: ${o.title}`, id);
    await b.commit();
  }, 'Teklif silindi.');

  const hist = (txs || []).slice().sort((a, b) => ms(b.createdAt) - ms(a.createdAt)).slice(0, 8);
  return (
    <>
      <button className="link" onClick={onClose}>‹ Geri</button>
      <section className="panel who-card">
        <div className="row"><div><h2>{c.name}</h2><small>{c.memberNo} · {c.phone}</small></div>{vip && <span className="badge">VIP</span>}</div>
        <div className="stats">
          <div><b>{num(c.points)}</b><small>Puan</small></div>
          <div><b>{tl(c.totalSpentKurus)}</b><small>Toplam harcama</small></div>
        </div>
        {vip && <small>{c.membership.planName} · {trDay(c.membership.until)} tarihine kadar</small>}
      </section>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>

      {(pend || []).length > 0 && (
        <section className="panel">
          <h2>Onay bekleyen ödüller</h2>
          {pend.map((r) => (
            <div className="row" key={r.id}>
              <div><b>{r.title}</b><small>{r.pointsCost ? `${num(r.pointsCost)} puan` : 'Hediye'}{r.pointsCost > c.points ? ' · puan yetersiz' : ''}</small></div>
              <button className="btn btn-sm" disabled={busy || r.pointsCost > c.points} onClick={() => approve(r)}>Onayla</button>
            </div>
          ))}
        </section>
      )}

      <form className="panel" onSubmit={onEarn}>
        <h2>Alışveriş puanı ekle</h2>
        <label className="field">Fiş tutarı (₺)<input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="187,50" /></label>
        <label className="field">Fiş / adisyon numarası<input value={receipt} onChange={(e) => setReceipt(e.target.value)} placeholder="Kasa fişindeki numara" />
          <small>Aynı fiş numarası aynı gün ikinci kez işlenemez.</small></label>
        {preview > 0 && <p className="hint">Kazanacağı puan: <b>{num(preview)}</b>{vip ? ' (VIP çarpanı dahil)' : ''}</p>}
        <button className="btn" disabled={busy}>Puanı ekle</button>
      </form>

      {vip && c.membership.kind === 'abonelik' && (
        <section className="panel">
          <h2>Abonelik hakkı</h2>
          <p>{usedToday ? 'Bugünkü hak zaten kullanılmış.' : 'Bugün için kullanılmamış.'}</p>
          <button className="btn btn-ghost" disabled={busy || usedToday} onClick={useSub}>Bugünkü hakkı kullandır</button>
        </section>
      )}

      {admin && (
        <section className="panel">
          <h2>Üyelik yönetimi</h2>
          <p className="hint">Ödemeyi kasada aldıktan sonra paketi tanımlayın. Süre, mevcut üyelik varsa üzerine eklenir.</p>
          {(plans || []).map((p) => (
            <div className="row" key={p.id}><div><b>{p.name}</b><small>{num(p.priceTL)} ₺ · {p.durationDays} gün</small></div>
              <button className="btn btn-sm" disabled={busy} onClick={() => activate(p)}>Tanımla</button></div>
          ))}
          {c.membership && <button className="btn btn-ghost" disabled={busy} onClick={endMembership}>Üyeliği sonlandır</button>}
        </section>
      )}

      {admin && (
        <form className="panel" onSubmit={sendOffer}>
          <h2>Kişiye özel teklif</h2>
          <label className="field">Başlık<input value={offer.title} onChange={(e) => setOffer({ ...offer, title: e.target.value })} /></label>
          <label className="field">Açıklama<textarea rows="2" value={offer.body} onChange={(e) => setOffer({ ...offer, body: e.target.value })} /></label>
          <label className="field">Son gün (isteğe bağlı)<input type="date" value={offer.until} onChange={(e) => setOffer({ ...offer, until: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={offer.push} onChange={(e) => setOffer({ ...offer, push: e.target.checked })} /><span>Üyenin telefonuna bildirim de gönder (yalnızca ticari ileti izni verdiyse ulaşır)</span></label>
          <button className="btn btn-ghost" disabled={busy}>Teklifi gönder</button>
          {c.marketingConsent === false && <small>Not: Üye ticari ileti izni vermemiş. Bu teklif yalnızca uygulama içinde görünür.</small>}
        </form>
      )}

      {admin && (offers || []).length > 0 && (
        <section className="panel">
          <h2>Bu üyeye gönderilen teklifler</h2>
          {offers.map((o) => (
            <div className="row" key={o.id}><div><b>{o.title}</b><small>{o.until ? `${trDay(o.until)} tarihine kadar` : 'Süresiz'}</small></div>
              <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => delOffer(o)}>Sil</button></div>
          ))}
        </section>
      )}

      {admin && <AdjustPoints c={c} staff={staff} />}
      {admin && <EditCustomer c={c} staff={staff} />}

      <section>
        <h2 className="sec">Son işlemler</h2>
        {hist.length === 0 && <p className="empty">Henüz işlem yok.</p>}
        {hist.map((t) => (
          <div className="row panel" key={t.id}>
            <div><b>{{ earn: 'Alışveriş', redeem: 'Ödül', gift: 'Hediye', bonus: 'Bonus', adjust: 'Düzeltme' }[t.type]}{t.note ? ` · ${t.note}` : ''}</b>
              <small>{trDate(t.createdAt)}{t.amountKurus ? ` · ${tl(t.amountKurus)}` : ''} · {t.staffName}</small></div>
            {t.points !== 0 && <span className={'pts ' + (t.points > 0 ? 'plus' : 'minus')}>{t.points > 0 ? '+' : ''}{num(t.points)}</span>}
          </div>
        ))}
      </section>
    </>
  );
}


// ---------- Yönetici araçları ----------
function AdjustPoints({ c, staff }) {
  const [delta, setDelta] = useState('');
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const d = parseInt(delta, 10);
    if (!Number.isInteger(d) || d === 0 || Math.abs(d) > 100000) return setMsg('Puan farkını tam sayı yazın (örn. 50 ya da -30).');
    if (c.points + d < 0) return setMsg('Bu işlem puanı sıfırın altına düşürür.');
    if (reason.trim().length < 3) return setMsg('Nedenini yazın (en az 3 karakter).');
    if (!window.confirm(`${c.name}: ${num(c.points)} → ${num(c.points + d)} puan olacak. Onaylıyor musunuz?`)) return;
    setBusy(true);
    try {
      const b = writeBatch(db);
      const tx = doc(collection(db, 'transactions'));
      b.set(tx, { type: 'adjust', customerId: c.id, customerName: c.name, points: d, amountKurus: 0, note: reason.trim(), staffId: staff.uid, staffName: staff.name, createdAt: serverTimestamp() });
      b.update(doc(db, 'customers', c.id), { points: increment(d), lastTxId: tx.id });
      audit(b, staff, 'puan_duzelt', `${c.memberNo} · ${d > 0 ? '+' : ''}${d} puan · ${reason.trim()}`, c.id);
      await b.commit();
      setOk('Puan güncellendi.'); setDelta(''); setReason('');
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };
  return (
    <form className="panel" onSubmit={submit}>
      <h2>Puanı düzelt (yönetici)</h2>
      <p className="hint">Artırmak için 50, azaltmak için -30 yazın. Her düzeltme nedeniyle birlikte kayda geçer.</p>
      <label className="field">Puan farkı<input inputMode="numeric" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="+50 veya -30" /></label>
      <label className="field">Neden<input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Örn. hatalı fiş girişi düzeltmesi" /></label>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn btn-ghost" disabled={busy}>Puanı güncelle</button>
    </form>
  );
}

function EditCustomer({ c, staff }) {
  const [f, setF] = useState({ name: c.name, phone: c.phone, birthDate: c.birthDate });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    const name = f.name.trim().replace(/\s+/g, ' ');
    if (name.length < 2) return setMsg('Adı yazın.');
    if (!validPhone(f.phone)) return setMsg('Telefonu 05XX XXX XX XX biçiminde yazın.');
    if (!f.birthDate || Number.isNaN(new Date(f.birthDate).getTime())) return setMsg('Doğum tarihini seçin.');
    try {
      const b = writeBatch(db);
      b.update(doc(db, 'customers', c.id), { name, phone: normPhone(f.phone), birthDate: f.birthDate, birthMonth: Number(f.birthDate.slice(5, 7)) });
      audit(b, staff, 'uye_duzenle', `${c.memberNo} · bilgiler düzeltildi`, c.id);
      await b.commit();
      setOk('Üye bilgileri güncellendi.');
    } catch (er) { setMsg(errText(er)); }
  };
  return (
    <form className="panel" onSubmit={save}>
      <h2>Üye bilgilerini düzenle (yönetici)</h2>
      <label className="field">Ad soyad<input value={f.name} onChange={set('name')} /></label>
      <label className="field">Telefon<input type="tel" value={f.phone} onChange={set('phone')} /></label>
      <label className="field">Doğum tarihi<input type="date" value={f.birthDate} onChange={set('birthDate')} /></label>
      <small>E-posta ve üye numarası değiştirilemez.</small>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
      <button className="btn btn-ghost">Bilgileri kaydet</button>
    </form>
  );
}


// ---------- Bildirim gönderme ----------
function Notify({ staff }) {
  const devices = useCol(() => collectionGroup(db, 'devices'), []);
  const customers = useCol(() => query(collection(db, 'customers'), limit(500)), []);
  const queue = useCol(() => query(collection(db, 'pushQueue'), orderBy('createdAt', 'desc'), limit(15)), []);
  const [f, setF] = useState({ title: '', body: '', target: 'herkes', campaign: false });
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState(''); const [busy, setBusy] = useState(false);
  const withDevice = new Set((devices || []).map((d) => d.uid));
  const consent = (customers || []).filter((c) => c.marketingConsent);
  const reach = consent.filter((c) => withDevice.has(c.id) && (f.target === 'herkes' || isVip(c))).length;

  const send = async (e) => {
    e.preventDefault(); setMsg(''); setOk('');
    if (f.title.trim().length < 2 || f.body.trim().length < 2) return setMsg('Başlık ve mesaj yazın.');
    if (!window.confirm(`Bu bildirim yaklaşık ${reach} üyeye gönderilecek. Onaylıyor musunuz?`)) return;
    setBusy(true);
    try {
      await queuePush(staff, { title: f.title, body: f.body, target: f.target });
      if (f.campaign) await addDoc(collection(db, 'campaigns'), { title: f.title.trim(), body: f.body.trim(), segment: f.target === 'vip' ? 'vip' : 'herkes', active: true, until: null, createdAt: serverTimestamp() });
      const b = writeBatch(db); audit(b, staff, 'bildirim', `${f.title} · ${f.target === 'vip' ? 'VIP' : 'tüm üyeler'}`); await b.commit();
      setOk('Bildirim sıraya alındı. Birkaç saniye içinde gönderilir.');
      setF({ title: '', body: '', target: 'herkes', campaign: false });
    } catch (er) { setMsg(errText(er)); }
    setBusy(false);
  };

  const state = (q) => {
    if (q.status === 'gonderildi') return `${num(q.basarili)} cihaza gönderildi${q.hatali ? ` · ${q.hatali} başarısız` : ''} · ${num(q.hedefUye)} üye hedeflendi`;
    if (q.status === 'hata') return `Hata: ${q.hata || 'bilinmiyor'}`;
    return Date.now() - ms(q.createdAt) > 120000 ? 'Hâlâ sırada. Gönderim sunucusu kurulu olmayabilir (BILDIRIM.md, 3. adım).' : 'Sırada…';
  };

  return (
    <>
      <h1 className="page">Bildirim gönder</h1>
      <div className="stats">
        <div><b>{num(withDevice.size)}</b><small>Bildirimi açık üye</small></div>
        <div><b>{num(consent.length)}</b><small>Kampanya iletisi izni veren üye</small></div>
      </div>
      <form className="panel" onSubmit={send}>
        <label className="field">Başlık<input maxLength={60} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Hafta sonu tatlı keyfi" /></label>
        <label className="field">Mesaj<textarea rows="3" maxLength={200} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} placeholder="Cumartesi ve pazar tatlılarda %20 indirim sizi bekliyor." /><small>{f.body.length} / 200</small></label>
        <label className="field">Kime
          <select value={f.target} onChange={(e) => setF({ ...f, target: e.target.value })}><option value="herkes">Tüm üyeler</option><option value="vip">Yalnızca VIP üyeler</option></select></label>
        <label className="check"><input type="checkbox" checked={f.campaign} onChange={(e) => setF({ ...f, campaign: e.target.checked })} /><span>Aynı zamanda uygulamada kampanya olarak yayınla</span></label>
        <p className="hint">Tahmini ulaşılacak üye: <b>{num(reach)}</b>. Kampanya bildirimleri yalnızca kampanya iletisi izni vermiş üyelere gider. Puan ve ödül bildirimleri ise tüm üyelere otomatik gider.</p>
        <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>
        <button className="btn" disabled={busy}>Bildirimi gönder</button>
      </form>
      <section>
        <h2 className="sec">Son gönderimler</h2>
        {!queue ? <Spinner /> : queue.length === 0 && <p className="empty">Henüz bildirim gönderilmedi.</p>}
        {(queue || []).map((q) => (
          <div className="row panel" key={q.id}><div><b>{q.title}</b><small>{q.body}</small><small>{trDate(q.createdAt)} · {q.staffName} · {state(q)}</small></div></div>
        ))}
      </section>
    </>
  );
}

// ---------- Raporlar ----------
function Reports() {
  const [mode, setMode] = useState('gun');
  const [day, setDay] = useState(todayKey());
  const [month, setMonth] = useState(todayKey().slice(0, 7));
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');

  useEffect(() => {
    let start; let end;
    if (mode === 'gun') { start = new Date(day + 'T00:00:00'); end = new Date(start); end.setDate(end.getDate() + 1); }
    else { const [y, m] = month.split('-').map(Number); start = new Date(y, m - 1, 1); end = new Date(y, m, 1); }
    const range = (col) => query(collection(db, col), where('createdAt', '>=', Timestamp.fromDate(start)), where('createdAt', '<', Timestamp.fromDate(end)));
    setData(null); setErr('');
    Promise.all([getDocs(range('transactions')), getDocs(range('customers'))]).then(([t, c]) => {
      const tx = t.docs.map((d) => d.data());
      const earn = tx.filter((x) => x.type === 'earn');
      const spent = {};
      earn.forEach((x) => { spent[x.customerId] = spent[x.customerId] || { name: x.customerName, k: 0 }; spent[x.customerId].k += x.amountKurus; });
      const days = {};
      earn.forEach((x) => { const k = x.createdAt.toDate().getDate(); days[k] = (days[k] || 0) + x.amountKurus; });
      setData({
        ciro: earn.reduce((a, x) => a + x.amountKurus, 0), fis: earn.length,
        verilen: earn.reduce((a, x) => a + x.points, 0),
        harcanan: -tx.filter((x) => x.type === 'redeem').reduce((a, x) => a + x.points, 0),
        odul: tx.filter((x) => x.type === 'redeem' || x.type === 'gift').length,
        aktif: new Set(earn.map((x) => x.customerId)).size, yeni: c.size,
        top: Object.values(spent).sort((a, b) => b.k - a.k).slice(0, 5),
        days, dayCount: new Date(end.getTime() - 1).getDate(),
      });
    }).catch((e) => setErr(errText(e)));
  }, [mode, day, month]);

  const max = data ? Math.max(1, ...Object.values(data.days)) : 1;
  return (
    <>
      <h1 className="page">Sadakat raporları</h1>
      <div className="seg">
        <button className={mode === 'gun' ? 'on' : ''} onClick={() => setMode('gun')}>Günlük</button>
        <button className={mode === 'ay' ? 'on' : ''} onClick={() => setMode('ay')}>Aylık</button>
      </div>
      {mode === 'gun' ? <input className="search" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        : <input className="search" type="month" value={month} onChange={(e) => setMonth(e.target.value)} />}
      <Notice kind="err">{err}</Notice>
      {!data && !err && <Spinner />}
      {data && (
        <>
          <div className="stats stats-3">
            <div><b>{tl(data.ciro)}</b><small>Puanlı ciro</small></div>
            <div><b>{num(data.fis)}</b><small>İşlenen fiş</small></div>
            <div><b>{num(data.aktif)}</b><small>Alışveriş yapan üye</small></div>
            <div><b>{num(data.verilen)}</b><small>Verilen puan</small></div>
            <div><b>{num(data.harcanan)}</b><small>Harcanan puan</small></div>
            <div><b>{num(data.odul)}</b><small>Ödül / hediye</small></div>
          </div>
          <p className="lead">Yeni üye: <b>{num(data.yeni)}</b></p>
          {mode === 'ay' && (
            <section className="panel">
              <h2>Günlere göre ciro</h2>
              <div className="chart" role="img" aria-label="Günlük ciro grafiği">
                {Array.from({ length: data.dayCount }, (_, i) => (
                  <div className="chart-col" key={i} title={`${i + 1}. gün: ${tl(data.days[i + 1] || 0)}`}>
                    <i style={{ height: ((data.days[i + 1] || 0) / max) * 100 + '%' }} /><span>{i + 1}</span>
                  </div>
                ))}
              </div>
            </section>
          )}
          <section className="panel">
            <h2>En çok harcayan üyeler</h2>
            {data.top.length === 0 && <p className="empty">Bu dönemde kayıt yok.</p>}
            {data.top.map((t, i) => <div className="row" key={i}><b>{t.name}</b><span>{tl(t.k)}</span></div>)}
          </section>
        </>
      )}
    </>
  );
}

// ---------- İşlem ve denetim kayıtları ----------
function Logs() {
  const [v, setV] = useState('islem');
  const tx = useCol(() => query(collection(db, 'transactions'), orderBy('createdAt', 'desc'), limit(100)), []);
  const au = useCol(() => query(collection(db, 'auditLogs'), orderBy('createdAt', 'desc'), limit(100)), []);
  const names = { earn: 'Alışveriş', redeem: 'Ödül', gift: 'Hediye', bonus: 'Bonus', adjust: 'Düzeltme' };
  const act = { puan_ekle: 'Puan ekledi', odul_onay: 'Ödül onayladı', uyelik_ac: 'Üyelik tanımladı', uyelik_bitir: 'Üyelik bitirdi', ozel_teklif: 'Özel teklif', abonelik_hakki: 'Abonelik hakkı', bildirim: 'Bildirim gönderdi', puan_duzelt: 'Puan düzeltti', uye_duzenle: 'Üye bilgisi düzeltti', ayar: 'Ayar değişti', muhasebe: 'Muhasebe kaydı', personel: 'Personel değişti', varsayilan: 'Örnek veri yüklendi' };
  const rows = v === 'islem' ? tx : au;
  return (
    <>
      <h1 className="page">Kayıtlar</h1>
      <div className="seg"><button className={v === 'islem' ? 'on' : ''} onClick={() => setV('islem')}>İşlemler</button>
        <button className={v === 'denetim' ? 'on' : ''} onClick={() => setV('denetim')}>Yönetici ve personel hareketleri</button></div>
      {!rows ? <Spinner /> : rows.length === 0 && <p className="empty">Kayıt yok.</p>}
      {v === 'islem' && (tx || []).map((t) => (
        <div className="row panel" key={t.id}>
          <div><b>{names[t.type]} · {t.customerName}</b><small>{trDate(t.createdAt)} · {t.staffName}{t.amountKurus ? ` · ${tl(t.amountKurus)}` : ''}{t.receiptNo ? ` · fiş ${t.receiptNo}` : ''}</small></div>
          {t.points !== 0 && <span className={'pts ' + (t.points > 0 ? 'plus' : 'minus')}>{t.points > 0 ? '+' : ''}{num(t.points)}</span>}
        </div>
      ))}
      {v === 'denetim' && (au || []).map((a) => (
        <div className="row panel" key={a.id}><div><b>{act[a.action] || a.action}</b><small>{a.detail}</small><small>{trDate(a.createdAt)} · {a.staffName}</small></div></div>
      ))}
    </>
  );
}

// ---------- Ayarlar (yalnızca yönetici) ----------
function Settings({ staff, settings }) {
  const rewards = useCol(() => collection(db, 'rewards'), []);
  const plans = useCol(() => collection(db, 'plans'), []);
  const camps = useCol(() => collection(db, 'campaigns'), []);
  const team = useCol(() => collection(db, 'staff'), []);
  const [s, setS] = useState({ pointsPerTL: settings.pointsPerTL, birthdayGift: settings.birthdayGift, birthdayGiftTitle: settings.birthdayGiftTitle, notifBonusPoints: String(settings.notifBonusPoints ?? 100) });
  const [rw, setRw] = useState({ title: '', description: '', pointsCost: '', vipOnly: false });
  const [cp, setCp] = useState({ title: '', body: '', segment: 'herkes', until: '', push: false });
  const [np, setNp] = useState({ name: '', kind: 'vip', priceTL: '', durationDays: '30', multiplier: '1', perks: '' });
  const [email, setEmail] = useState(''); const [role, setRole] = useState('kasiyer');
  const [msg, setMsg] = useState(''); const [ok, setOk] = useState('');
  const [sub, setSubRaw] = useState(() => { try { return sessionStorage.getItem('mc_ayar_sub') || 'genel'; } catch { return 'genel'; } });
  const setSub = (k) => { setMsg(''); setOk(''); setSubRaw(k); try { sessionStorage.setItem('mc_ayar_sub', k); } catch {} };
  const w = async (fn, done, log) => {
    setMsg(''); setOk('');
    try { await fn(); const b = writeBatch(db); audit(b, staff, log[0], log[1]); await b.commit(); setOk(done); } catch (e) { setMsg(errText(e)); }
  };

  const saveSettings = (e) => { e.preventDefault(); const p = Number(String(s.pointsPerTL).replace(',', '.'));
    const nb = Math.floor(Number(String(s.notifBonusPoints).replace(',', '.')));
    if (!Number.isFinite(nb) || nb < 0 || nb > 5000) return setMsg('Bildirim bonusu 0 ile 5000 arasında olmalı (0 = kapalı).');
    if (!(p > 0 && p <= 10)) return setMsg('Puan oranı 0 ile 10 arasında olmalı.');
    w(() => setDoc(doc(db, 'settings', 'main'), { ...s, pointsPerTL: p, notifBonusPoints: nb }, { merge: true }), 'Ayarlar kaydedildi.', ['ayar', `1 ₺ = ${p} puan`]); };
  const seed = () => w(async () => {
    const b = writeBatch(db);
    Object.entries(SEED).forEach(([col, arr]) => arr.forEach((x) => b.set(doc(collection(db, col)), { ...x, createdAt: serverTimestamp() })));
    b.set(doc(db, 'settings', 'main'), { pointsPerTL: settings.pointsPerTL, birthdayGift: true, birthdayGiftTitle: settings.birthdayGiftTitle }, { merge: true });
    await b.commit();
  }, 'Örnek ödüller, paketler ve kampanyalar yüklendi.', ['varsayilan', 'Örnek veriler']);
  const addReward = (e) => { e.preventDefault(); const c = parseInt(rw.pointsCost, 10);
    if (!rw.title.trim() || !(c > 0)) return setMsg('Ödül adı ve puan değeri gerekli.');
    w(async () => { await addDoc(collection(db, 'rewards'), { title: rw.title.trim(), description: rw.description.trim(), pointsCost: c, vipOnly: rw.vipOnly, active: true, createdAt: serverTimestamp() }); setRw({ title: '', description: '', pointsCost: '', vipOnly: false }); }, 'Ödül eklendi.', ['ayar', `Ödül: ${rw.title}`]); };
  const addCamp = (e) => { e.preventDefault();
    if (!cp.title.trim() || !cp.body.trim()) return setMsg('Başlık ve açıklama gerekli.');
    w(async () => { await addDoc(collection(db, 'campaigns'), { title: cp.title.trim(), body: cp.body.trim(), segment: cp.segment, active: true, until: cp.until ? Timestamp.fromDate(new Date(cp.until + 'T23:59:59')) : null, createdAt: serverTimestamp() }); if (cp.push) await queuePush(staff, { title: cp.title, body: cp.body, target: cp.segment === 'vip' ? 'vip' : 'herkes' }); setCp({ title: '', body: '', segment: 'herkes', until: '', push: false }); }, 'Kampanya yayınlandı.', ['ayar', `Kampanya: ${cp.title}`]); };
  const addPlan = (e) => { e.preventDefault();
    const price = Number(String(np.priceTL).replace(',', '.')); const days = parseInt(np.durationDays, 10); const m = Number(String(np.multiplier).replace(',', '.'));
    if (!np.name.trim() || !(price >= 0) || np.priceTL === '' || !(days > 0)) return setMsg('Paket adı, fiyat ve gün sayısı gerekli.');
    if (!(m >= 1 && m <= 2)) return setMsg('Puan çarpanı 1 ile 2 arasında olmalı.');
    w(async () => { await addDoc(collection(db, 'plans'), { name: np.name.trim(), kind: np.kind, priceTL: price, durationDays: days, multiplier: m, perks: np.perks.split('\n').map((x) => x.trim()).filter(Boolean), active: true, order: (plans || []).length + 1, createdAt: serverTimestamp() }); setNp({ name: '', kind: 'vip', priceTL: '', durationDays: '30', multiplier: '1', perks: '' }); }, 'Paket eklendi.', ['ayar', `Paket eklendi: ${np.name}`]); };
  const toggle = (col, x, label) => w(() => updateDoc(doc(db, col, x.id), { active: !x.active }), 'Güncellendi.', ['ayar', `${label}: ${x.title || x.name} → ${x.active ? 'pasif' : 'aktif'}`]);
  const addStaff = (e) => { e.preventDefault(); setMsg(''); setOk('');
    getDocs(query(collection(db, 'customers'), where('email', '==', email.trim().toLowerCase()), limit(1))).then((r) => {
      if (r.empty) return setMsg('Bu e-postayla kayıtlı üye yok. Kişi önce uygulamadan üye olmalı.');
      const u = r.docs[0];
      return w(() => setDoc(doc(db, 'staff', u.id), { name: u.data().name, email: u.data().email, role: role === 'yonetici' || role === 'mudur' ? 'manager' : role === 'sahip' ? 'owner' : role === 'mutfak' ? 'kitchen' : role === 'garson' ? 'waiter' : role === 'barista' ? 'barista' : role === 'asci' ? 'cook' : 'cashier', active: true, createdAt: serverTimestamp() }), 'Personel eklendi.', ['personel', `${u.data().email} → ${role}`]).then(() => setEmail(''));
    }).catch((er) => setMsg(errText(er))); };

  return (
    <>
      <h1 className="page">Ayarlar</h1>
      <div className="seg seg-sm seg-scroll" role="tablist">
        {[['genel', 'Genel'], ['odul', 'Ödül & Paket'], ['kampanya', 'Kampanya']].map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={sub === k} className={sub === k ? 'on' : ''} onClick={() => setSub(k)}>{l}</button>
        ))}
      </div>
      <Notice kind="err">{msg}</Notice><Notice kind="ok">{ok}</Notice>

      {sub === 'genel' && <>
      <form className="panel" onSubmit={saveSettings}>
        <h2>Puan ve doğum günü</h2>
        <label className="field">Bildirimleri açana bir kereye mahsus bonus puan (0 = kapalı)<input inputMode="numeric" value={s.notifBonusPoints} onChange={(e) => setS({ ...s, notifBonusPoints: e.target.value })} /></label>
        <label className="field">1 ₺ harcama kaç puan?<input inputMode="decimal" value={s.pointsPerTL} onChange={(e) => setS({ ...s, pointsPerTL: e.target.value })} /></label>
        <label className="check"><input type="checkbox" checked={s.birthdayGift} onChange={(e) => setS({ ...s, birthdayGift: e.target.checked })} /><span>Doğum günü hediyesi açık</span></label>
        <label className="field">Hediye metni<input value={s.birthdayGiftTitle} onChange={(e) => setS({ ...s, birthdayGiftTitle: e.target.value })} /></label>
        <button className="btn">Kaydet</button>
      </form>

      {rewards && rewards.length === 0 && (
        <section className="panel"><h2>İlk kurulum</h2><p>Henüz ödül tanımlı değil. Örnek ödül, paket ve kampanyaları tek dokunuşla yükleyebilirsiniz; sonra düzenleyebilirsiniz.</p>
          <button className="btn" onClick={seed}>Örnek verileri yükle</button></section>
      )}
      </>}

      {sub === 'odul' && <>
      <section className="panel"><h2>Ödüller</h2>
        {(rewards || []).slice().sort((a, b) => a.pointsCost - b.pointsCost).map((r) => (
          <RewardRow key={r.id} r={r} w={w} toggle={() => toggle('rewards', r, 'Ödül')} />
        ))}
        <form onSubmit={addReward} className="inline-form">
          <input placeholder="Ödül adı" value={rw.title} onChange={(e) => setRw({ ...rw, title: e.target.value })} />
          <input placeholder="Açıklama" value={rw.description} onChange={(e) => setRw({ ...rw, description: e.target.value })} />
          <input placeholder="Puan" inputMode="numeric" value={rw.pointsCost} onChange={(e) => setRw({ ...rw, pointsCost: e.target.value })} />
          <label className="check"><input type="checkbox" checked={rw.vipOnly} onChange={(e) => setRw({ ...rw, vipOnly: e.target.checked })} /><span>Yalnızca VIP</span></label>
          <button className="btn btn-sm">Ödül ekle</button>
        </form></section>

      <section className="panel"><h2>Üyelik paketleri</h2>
        {(plans || []).map((p) => <PlanRow key={p.id} p={p} w={w} toggle={() => toggle('plans', p, 'Paket')} />)}
        <form onSubmit={addPlan} className="inline-form">
          <input placeholder="Yeni paket adı" value={np.name} onChange={(e) => setNp({ ...np, name: e.target.value })} />
          <select value={np.kind} onChange={(e) => setNp({ ...np, kind: e.target.value })}><option value="vip">VIP üyelik</option><option value="abonelik">Aylık abonelik (günlük hak)</option></select>
          <input placeholder="Fiyat (₺)" inputMode="decimal" value={np.priceTL} onChange={(e) => setNp({ ...np, priceTL: e.target.value })} />
          <input placeholder="Süre (gün)" inputMode="numeric" value={np.durationDays} onChange={(e) => setNp({ ...np, durationDays: e.target.value })} />
          <input placeholder="Puan çarpanı (1 - 2)" inputMode="decimal" value={np.multiplier} onChange={(e) => setNp({ ...np, multiplier: e.target.value })} />
          <textarea rows="3" placeholder="Her satıra bir avantaj yazın" value={np.perks} onChange={(e) => setNp({ ...np, perks: e.target.value })} />
          <button className="btn btn-sm">Paket ekle</button>
        </form>
      </section>
      </>}

      {sub === 'kampanya' && <>
      <section className="panel"><h2>Kampanyalar</h2>
        {(camps || []).map((x) => (
          <div className="row" key={x.id}><div><b>{x.title}</b><small>{x.segment === 'vip' ? 'VIP' : 'Herkes'}{x.until ? ` · ${trDay(x.until)}` : ''}</small></div>
            <div className="row-r2">
              <button className="btn btn-sm btn-ghost" onClick={() => toggle('campaigns', x, 'Kampanya')}>{x.active ? 'Yayından kaldır' : 'Yayınla'}</button>
              <button className="btn btn-sm btn-ghost" onClick={() => window.confirm(`"${x.title}" kalıcı silinsin mi?`) && w(() => deleteDoc(doc(db, 'campaigns', x.id)), 'Kampanya silindi.', ['ayar', `Kampanya silindi: ${x.title}`])}>Sil</button>
            </div></div>
        ))}
        <form onSubmit={addCamp} className="inline-form">
          <input placeholder="Başlık" value={cp.title} onChange={(e) => setCp({ ...cp, title: e.target.value })} />
          <textarea rows="2" placeholder="Açıklama" value={cp.body} onChange={(e) => setCp({ ...cp, body: e.target.value })} />
          <select value={cp.segment} onChange={(e) => setCp({ ...cp, segment: e.target.value })}><option value="herkes">Tüm üyeler</option><option value="vip">Yalnızca VIP</option></select>
          <input type="date" value={cp.until} onChange={(e) => setCp({ ...cp, until: e.target.value })} />
          <label className="check"><input type="checkbox" checked={cp.push} onChange={(e) => setCp({ ...cp, push: e.target.checked })} /><span>Bildirim de gönder</span></label>
          <button className="btn btn-sm">Kampanya yayınla</button>
        </form>
        <small>Tek bir müşteriye özel teklif için o müşterinin sayfasını açın.</small></section>
      </>}

      {sub === 'personel' && <>
      <section className="panel"><h2>Personel</h2>
        {(team || []).map((t) => (
          <div className="row" key={t.id}><div><b>{t.name}</b><small>{t.email} · {ROLE_NAME[t.role] || 'Kasiyer'}{t.active ? '' : ' · pasif'}</small></div>
            {t.id !== staff.uid && <button className="btn btn-sm btn-ghost" onClick={() => w(() => updateDoc(doc(db, 'staff', t.id), { active: !t.active }), 'Güncellendi.', ['personel', `${t.email} → ${t.active ? 'pasif' : 'aktif'}`])}>{t.active ? 'Yetkiyi kapat' : 'Yetkiyi aç'}</button>}</div>
        ))}
        <form onSubmit={addStaff} className="inline-form">
          <input type="email" placeholder="Üye olmuş kişinin e-postası" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <select value={role} onChange={(e) => setRole(e.target.value)}><option value="kasiyer">Kasiyer</option><option value="garson">Garson</option><option value="barista">Barista (yalnızca siparişleri görür)</option><option value="asci">Aşçı (yalnızca siparişleri görür)</option><option value="mutfak">Mutfak</option><option value="mudur">Müdür</option><option value="sahip">İşletme sahibi (raporları görür, ayarları yönetir)</option></select>
          <button className="btn btn-sm">Personel yap</button>
        </form>
        <small>Kişi önce uygulamadan normal üye olmalı. Yetki verdikten sonra uygulamayı yenilemesi yeterli.</small></section>
      </>}

      {sub === 'mekan' && <><TableAdmin staff={staff} /><PrinterSettings staff={staff} /></>}
      {sub === 'bakim' && <ResetPanel staff={staff} />}
    </>
  );
}

function RewardRow({ r, w, toggle }) {
  const [edit, setEdit] = useState(false);
  const [err, setErr] = useState('');
  const [f, setF] = useState({ title: r.title, description: r.description || '', pointsCost: String(r.pointsCost), vipOnly: !!r.vipOnly });
  const save = (e) => {
    e.preventDefault(); setErr('');
    const c = parseInt(f.pointsCost, 10);
    if (!f.title.trim() || !(c > 0)) return setErr('Ödül adı ve puan değeri gerekli.');
    w(() => updateDoc(doc(db, 'rewards', r.id), { title: f.title.trim(), description: f.description.trim(), pointsCost: c, vipOnly: f.vipOnly }), 'Ödül güncellendi.', ['ayar', `Ödül düzenlendi: ${f.title}`]);
    setEdit(false);
  };
  if (!edit) {
    return (
      <div className="row"><div><b>{r.title}</b><small>{num(r.pointsCost)} puan{r.vipOnly ? ' · VIP' : ''}{r.active ? '' : ' · pasif'}</small></div>
        <div className="row-r2">
          <button className="btn btn-sm btn-ghost" onClick={() => setEdit(true)}>Düzenle</button>
          <button className="btn btn-sm btn-ghost" onClick={toggle}>{r.active ? 'Pasif yap' : 'Aktif yap'}</button>
          <button className="btn btn-sm btn-ghost" onClick={() => window.confirm(`"${r.title}" kalıcı silinsin mi?`) && w(() => deleteDoc(doc(db, 'rewards', r.id)), 'Ödül silindi.', ['ayar', `Ödül silindi: ${r.title}`])}>Sil</button>
        </div></div>
    );
  }
  return (
    <form className="inline-form" onSubmit={save}>
      <input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} placeholder="Ödül adı" />
      <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Açıklama" />
      <input inputMode="numeric" value={f.pointsCost} onChange={(e) => setF({ ...f, pointsCost: e.target.value })} placeholder="Puan" />
      <label className="check"><input type="checkbox" checked={f.vipOnly} onChange={(e) => setF({ ...f, vipOnly: e.target.checked })} /><span>Yalnızca VIP</span></label>
      <Notice kind="err">{err}</Notice>
      <div className="row-r2"><button className="btn btn-sm">Kaydet</button><button type="button" className="btn btn-sm btn-ghost" onClick={() => setEdit(false)}>Vazgeç</button></div>
    </form>
  );
}

function PlanRow({ p, w, toggle }) {
  const [edit, setEdit] = useState(false);
  const [err, setErr] = useState('');
  const [f, setF] = useState({ name: p.name, priceTL: String(p.priceTL), durationDays: String(p.durationDays), multiplier: String(p.multiplier), perks: (p.perks || []).join('\n') });
  const save = (e) => {
    e.preventDefault(); setErr('');
    const price = Number(String(f.priceTL).replace(',', '.')); const days = parseInt(f.durationDays, 10); const m = Number(String(f.multiplier).replace(',', '.'));
    if (!f.name.trim() || !(price >= 0) || !(days > 0)) return setErr('Ad, fiyat ve gün sayısı gerekli.');
    if (!(m >= 1 && m <= 2)) return setErr('Puan çarpanı 1 ile 2 arasında olmalı.');
    w(() => updateDoc(doc(db, 'plans', p.id), { name: f.name.trim(), priceTL: price, durationDays: days, multiplier: m, perks: f.perks.split('\n').map((x) => x.trim()).filter(Boolean) }), 'Paket güncellendi.', ['ayar', `Paket düzenlendi: ${f.name}`]);
    setEdit(false);
  };
  if (!edit) {
    return (
      <div className="row"><div><b>{p.name}</b><small>{num(p.priceTL)} ₺ · {p.durationDays} gün · {p.multiplier}x puan{p.active ? '' : ' · pasif'}</small></div>
        <div className="row-r2">
          <button className="btn btn-sm btn-ghost" onClick={() => setEdit(true)}>Düzenle</button>
          <button className="btn btn-sm btn-ghost" onClick={toggle}>{p.active ? 'Pasif yap' : 'Aktif yap'}</button>
          <button className="btn btn-sm btn-ghost" onClick={() => window.confirm(`"${p.name}" paketi kalıcı silinsin mi? Bu paketi daha önce almış üyelerin süresi etkilenmez.`) && w(() => deleteDoc(doc(db, 'plans', p.id)), 'Paket silindi.', ['ayar', `Paket silindi: ${p.name}`])}>Sil</button>
        </div></div>
    );
  }
  return (
    <form className="inline-form" onSubmit={save}>
      <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Paket adı" />
      <input inputMode="decimal" value={f.priceTL} onChange={(e) => setF({ ...f, priceTL: e.target.value })} placeholder="Fiyat (₺)" />
      <input inputMode="numeric" value={f.durationDays} onChange={(e) => setF({ ...f, durationDays: e.target.value })} placeholder="Süre (gün)" />
      <input inputMode="decimal" value={f.multiplier} onChange={(e) => setF({ ...f, multiplier: e.target.value })} placeholder="Puan çarpanı (1 - 2)" />
      <textarea rows="3" value={f.perks} onChange={(e) => setF({ ...f, perks: e.target.value })} placeholder="Her satıra bir avantaj yazın" />
      <Notice kind="err">{err}</Notice>
      <div className="row-r2"><button className="btn btn-sm">Kaydet</button><button type="button" className="btn btn-sm btn-ghost" onClick={() => setEdit(false)}>Vazgeç</button></div>
    </form>
  );
}

// Kurye rolü kendi ekranını görür; diğerleri mevcut paneli.
export default function Staff(p) {
  return p.staff && p.staff.role === 'courier' ? <StaffCourier user={p.user} staff={p.staff} exit={p.exit} /> : <StaffMain {...p} />;
}
