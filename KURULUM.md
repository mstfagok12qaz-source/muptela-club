# Müptela Club — Kurulum ve Yayınlama Rehberi

Bu rehber kod bilmeyen biri için yazıldı. Her adımı sırayla yapın. Toplam süre yaklaşık 45–60 dakikadır.
Tüm hizmetler **ücretsizdir** (Firebase Spark planı). Kredi kartı istenmez.

---

## 1) Bilgisayarınıza Node.js kurun (bir kez)
1. https://nodejs.org adresine gidin, **LTS** yazan sürümü indirip kurun (hep "İleri" deyin).
2. Kurulumdan sonra bilgisayarı yeniden başlatmanız gerekmez ama terminal pencerelerini kapatıp yeniden açın.

> **Terminal nasıl açılır?** Windows: Başlat menüsüne "cmd" yazıp Enter. Mac: Spotlight'ta "Terminal".
> Projeyi zip'ten çıkarın, `muptela-club` klasörüne sağ tık → "Terminalde aç" (Windows 11) ya da
> terminalde `cd` yazıp klasörü pencereye sürükleyin ve Enter'a basın.

## 2) Firebase projesi oluşturun
1. https://console.firebase.google.com adresine Google hesabınızla girin.
2. **Proje ekle** → ad: `muptela-club` → Devam. "Google Analytics" seçeneğini **kapatın** → Proje oluştur.

## 3) Üyelik girişini (Authentication) açın ve ayarları alın
1. Sol menü **Build → Authentication → Başlayın → E-posta/Şifre** → ilk anahtarı açın → Kaydet.
2. Sol üstte ⚙️ (Proje ayarları) → aşağıda **Uygulamalarınız** → `</>` (Web) simgesi.
   Takma ad: `muptela-club-web` → **Uygulamayı kaydet**. ("Hosting'i de kur" kutusunu işaretlemeyin.)
3. Ekranda `firebaseConfig` adlı bir kutu çıkar. Bu değerleri kopyalayın.
4. Proje klasöründeki `.env.example` dosyasının adını `.env` yapın ve değerleri şöyle yapıştırın:

```
VITE_FIREBASE_API_KEY=apiKey değeri
VITE_FIREBASE_AUTH_DOMAIN=authDomain değeri
VITE_FIREBASE_PROJECT_ID=projectId değeri
VITE_FIREBASE_STORAGE_BUCKET=storageBucket değeri
VITE_FIREBASE_MESSAGING_SENDER_ID=messagingSenderId değeri
VITE_FIREBASE_APP_ID=appId değeri
```
(Tırnak işareti kullanmayın.)

## 4) Veritabanını (Firestore) oluşturun
1. **Build → Firestore Database → Veritabanı oluştur**.
2. Konum: **eur3 (europe)** veya **europe-west** (Avrupa'yı seçin; Türkiye'ye en yakın).
3. **Üretim modunda başlat** → Oluştur. (Güvenlik kuralları 7. adımda otomatik yüklenecek.)

## 5) Uygulamayı kendi bilgisayarınızda deneyin
Terminalde proje klasöründeyken:
```
npm install
npm run dev
```
Tarayıcıda `http://localhost:5173` adresini açın. Üye olmayı deneyin. Çalışıyorsa terminalde `Ctrl + C` ile durdurun.

## 6) Firebase komut aracını kurun ve giriş yapın
```
npm install -g firebase-tools
firebase login
firebase use --add
```
`firebase use --add` komutunda projenizi (`muptela-club`) seçin, takma ad sorarsa `default` yazın.

Ayrıca Firebase konsolunda **Build → Hosting → Başlayın** düğmesine bir kez basıp adımları geçin (siteyi etkinleştirir).

## 7) Yayınlayın
```
npm run build
firebase deploy
```
Bu komut hem uygulamayı hem de **güvenlik kurallarını** yayınlar. Sonunda şuna benzer bir adres verir:
`https://muptela-club.web.app` — işte uygulamanızın adresi bu.

