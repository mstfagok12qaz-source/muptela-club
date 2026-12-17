import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import UpdateGate from './UpdateGate.jsx';
import './styles.css';

createRoot(document.getElementById('root')).render(<><UpdateGate /><App /></>);

if ('serviceWorker' in navigator && import.meta.env.PROD && !window.Capacitor?.isNativePlatform?.()) {
  const e = import.meta.env;
  // Firebase bildirim ayarları servis çalışanına adres üzerinden iletilir.
  const qs = new URLSearchParams({
    apiKey: e.VITE_FIREBASE_API_KEY || '', projectId: e.VITE_FIREBASE_PROJECT_ID || '',
    messagingSenderId: e.VITE_FIREBASE_MESSAGING_SENDER_ID || '', appId: e.VITE_FIREBASE_APP_ID || '',
  });
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js?' + qs.toString()).catch(() => {}));
}
