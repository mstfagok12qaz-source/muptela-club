import { addDoc, collection, doc, serverTimestamp } from 'firebase/firestore';
import { db } from './firebase.js';

export const KVKK_VERSION = '2026-11';
export const QR_PREFIX = 'MUPTELA:';
// Mağaza uygulamasında mı çalışıyoruz? (iOS/Android Capacitor ya da Google Play'den kurulan Android uygulaması)
// Mağaza kuralları gereği orada paket fiyatı gösterilmez; ödeme kafede yapılır.
export const isStoreApp = () => {
  try {
    const p = window.Capacitor?.getPlatform?.();
    if (p === 'ios' || p === 'android') return true;
    // Google Play (TWA) açılışında referrer 'android-app://...' olur; ilk açılışta işaretleyip hatırlarız.
    if (document.referrer && document.referrer.startsWith('android-app://')) localStorage.setItem('mc_store_app', '1');
    return localStorage.getItem('mc_store_app') === '1';
  } catch { return false; }
};

export const DEFAULT_SETTINGS = {
  businessName: 'Müptela Consept Cafe',
  pointsPerTL: 1,
  birthdayGift: true,
  birthdayGiftTitle: 'Doğum günü hediyesi: ikram tatlı ve kahve',
  requirePush: false,
  notifBonusPoints: 100, // bildirimleri açan üyeye bir kereye mahsus bonus puan (0 = kapalı)
};

export const SEED = {
  rewards: [
    { title: 'Filtre kahve ikramı', description: 'Dilediğiniz boy bir filtre kahve.', pointsCost: 100, vipOnly: false, active: true },
    { title: 'Ev yapımı tatlı ikramı', description: 'Günün tatlısından bir porsiyon.', pointsCost: 180, vipOnly: false, active: true },
    { title: 'Bohem çay servisi', description: 'İki kişilik demlik çay ve atıştırmalık.', pointsCost: 250, vipOnly: false, active: true },
    { title: 'Kahve çekirdeği paketi', description: 'Müptela harmanından 250 gr paket.', pointsCost: 400, vipOnly: true, active: true },
  ],
  plans: [
    { name: 'Müptela VIP', kind: 'vip', priceTL: 299, durationDays: 30, multiplier: 1.5, active: true, order: 1,
      perks: ['Her alışverişte 1,5 kat puan', 'VIP\'e özel ödüller', 'VIP kampanyalar ve sürpriz ikramlar'] },
    { name: 'Aylık kahve aboneliği', kind: 'abonelik', priceTL: 899, durationDays: 30, multiplier: 1, active: true, order: 2,
      perks: ['Ay boyunca her gün 1 filtre kahve', 'Kasada QR kodunuzu okutmanız yeterli'] },
  ],
  campaigns: [
    { title: 'Hafta içi tatlı keyfi', body: 'Pazartesi–Perşembe kahvenin yanına tatlıda %15 indirim.', segment: 'herkes', active: true, until: null },
    { title: 'VIP sabah ayrıcalığı', body: 'VIP üyelere hafta sonu kahvaltıda ikram çay.', segment: 'vip', active: true, until: null },
  ],
};