> İleride bir değişiklik yaptığınızda yine `npm run build` ve `firebase deploy` yeterlidir.
> Kendi alan adınızı (ör. club.muptela.com) kullanmak için Hosting → "Özel alan adı ekle".

## 8) İlk yönetici hesabını tanımlayın (bir kez, elle)
Güvenlik gereği ilk yöneticiyi yalnızca siz, konsoldan atayabilirsiniz.
1. Yayınlanan adresten kendi e-postanızla **üye olun** (profil bilgilerini doldurun).
2. Firebase → **Authentication → Users** → kendi satırınızdaki **Kullanıcı UID** değerini kopyalayın.
3. **Firestore Database → Koleksiyon başlat** → Koleksiyon kimliği: `staff` → İleri.
   - Belge kimliği: kopyaladığınız **UID**
   - Alanlar:
     | Alan | Tür | Değer |
     |---|---|---|
     | name | string | Adınız |
     | email | string | E-postanız |
     | role | string | admin |
     | active | boolean | true |
4. Uygulamayı yenileyin: üstte **Yönetim paneli** düğmesi görünür.

## 9) İlk ayarlar (uygulama içinden)
1. Yönetim paneli → **Ayarlar → Örnek verileri yükle** (örnek ödüller, VIP/abonelik paketi, kampanyalar gelir).
2. "1 ₺ harcama kaç puan?" oranını belirleyin (varsayılan: 1 ₺ = 1 puan).
3. Ödül ve kampanyaları kendi menünüze göre düzenleyin.
4. **Paket fiyatlarını** değiştirmek için: Firestore → `plans` koleksiyonu → belgeyi açıp `priceTL`, `perks` alanlarını düzenleyin.

## 10) Kasiyer ekleme
1. Kasiyer kendi telefonundan uygulamaya **üye olur**.
2. Siz Yönetim paneli → **Ayarlar → Personel** bölümüne onun e-postasını yazıp **Kasiyer** seçersiniz.
3. Kasiyer uygulamayı yeniler, **Yönetim paneli** düğmesi çıkar. Kasiyerler raporları, ayarları ve kayıtları **göremez**; yalnızca QR okutur, puan ekler, ödül onaylar.
4. Çalışan işten ayrılırsa **Yetkiyi kapat** deyin.

---

## Günlük kullanım (kasada)
1. Müşteri **Kartım** ekranındaki QR kodu gösterir.
2. Kasiyer: **Yönetim paneli → Tara → Kamerayı aç** ve QR'ı okutur. (Kamera olmazsa üye no / telefon ile aranır.)
3. Kasa fişindeki **tutarı** ve **fiş numarasını** yazar, **Puanı ekle**'ye basar.
   Aynı fiş numarası aynı gün ikinci kez işlenemez → **çift puan engellenir**.
4. Müşteri ödül isterse (Ödüller ekranından "İste"), kasiyer müşteriyi okutunca **Onay bekleyen ödüller**de görür ve **Onayla**'ya basar; puan o anda düşer.
5. Yönetici sonda **Raporlar** ve **Kayıtlar** ekranlarına bakar.

## Telefona kurulum (müşteriler için)
**iPhone (Safari ile açın — Chrome olmaz):**
1. Adresi **Safari**'de açın.
2. Alttaki **Paylaş** simgesine (kareden yukarı ok) dokunun.
3. Aşağı kaydırıp **Ana Ekrana Ekle** → **Ekle**.
4. Ana ekranda "Müptela" simgesi belirir; uygulama gibi tam ekran açılır.

**Android (Chrome):**
1. Adresi Chrome'da açın. Altta çıkan **"Müptela Club'ı telefonunuza ekleyin → Ekle"** bandına dokunun.
2. Bant çıkmazsa sağ üst **⋮ menü → Uygulamayı yükle** (veya "Ana ekrana ekle").

