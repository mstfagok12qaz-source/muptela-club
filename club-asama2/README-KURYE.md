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