export const trDate = (ts, opts) => {
  const d = ts?.toDate ? ts.toDate() : ts instanceof Date ? ts : null;
  return d ? d.toLocaleString('tr-TR', opts || { day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';
};
export const trDay = (ts) => trDate(ts, { day: '2-digit', month: 'long', year: 'numeric' });
export const tl = (kurus) => ((kurus || 0) / 100).toLocaleString('tr-TR', { style: 'currency', currency: 'TRY' });
export const num = (n) => (n || 0).toLocaleString('tr-TR');
export const ms = (ts) => (ts?.toMillis ? ts.toMillis() : Date.now());

// İstanbul saatine göre YYYY-MM-DD
export const todayKey = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
export const normReceipt = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

export const isVip = (c) => {
  const u = c?.membership?.until?.toDate?.();
  return !!u && u > new Date();
};
export const multiplier = (c) => (isVip(c) ? c.membership.multiplier || 1 : 1);
export const calcPoints = (amountKurus, settings, c) =>
  Math.floor((amountKurus * (settings.pointsPerTL || 1) * multiplier(c)) / 100 + 1e-9);

export const makeMemberNo = () => {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = new Uint32Array(6);
  crypto.getRandomValues(r);
  return 'MC-' + Array.from(r, (n) => abc[n % abc.length]).join('');
};

export const normPhone = (s) => String(s || '').replace(/[\s()-]/g, '');
export const validPhone = (s) => /^05\d{9}$/.test(normPhone(s));
export const parseTL = (s) => {
  const v = parseFloat(String(s).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(v) ? Math.round(v * 100) : NaN;
};

export const birthdayNow = (c) => !!c?.birthMonth && c.birthMonth === new Date().getUTCMonth() + 1;

// Denetim kaydı: bir toplu işleme (batch) eklenir, böylece işlemle birlikte yazılır.
export const audit = (batch, staff, action, detail, targetId = '') =>
  batch.set(doc(collection(db, 'auditLogs')), {
    action, detail, targetId,
    staffId: staff.uid, staffName: staff.name, createdAt: serverTimestamp(),
  });

export const errText = (e) => {
  const c = e?.code || '';
  const map = {
    'auth/invalid-credential': 'E-posta veya şifre hatalı.',
    'auth/wrong-password': 'E-posta veya şifre hatalı.',
    'auth/user-not-found': 'E-posta veya şifre hatalı.',
    'auth/invalid-email': 'E-posta adresi geçersiz.',
    'auth/email-already-in-use': 'Bu e-posta ile zaten bir üyelik var. Giriş yapmayı deneyin.',
    'auth/weak-password': 'Şifre en az 8 karakter olmalı.',
    'auth/too-many-requests': 'Çok fazla deneme yapıldı. Biraz bekleyip tekrar deneyin.',
    'auth/network-request-failed': 'İnternet bağlantınızı kontrol edin.',
    'auth/requires-recent-login': 'Güvenlik için çıkış yapıp yeniden giriş yaptıktan sonra tekrar deneyin.',
    'permission-denied': 'Bu işlem için yetkiniz yok ya da işlem daha önce yapılmış.',
    unavailable: 'Sunucuya ulaşılamıyor. İnternet bağlantınızı kontrol edin.',
  };
  return map[c] || 'Bir sorun oluştu. Lütfen tekrar deneyin.';
};

// Bildirim sırasına ekler; gönderimi sunucu (Cloud Functions) yapar.
export const queuePush = (staff, { title, body, target = 'herkes', targetUid = null }) => {
  const d = {
    title: String(title).trim().slice(0, 60), body: String(body).trim().slice(0, 200), target,
    status: 'bekliyor', staffId: staff.uid, staffName: staff.name, createdAt: serverTimestamp(),
  };
  if (target === 'uye') d.targetUid = targetUid;
  return addDoc(collection(db, 'pushQueue'), d);
};


// Mahalle eşleştirme (yazım hatasına toleranslı): büyük/küçük harf, Türkçe karakter (ı/i, ş/s, ğ/g, ü/u, ö/o, ç/c),
// "Mahallesi / Mah." eki, çift harf, ünlü eksikliği ve 1-2 harflik yazım hatası kabul edilir.
const fold = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[âàá]/g, 'a').replace(/[îí]/g, 'i').replace(/[ûú]/g, 'u')
  .replace(/\b(mahallesi|mahalle|mahalesi|mah|mh)\b\.?/g, ' ').replace(/[^a-z0-9]/g, '').replace(/(.)\1+/g, '$1');
const skel = (t) => t.slice(0, 1) + t.slice(1).replace(/[aeiou]/g, '');
const lev = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
// Girilen mahalleye en yakın hizmet bölgesinin kayıtlı adını döndürür; yoksa null.
export function matchZone(zones, input) {
  const t = fold(input);
  if (t.length < 2) return null;
  let best = null; let bestD = 99;
  for (const z of zones || []) {
    const zt = fold(z);
    if (!zt) continue;
    if (zt === t) return z;
    const d = lev(t, zt);
    const lim = zt.length >= 9 ? 2 : zt.length >= 5 ? 1 : 0;
    const near = d <= lim || skel(t) === skel(zt);
    if (near && d < bestD) { best = z; bestD = d; }
  }
  return best;
}
