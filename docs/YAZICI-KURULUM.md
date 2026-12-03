# Yazıcı otomasyonu — kurulum (Sürüm 2)

**Nasıl çalışır?** Sipariş geldiğinde sistem fişi hazırlar ve bir "kuyruğa" koyar. Kasa bilgisayarında çalışan küçük bir program (**yazıcı köprüsü**) kuyruğu izler ve fişi kafe ağındaki yazıcılara gönderir. Yazıcılar internete açılmaz. RestoMenu'nün kendi yazdırmasına dokunulmaz; ikisi aynı yazıcıyı sırayla kullanır.

> Önemli: Bu fişler **mali belge değildir** (bilgi/operasyon fişi). Yazıcı bağlantısı kesilirse işler kuyrukta bekler, kaybolmaz.

## A. Bir kerelik hazırlık (yaklaşık 20 dakika)

1. **Yeni sürümü yayınlayın** (fonksiyonlar ve güvenlik kuralları dahil): önce test projesinde deneyin, sonra `npm run canli-yayinla`.
2. **Yazıcıların IP adreslerini bulun.** İki yol var:
   - Yazıcının kendi test çıktısı: yazıcı kapalıyken FEED düğmesine basılı tutup açın; çıkan kâğıtta "IP Address" yazar.
   - Ya da kasa bilgisayarında `print-bridge` klasöründeki `yazici-bul.js` dosyasını çalıştırın: klasörde terminali açıp `node yazici-bul.js` yazın. 9100 portu açık cihazları listeler.
   Kasa yazıcısı ve mutfak yazıcısının IP'lerini not edin (örn. 192.168.1.50 ve 192.168.1.51).
   Not: Yazıcılar otomatik IP (DHCP) alıyorsa IP zamanla değişebilir. Modem ayarlarından yazıcılara **sabit IP** ayırtmanız önerilir.
3. **Hizmet hesabı anahtarını indirin** (köprünün Firebase ile konuşması için):
   Firebase Konsolu → Proje ayarları (dişli) → **Hizmet hesapları** → **Yeni özel anahtar oluştur** → indirilen dosyayı `serviceAccount.json` adıyla `print-bridge` klasörüne koyun.
   Bu dosya tam yetkilidir: **kimseyle paylaşmayın, sohbete yapıştırmayın, e-postayla göndermeyin.** Yalnızca kasa bilgisayarında dursun.

## B. Kasa bilgisayarına kurulum

1. `print-bridge` klasörünü kasa bilgisayarına kopyalayın (örn. `C:\muptela-kopru`). Bilgisayarda Node.js yüklü olmalı (zaten kurduğunuz).
2. `.env.example` dosyasını kopyalayıp adını `.env` yapın. İçindeki `STATION_ID=kasa-pc` satırı bu bilgisayarın adıdır; isterseniz değiştirin.
3. `BASLAT.bat` dosyasına çift tıklayın. İlk seferde gerekli paketleri kendisi kurar, sonra "Müptela yazıcı köprüsü başladı" yazar. **Pencereyi kapatmayın** (küçültebilirsiniz).
4. Bilgisayar açıldığında kendiliğinden başlasın: `BASLAT.bat` dosyasının kısayolunu `Win + R` → `shell:startup` klasörüne koyun.

## C. Yönetici panelinde ayarlar

Yönetici panelinde **Ayarlar** sekmesinin altında **Yazıcı ayarları** bölümü vardır.

