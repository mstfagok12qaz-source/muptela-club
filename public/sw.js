// Müptela Club - çevrimdışı kabuk önbelleği + Firebase bildirimleri.
// Müşteri verileri (Firebase) ASLA önbelleğe alınmaz; yalnızca uygulamanın kendi dosyaları saklanır.
const CACHE = 'muptela-v5';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icons/icon-192.png'];

// Bildirimler (FCM). Ayarlar, kayıt sırasında adres üzerinden gelir.
try {
  const p = new URL(self.location.href).searchParams;
  if (p.get('apiKey')) {
    importScripts('https://www.gstatic.com/firebasejs/10.14.1/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/10.14.1/firebase-messaging-compat.js');
    firebase.initializeApp({
      apiKey: p.get('apiKey'), projectId: p.get('projectId'),
      messagingSenderId: p.get('messagingSenderId'), appId: p.get('appId'),
    });
    firebase.messaging();
  }
} catch (e) { /* bildirim yüklenemezse uygulama yine çalışır */ }

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/pos/')) return; // POS ekranı kendi güncel dosyalarını doğrudan ağdan alır
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('/index.html')));
    return;
  }
  e.respondWith(
    caches.match(req).then((hit) => {
      const net = fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      }).catch(() => hit);
      return hit || net;
    })
  );
});
