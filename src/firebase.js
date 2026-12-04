import { initializeApp } from 'firebase/app';
import {
  getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence,
} from 'firebase/auth';
import { getFirestore, initializeFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';

const cfg = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

// iPhone uygulama kabuğunda (WKWebView) Firebase'in varsayılan başlatması
// oturum kontrolünde takılabiliyor; orada uyumlu yöntemle başlatırız.
// Android ve web eskisi gibi çalışır.
const isIOSApp = (() => {
  try { return window.Capacitor?.getPlatform?.() === 'ios'; } catch { return false; }
})();

export const configured = Boolean(cfg.apiKey && cfg.projectId && cfg.appId);
export const app = configured ? initializeApp(cfg) : null;
export const auth = !configured ? null
  : isIOSApp
    ? initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, inMemoryPersistence] })
    : getAuth(app);
export const db = !configured ? null
  : isIOSApp
    ? initializeFirestore(app, { experimentalForceLongPolling: true })
    : getFirestore(app);
export const functions = configured ? getFunctions(app, 'us-central1') : null;
