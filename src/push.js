import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { app, db, functions } from './firebase.js';

// Bildirim bonusu (bir kereye mahsus): sunucu verir, tekrar çağrılması zararsızdır.
export const claimNotifBonus = async () => { try { return (await httpsCallable(functions, 'bildirimBonus')()).data; } catch { return null; } };

const VAPID = import.meta.env.VITE_FIREBASE_VAPID_KEY;

// Capacitor (mağaza uygulaması) içinde miyiz? Bildirimler orada yerel eklentiyle gelir.
const cap = () => (typeof window !== 'undefined' ? window.Capacitor : undefined);
export const isNative = () => { try { return !!cap()?.isNativePlatform?.(); } catch { return false; } };
const PN = () => cap()?.Plugins?.PushNotifications;
// iPhone'da FCM anahtarı (sunucumuzun kullandığı) için Firebase Messaging eklentisi kullanılır; Android'de PushNotifications.
const FM = () => (cap()?.getPlatform?.() === 'ios' ? cap()?.Plugins?.FirebaseMessaging : undefined);
const permState = (r) => (r === 'granted' ? 'granted' : r === 'denied' ? 'denied' : 'default');
const nativeToken = () => new Promise((resolve, reject) => {
  const pn = PN();
  if (!pn) return reject(new Error('push-eklentisi-yok'));
  let hs = []; let done = false;
  const fin = (fn, v) => { if (done) return; done = true; hs.forEach((h) => { try { h.remove(); } catch { /* yok say */ } }); fn(v); };
  Promise.all([
    pn.addListener('registration', (t) => fin(resolve, t.value)),
    pn.addListener('registrationError', (e) => fin(reject, new Error((e && e.error) || 'kayit-hatasi'))),
  ]).then((h) => { hs = h; if (done) hs.forEach((x) => { try { x.remove(); } catch { /* yok say */ } }); pn.register(); }).catch(reject);
  setTimeout(() => fin(reject, new Error('push-zaman-asimi')), 15000);
});

export const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true;

// 'ios-install' | 'unsupported' | 'unconfigured' | 'default' | 'granted' | 'denied'
export async function pushStatus() {
  if (isNative()) {
    try {
      const r = await (FM() || PN()).checkPermissions();
      return permState(r.receive);
    } catch { return 'unsupported'; }
  }
  if (!VAPID) return 'unconfigured';
  if (isIOS() && !isStandalone()) return 'ios-install';
  if (!('Notification' in window) || !('serviceWorker' in navigator) || !('PushManager' in window)) return 'unsupported';
  try { if (!(await isSupported())) return 'unsupported'; } catch { return 'unsupported'; }
  return Notification.permission;
}

const ready = () => Promise.race([
  navigator.serviceWorker.ready,
  new Promise((_, rej) => setTimeout(() => rej(new Error('sw-zaman-asimi')), 8000)),
]);

export async function getPushToken() {
  if (isNative()) return FM() ? (await FM().getToken()).token : nativeToken();
  const reg = await ready();
  return getToken(getMessaging(app), { vapidKey: VAPID, serviceWorkerRegistration: reg });
}

// Müşterinin dokunuşuyla çağrılmalı (tarayıcı izin penceresini ancak böyle açar).
export async function requestPush() {
  if (isNative()) {
    const r = await (FM() || PN()).requestPermissions();
    if (r.receive !== 'granted') return { ok: false, perm: permState(r.receive) };
    const token = FM() ? (await FM().getToken()).token : await nativeToken();
    return token ? { ok: true, token, perm: 'granted' } : { ok: false, perm: 'granted' };
  }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { ok: false, perm };
  const token = await getPushToken();
  return token ? { ok: true, token, perm } : { ok: false, perm };
}

export const saveDevice = (uid, token) => setDoc(doc(db, 'customers', uid, 'devices', token), {
  uid, token, platform: (isNative() && cap()?.getPlatform?.()) || (isIOS() ? 'ios' : /android/i.test(navigator.userAgent) ? 'android' : 'diger'), updatedAt: serverTimestamp(),
}, { merge: true });
