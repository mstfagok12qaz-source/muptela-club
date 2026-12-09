# Kurye sistemi (Club tabanlı) — SADECE muptela-test

Hazır olanlar (canlıya DOKUNULMADI):
- functions/kurye.js (+ kurye.test.js, 6 test geçti): kuryeAta, kuryeDurum, kuryeKonum, kuryeBildirim (FCM tetikleyici)
- src/StaffCourier.jsx: kurye ekranı (Yola çıktım / Teslim ettim, ödeme türü, ara, yol tarifi, konum)
- firestore.rules.eklenecek: kuryeSiparis ve kuryeKonum kuralları

Test projesine kurulum (sırayla):
1. functions/index.js sonuna ekle:
   Object.assign(exports, require('./kurye')({ db, onCall, HttpsError, FieldValue, staffOf, bad, onDocumentWritten: require('firebase-functions/v2/firestore').onDocumentWritten, getMessaging }));
   (kurye.js'i functions/ klasörüne kopyala; personel.js/pos.js aşama-2 dosyalarıyla birlikte)
2. firestore.rules: `firestore.rules.eklenecek` içeriğini son `}` den önce yapıştır. Ayrıca isActiveStaff listesine 'courier' ekle ki kurye cihaz kaydı (devices) yazabilsin.
3. src/Staff.jsx: mevcut `export default function Staff(` satırını `function StaffMain(` yap, dosyanın en altına ekle:
   export default function Staff(p) { return p.staff && p.staff.role === 'courier' ? <StaffCourier user={p.user} staff={p.staff} exit={p.exit} /> : <StaffMain {...p} />; }
   ve en üste: import StaffCourier from './StaffCourier.jsx';  ROLE_NAME'e courier: 'Kurye' ekle.
4. `npm run test-yayinla` (muptela-test).
Mağaza güncellemesi: Bildirim + kurye ekranı GEREKTİRMEZ (uygulama web adresinden açılıyor). Konum için Android/iOS izin metni uygulamada yoksa tek seferlik mağaza güncellemesi gerekebilir.

## Yönetim paneli = POS ekranı (Club içinde /pos/)
1. `node club-asama2/scripts/pos-kopyala.mjs`  → POS web sürümü `public/pos` içine kopyalanır, bulut bağlantısı otomatik açık gelir (anahtarlar .env'den; kimse bir şey yazmaz).
2. firebase.json → Permissions-Policy: `geolocation=()` yerine `geolocation=(self)` yapın (kurye konumu için ŞART; aksi halde tarayıcı konumu engeller).
3. src/Staff.jsx → `goGroup` içine ilk satır olarak: `if (gid === 'yon' && admin) { window.location.href = '/pos/'; return; }`  (Yönetim'e basınca POS ekranı açılır; müşteriler Club'ta kalır, QR/geçmiş siparişleri aynen görür.)
4. `npm run test-yayinla`; test adresi + `/pos/` açılır, Club kullanıcı adı/şifresiyle girilir.
Not: POS ayrı oturum açar (Club'daki oturum POS'a otomatik taşınmaz); ilk girişten sonra hatırlar.

## Mobil uygulama (Capacitor) kaldırma — SIRA SİZDE, canlı depoyu etkiler
git rm -r ios codemagic.yaml capacitor.config.json
npm uninstall @capacitor/android @capacitor/core @capacitor/ios @capacitor/push-notifications @capacitor-firebase/messaging @capacitor/cli
Kodda @capacitor içe aktarımı yok (src temiz), tarayıcı bildirimi (web push) bozulmaz.

## Menü
POS'ta (bulut modunda) kategori/ürün düzenlemesi ve resimler `menuYaz` ile Club'a yazılır; Club'taki değişiklik dakikada bir POS'a gelir. Kategori resmi POS › Ayarlar › Kategoriler › Düzenle. functions/menu.js'i index.js'e ekleyin:
Object.assign(exports, require('./menu')({ db, onCall, HttpsError, FieldValue, staffOf, bad }));
