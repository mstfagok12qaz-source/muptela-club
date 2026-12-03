# Test projesi kurulumu (canlıyı bozmadan denemek için)

Test projesi, canlı sisteminizin ayrı bir kopyasıdır: ayrı üyeler, ayrı veri. Canlı müşterilere hiçbir etkisi olmaz.

1. https://console.firebase.google.com → **Proje ekle** → ad: `muptela-test` (Analytics kapalı).
2. **Authentication** → E-posta/Şifre aç. **Firestore Database** → oluştur (canlıyla aynı konum, üretim modu). **Hosting** → Başlayın.
3. Sol altta **Blaze** planına geçin (sunucu fonksiyonları için; kullanım ücretsiz kota içinde kalır). Bütçe uyarısı koyun.
4. Proje ayarları → Uygulamalar → Web (`</>`) → `muptela-test-web` kaydedin → `firebaseConfig` değerlerini kopyalayın.
5. Proje klasöründe **`.env.test`** adlı dosya oluşturun (`.env` ile aynı biçim, test projesinin değerleriyle). VAPID anahtarı için test projesinde Cloud Messaging → Web Push sertifikası oluşturup `VITE_FIREBASE_VAPID_KEY` olarak ekleyin.
6. Terminalde (proje klasöründe), test projesini takma adla bağlayın (gerçek proje kimliğini yazın, konsolda Proje ayarları'nda görünür):
   ```
   firebase use --add
   ```
   Test projesini seçin, takma ad olarak `test` yazın. Sonra canlı için `default` takma adının hâlâ canlı projeyi (`muptela-clup`) gösterdiğini kontrol edin: `firebase use`.
   Not: kodda `--project test` ve `--project default` kullanılır, o yüzden iki takma ad da olmalı.
7. Test projesine yayınlayın:
   ```
   npm run test-yayinla
   ```
8. Test adresi `https://<test-proje-kimliği>.web.app`. Orada üye olun, Firestore'da `staff` koleksiyonuna kendinize yönetici belgesi ekleyin (KURULUM.md 8. adım), sonra Menü + Çalışma saatleri'ni doldurup `docs/TEST-KONTROL-LISTESI.md` maddelerini deneyin.

Test bitince canlıya `npm run canli-yayinla` ile geçin.
