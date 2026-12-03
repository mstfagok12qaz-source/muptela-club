# Bildirimleri Kurma Rehberi

Bildirimler iki parçadır:
- **Telefonda gösterme** (Android + iPhone): ücretsiz, Firebase Hosting planında çalışır.
- **Sunucudan gönderme**: Yönetim paneli → Bildirim sekmesi ve otomatik puan bildirimleri. Bunun için Firebase'in **Blaze (kullandıkça öde)** planı gerekir. Kredi kartı tanımlanır ama bir kafenin kullanımı ücretsiz kotanın çok altında kalır; bildirim göndermenin kendisi ücretsizdir.

## 1) Web push anahtarını alın (ücretsiz)
1. Firebase konsolu → sol üstte ⚙️ **Proje ayarları** → **Cloud Messaging** sekmesi.
2. Aşağıda **Web yapılandırması / Web configuration** bölümünde **Web Push sertifikaları** altında **Anahtar çifti oluştur / Generate key pair**'e basın.
3. Çıkan uzun anahtarı kopyalayın.
4. Projedeki `.env` dosyasını açın (`notepad .env`) ve en alta ekleyin (boşluk ve tırnak olmadan):
   ```
   VITE_FIREBASE_VAPID_KEY=kopyaladığınız-uzun-anahtar
   ```
5. Kaydedin.

> Bu anahtar yazılmazsa uygulama bildirim istemeyi kapatır ve üyelik bildirim izni olmadan da oluşturulur.

## 2) Uygulamayı ve kuralları yayınlayın
Eski `npm run build` + `firebase deploy` yerine artık tek komut:
```
npm run yayinla
```
(Hosting ve güvenlik kurallarını yükler.)

## 3) Gönderim sunucusunu kurun (Blaze gerekir)
1. Firebase konsolu → sol altta **Spark / Ücretsiz** yazısına tıklayın → **Yükselt / Upgrade** → **Blaze**. Ödeme hesabı ekleyin.
2. **Bütçe uyarısı koyun** (beklenmedik harcamaya karşı): konsolda Blaze ekranındaki **Bütçe belirle** bağlantısı ya da console.cloud.google.com → Faturalandırma → Bütçeler ve uyarılar → örneğin **5 $** (≈ 200 ₺) uyarısı.
3. Terminalde:
   ```
   npm run bildirim-yayinla
   ```
   Sorulara **Y / Evet** deyin (gerekli servisleri açar). Hata "yetki / permission / eventarc" benzeri bir şey derse **5 dakika bekleyip komutu tekrar çalıştırın**; ilk kurulumda bu normaldir.

Blaze'e geçmezseniz uygulama ve üyelik normal çalışır, yalnızca panelden gönderilen bildirimler "Sırada…" olarak bekler.

## 4) Deneme
1. Android'de Chrome'dan yayın adresini açıp giriş yapın → **Bildirimleri aç**'a dokunun, izin verin.
2. Yönetim paneli → **Bildirim** → başlık ve mesaj yazıp gönderin. Birkaç saniyede telefona düşer.
3. Kasada bir müşteriye puan ekleyin: müşteriye "Puanınız eklendi" bildirimi otomatik gider.
4. iPhone'da önce Safari → Paylaş → **Ana Ekrana Ekle**, sonra ana ekran simgesinden açıp giriş yapın ve **Bildirimleri aç**'a dokunun.

## Bilmeniz gerekenler
- **iPhone:** Bildirim yalnızca uygulama Ana Ekrana eklenmişse ve iOS 16.4 veya üzeriyse çalışır. iPhone'da Safari'den eklenen uygulama, tarayıcıdaki oturumu paylaşmaz; müşteri ana ekran uygulamasında yeniden giriş yapar.
- **Zorunlu izin:** Yeni üyelik, bildirim izni verilmeden tamamlanamaz (Ayarlar → "Üye olurken bildirim izni zorunlu" ile kapatılabilir). Müşteri sonradan telefon ayarlarından izni kapatabilir; bunu engellemek mümkün değildir.
- **Mevcut üyeler** zorunlu tutulmaz; Kartım ekranında "Bildirimleri açın" kartı görürler.
- **Kampanya bildirimleri** yalnızca "kampanya iletisi izni" kutusunu işaretleyen üyelere gider. Puan ve ödül bildirimleri (işlem bildirimi) tüm üyelere gider. Ticari ileti kuralları ve İYS için KVKK danışmanınıza danışın.
- Panelde "Bildirimi açık üye" ile "Kampanya iletisi izni veren üye" sayıları ayrı gösterilir.