1. Her iki yazıcı için IP adresini girin, port **9100**, genişlik 80 mm kâğıtta **42** (bazı modellerde 48).
2. **Yetkili istasyon** alanına `.env` dosyasındaki `STATION_ID` ile aynı adı yazın (örn. `kasa-pc`). Baskıyı yalnızca bu adlı bilgisayar yapar; başka bir yerde yanlışlıkla ikinci köprü açılırsa çift fiş çıkmaz.
3. **Kaydedin.** Bir dakika içinde "Yazıcı köprüsü: **Bağlı**" yazmalı.
4. Her yazıcı için **Test fişi bas**'a basın. Çıktıda Türkçe karakterleri kontrol edin (`ç ğ ı İ ö ş ü`).
   - Karakterler bozuksa `.env` içinde `CODEPAGE=` değerini değiştirin (13, 18, 19 ya da 32 deneyin) ve `BASLAT.bat`'ı kapatıp yeniden açın. Hiçbiri olmazsa `CHARSET=ascii` yazın (ç→c gibi sadeleştirir).
5. Test başarılı olunca yazıcı satırında "Test: başarılı" görünür.

## D. Üç yazdırma modu

| Mod | Ne yapar |
|---|---|
| Elle yazdırma | Siparişteki **Fiş yazdır** düğmesine basılınca kasa + mutfak fişi çıkar. |
| **Onaydan sonra otomatik** (varsayılan) | Kasiyer **Onayla**'ya basınca iki fiş de kendiliğinden çıkar. |
| Sipariş gelir gelmez otomatik | Sipariş düşer düşmez çıkar. İki yazıcının da testi başarılı olmadan **açılamaz**. Başlangıçta kapalı tutmanızı öneririz. |

- **Mutfak fişi:** sipariş no, kanal, saat, ürün ve adetler, not. Adres, telefon ve fiyat yoktur.
- **Kasa fişi:** müşteri, telefon, adres (paket), ürünler, paket ücreti (yalnızca paket serviste), toplam, ödeme durumu.
- **Tekrar baskı:** daha önce basılmış siparişe tekrar **Fiş yazdır** denirse fişin başına "*** TEKRAR BASKI ***" yazılır.
- **İptal:** basılmış bir sipariş iptal edilirse "*** İPTAL EDİLDİ ***" fişi çıkar.
- Aynı sipariş otomatik olarak iki kez basılmaz; sayfa yenilemek baskı oluşturmaz.
- Bir iş 6 saat içinde basılamazsa "Süresi doldu" olur (günler sonra eski fiş çıkmasın diye). Panelde **Yeniden dene** ile tekrar sıraya alınır.
- Yazıcı kapalıysa köprü 5 kez dener; sonra iş "BASILAMADI" olur ve panelde görünür.

## E. Dürüst sınırlar

- Köprü yazıcıya veriyi gönderdiğinde işi "Yazıcıya gönderildi" olarak işaretler. Bu ucuz yazıcılar fiziksel basımı (kâğıt bitti, kapak açık) geri bildirmez; panelde bu yüzden "gönderildi" yazılır, "basıldı" yazılmaz.
- Köprü bilgisayarı kapalı/uyku modundaysa fişler çıkmaz, sipariş ekranı çalışmaya devam eder. Elle yazdırma (tarayıcıdan) yedek olarak durur.
- Yazıcılar ağda başka cihazlarla yalnızca aynı anda bir bağlantı kabul edebilir; RestoMenu ile aynı saniyede basılırsa biri kısa süre bekler (köprü tekrar dener).
- Bu sistemi gerçek yazıcılarla ben deneyemedim. İlk kullanımda mutlaka test fişi ve 3–4 deneme siparişi yapın.

## F. Garson (masa) siparişi ve ödeme fişi (güncelleme 11)

- **Garson masa siparişi** yazıcı modundan bağımsız olarak, gönderildiği anda **mutfak yazıcısından** fiyatsız fiş olarak çıkar. Kasa yazıcısından çıkmaz.
- **Ödeme alınınca** (nakit veya POS) kasa yazıcısından **"ÖDEME ALINDI"** fişi çıkar. Bu, her kanal için geçerlidir.
- **Masa değişince** mutfağa "MASA DEĞİŞTİ", **iptalde** "İPTAL EDİLDİ" fişi gider.
- Bunların çalışması için ilgili yazıcının Ayarlar'da açık olması ve köprünün (BASLAT.bat) çalışıyor olması gerekir.