**İpucu:** Adresi QR kod olarak basıp kasaya ve masalara koyun; müşteriler kameralarıyla okutup açar. (Örn. qr-code-generator sitelerinden ücretsiz oluşturabilirsiniz.)

---

## KVKK kontrol listesi (yayından ÖNCE yapın)
- [ ] `src/Auth.jsx` içindeki **Aydınlatma Metni bir şablondur.** `[...]` köşeli parantezli yerleri doldurun ve metni bir avukata / KVKK danışmanına onaylatın.
- [ ] **Yurt dışı aktarım:** Firebase/Google sunucuları yurt dışıdır. Güncel KVKK düzenlemesine uygun dayanak (açık rıza / standart sözleşme) konusunda danışmanınıza sorun.
- [ ] **Ticari ileti:** SMS/e-posta/bildirimle kampanya göndermeden önce İYS (İleti Yönetim Sistemi) kaydı ve izinleri gerekir. Uygulamadaki "ticari ileti izni" kutusu isteğe bağlıdır ve varsayılan olarak **kapalıdır**.
- [ ] **VERBİS** (Veri Sorumluları Sicili) kayıt yükümlülüğünüz olup olmadığını kontrol edin.
- [ ] Personelinize kişisel veri gizlilik taahhüdü imzalatın; kasiyer yetkisini yalnızca gerekenlere verin.
- [ ] Veri ihlali olursa Kurul'a **72 saat** içinde bildirim yükümlülüğü vardır; sorumlu kişiyi belirleyin.
- [ ] Uygulama müşteriye **verilerini indirme** ve **hesabını silme** imkânı verir (Profil sayfası). Mali kayıt saklama süreleri için muhasebecinize danışın.
- [ ] Yönetici/kasiyer hesaplarında güçlü şifre kullanın, şifreleri paylaşmayın.

## Güvenlik özeti (neler yapıldı)
- Şifreler Firebase Authentication'da saklanır; uygulama ve sizin sunucunuz şifreyi görmez.
- Müşteri **kendi puanını değiştiremez**; puan yalnızca personel tarafından ve bir işlem kaydıyla birlikte değişebilir (kurallar sunucuda zorlanır).
- İşlem kayıtları ve denetim kayıtları **silinemez / değiştirilemez**.
- Kasiyer ile yönetici yetkileri ayrıdır; üyelik, ödül, kampanya ve personel yönetimi yalnızca yöneticidedir.
- Her personel işlemi denetim kaydına (kim, ne zaman, ne yaptı) yazılır.

## Bilmeniz gereken sınırlar (ilk sürüm)
- **Ödeme alınmaz.** VIP/abonelik ücreti kasada tahsil edilir, yönetici paketi tanımlar. (Online ödeme için iyzico/PayTR gibi bir ödeme sağlayıcı ve sunucu tarafı gerekir; bir sonraki sürümde eklenebilir.)
- Karekod müşteriye ait sabit bir koddur. Ekran görüntüsü paylaşılırsa başkası **o müşteriye puan ekletebilir** ama puan çekemez; ödül için ayrıca müşterinin uygulamadan talebi gerekir.
- **Push bildirimi yok** (iPhone'da kısıtlıdır); kampanyalar uygulama açılınca görünür.
- Ücretsiz kota (günlük ~50.000 okuma, 20.000 yazma) küçük/orta bir kafe için fazlasıyla yeterlidir. Müşteri sayınız binleri aşarsa Firebase konsolunda **Kullanım** sekmesine bakın.
- Spark planında otomatik yedekleme yoktur. Önemli dönemlerde Firestore → "İçe/Dışa aktar" için Blaze planı gerekir; alternatif olarak raporları düzenli kaydedin.
- Fiş numarası kasiyer tarafından elle girilir. Kasa yazılımı (POS) ile otomatik bağlantı yoktur.
- İsteğe bağlı sertleştirme: Firebase **App Check** ve Authentication'da e-posta doğrulama zorunluluğu (ileri düzey).
