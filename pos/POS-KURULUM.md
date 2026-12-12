# Müptela POS — Kurulum ve Kullanım Rehberi

## 1) Kurulum dosyasını alma (bir kez)
0. Proje klasöründe `pos\pos-build.yml` dosyasını `.github\workflows\` klasörüne kopyalayın (klasör yoksa oluşturun). Komut: `mkdir .github\workflows` sonra `copy pos\pos-build.yml .github\workflows\pos-build.yml`
1. Terminalde: `git add .` → `git commit -m "Muptela POS"` → `git push`
2. GitHub'da projenin **Actions** sekmesine girin → "Müptela POS - Windows kurulum dosyası" çalışmasının bitmesini bekleyin (yaklaşık 5 dk, yeşil tik).
3. Çalışmanın içinde en altta **Artifacts** bölümünden `Muptela-POS-Kurulum` dosyasını indirin, zip'i açın → `Muptela-POS-Kurulum-0.7.2.exe`.
   (Not: `pos` klasörü değişince iOS derlemesi de otomatik tetiklenebilir; zararsızdır.)

## 2) Kasa bilgisayarına kurma
1. `.exe` dosyasını kasa bilgisayarına kopyalayın (USB / e-posta) ve çift tıklayın.
2. Windows "bilinmeyen yayıncı" uyarısı verirse: **Ek bilgi → Yine de çalıştır**. (Program imzasızdır; bu normaldir.)
3. Kurulum bitince masaüstündeki **Müptela POS** simgesiyle açın.

## 3) Yazıcıları bağlama
**USB / Windows yazıcısı:** önce yazıcının sürücüsünü Windows'a kurun (Yazıcılar ve tarayıcılar'da görünmeli). Sonra programda Ayarlar › Yazıcılar › **Yazıcı ekle** → "Windows yazıcısı" → listeden seçin → **Kaydet + Deneme fişi**.
**Ağ (IP) yazıcı:** yazıcının IP'sini yazın (genelde port 9100). Türkçe harfler bozuk çıkarsa karakter tablosunu 13 ↔ 19 deneyin.
Sonra: Fiş yazıcısını ve (kategori başına) mutfak/bar yazıcısını seçin (Yazıcılar veya Kategoriler ekranı).

## 4) İlk ayarlar (sırayla)
1. Ayarlar › Genel: işletme adı, renk süreleri, otomatik yazdırma seçenekleri.
2. Masalar & Alanlar: alanlarınızı ve masa sayılarını girin.
3. Kategoriler / Ürünler: renk, kod, resim, sıra, fiyat, seçenekler (şeker vb.).
4. Ödeme Yöntemleri: kullanacaklarınızı açın/kapatın.
5. Fiş Şablonu: canlı önizlemeyle düzenleyin.
6. İsteğe bağlı: "Menüyü Müptela Club'tan Al" (yalnızca okur; şifre kaydedilmez).

## 5) Önemli bilgiler
- **Deneme modu:** Bu sürüm siparişleri Müptela Club'a göndermez; her şey kasa bilgisayarında tutulur. Canlı bağlantı ayrı bir adımdır (sizin onayınızla yapılır).
- **Veriler** `%APPDATA%\Müptela POS\pos-data.json` dosyasındadır (otomatik yedeği `.bak`). Ayarlar › Yedek/Veri'den düzenli yedek alın.
- İlk açılışta örnek menü/masa/hesaplar gelir: Ayarlar › Yedek/Veri › "Deneme verisini sıfırla" ile ya da kendi menünüzü girerek değiştirin.
- Kısayol: sağ üstteki göz simgesi = tam ekran.

## 0.6.0'da yenilikler
- **Personel**: kullanıcı adı + şifre (+ ortak cihaz PIN'i), mesai günleri/saatleri (giriş anında kontrol), rol kartları ve gruplu detaylı yetkiler (RestoMenum'daki gibi). Listede "yakında" yazan yetkiler henüz bir ekrana bağlı değildir.
- **QR misafir sistemi** (üyeliksiz, puansız): Ayarlar › QR Menü › "Müşteri siparişi ve garson çağırma". Müşteri sepet yapıp sipariş verir (garson onaylar veya otomatik onay), garson çağırır; Masalar ekranında kırmızı şerit çıkar. Yalnızca Wi-Fi (yerel ağ) menüsünde çalışır.
- Club sunucu tarafı taslakları `club-asama2` klasöründe (canlıya alınmadı).

## 0.7.2 — Trendyol (Uber Eats Trendyol Go – Yemek) entegrasyonu
Ayarlar › Trendyol: Satıcı ID, API Key, API Secret ve e-postanızı girin (anahtarları satıcı panelinde Hesap Bilgilerim › Entegrasyon Bilgileri'nden siz kopyalarsınız; bu bilgisayarda şifreli saklanır). "Bağlantıyı dene" ile doğrulayın, "Trendyol siparişlerini al"ı açın.
Gelen sipariş Paket Servis'te "Trendyol #kod" hesabı olur, mutfağa gider; Teslimat/Kurye penceresinden hazır, yola çıktı, teslim ve iptal Trendyol'a bildirilir.

## 0.8.0 — Club kurye bağlantısı
Ayarlar › Kurye › "Club kurye hesabı eşleştirme": kuryeyi Club'taki "Kurye" rollü hesapla eşleyin (Club bağlantısı açık olmalı). Atanan paket sipariş Club uygulamasındaki kuryeye bildirimle gider; "Yola çıktım / Teslim ettim", ödeme türü ve konum POS'a geri gelir. Önce Club tarafı muptela-test'e kurulmalı (club-asama2/README-KURYE.md).

## 0.8.1
- Kasa: nakit / kart (POS girişi) / Ödeal POS / Trendyol / havale ayrı gösterilir; Ödeal ve Trendyol kasa-kart dışındadır. "Elimdeki nakit" sayımı girilince kasa fazlası/eksiği otomatik hesaplanır.
- Bulut modunda kategori/ürün düzenlemeleri (resim dahil) Club'a yazılır, Club'taki menü dakikada bir gelir.

## 0.8.2
- Club içinde /pos/ olarak açılınca Club oturumu otomatik devralınır (tekrar giriş yok). Menüde "Club paneline dön"; Çıkış Yap Club'a döner.

## 0.9.0
- Gün Sonu (Kasa'nın yanında, kasiyer de doldurur): sistem toplamları + saydığınız nakit/POS kredi, nakit ve kart farkı, gelir-gider ve günün tahmini kârı. Kapp alanları yok; Ödeal ve Trendyol kasa/kart dışı. Club bağlıyken Club'un gün sonu kayıtlarına (acctDays) yazılır.
- Personel (Club bağlıyken): liste Club'tan gelir; POS'tan eklenir/düzenlenir. Kullanıcı adı ve şifreyle giriş; zaten üye olanın e-postası yazılırsa o kişi kendi hesabıyla da, verilen kullanıcı adıyla da girer. Club'taki kurye rollü kişiler POS'ta otomatik kurye olur.

## 0.9.1 – Club müşteri siparişleri POS'ta
- Club'tan gelen Gel-Al ve Paket siparişleri (5 sn'de bir kontrol) kasiyer/müdür POS'unda otomatik hesap olur ("Club P12"/"Club G5"), mutfağa gider, paketlere kurye atanır. Sipariş Club'ta otomatik "onaylandı" olur.
- POS'ta hazırlanıyor / yolda / teslim ve ödeme (nakit/kart) Club'a geri yazılır; müşteri puanı Club'ta verilir. Müşteri iptal ederse POS'ta uyarı çıkar; POS'ta silinen sipariş Club'ta iptal edilir.
- POS'ta silinen kategori/ürün (menü müdürü yetkisiyle) Club menüsünden de silinir. Gönderilemezse eski menü geri çekilmez.
- Sunucu: `menuYaz` fonksiyonuna `remove` eklendi (functions/menu.js) – Club tarafı deploy gerekir.

## 0.9.2 – Ana merkez POS
- POS artık garson, mutfak, barista, aşçı ve (eski) işletme sahibi hesaplarıyla da girişe izin verir (mutfak yetkisi / müdür yetkisi). Kurye uygulaması Club'ta kalır.
- Club'ta yalnızca: QR tarama, müşteri takibi, sadakat, ödül & kampanya, bildirim, QR afişi ve "POS" sekmesi (direkt POS'a girer). Sipariş, masa, menü, muhasebe, kayıtlar, personel, yazıcı ve sıfırlama POS'tadır.
- Gel-Al / Paket açma-kapama ve saatleri POS'ta: Yönetim › Gel-Al / Paket Ayarı.

## 0.9.3 – Otomatik güncelleme
- Windows programı artık açılışta ve 30 dakikada bir GitHub sürümlerinden yeni sürüm arar, arka planda indirir; hazır olunca "Şimdi yeniden başlat / Sonra" sorar ("Sonra" derseniz kapanırken kurulur).
- Bu sürüm bir kez elle kurulmalıdır; sonraki sürümler kendiliğinden gelir.
- Yeni sürüm çıkarmak: `pos/package.json` içindeki `version` artırılır, `git push` yapılır. GitHub Actions kurulum dosyasını üretir ve "Releases" bölümüne yayınlar.
- Güncellemenin çalışması için depo herkese açık (public) olmalı ya da sürümler ayrı bir herkese açık depoya yayınlanmalıdır.

## 0.9.4
- Hesap ayarları (ad + şifre) artık POS'tan değişir (`hesapGuncelle` fonksiyonu → functions deploy gerekir).
- Sipariş gönderirken "Siparişleri onaylıyor musunuz?" penceresi.
- Yazdır: hangi yazıcıdan çıkacağı sorulur; kategori yazıcıları (içecek→bar, tatlı→kasa) Ayarlar › Kategoriler'den.
- Ürüne özel müşteri soruları: Ürünler › ürün › "Müşteriye sorulacak sorular".
- Giriş ekranında "Şifremi unuttum" (e-posta hesapları). Kullanıcı adlı personelin şifresini yönetici Personel'den belirler.
- Raporlar: Çalışan performansı tablosu.

## 0.9.5
- Hesap ekranında görünür "Siparişi Onayla (N ürün)" düğmesi: onay penceresi çıkar, onaylanınca mutfağa/bara gider.

## 0.9.6
- Resto düzeni: hesapta gönderilmemiş ürün varken "Ödeme Al" yerine mavi "Siparişleri Onayla: tutar" düğmesi. Onayla → mutfağa/bara gider → masa listesine döner. Ödeme masa listesindeki "Öde"den (ya da hesaba tekrar girince "Ödeme Al"dan) alınır.

## 0.9.7
- "Siparişleri Onayla" düğmesi ve onay penceresi sadece yeni eklenen ürünleri gösterir/gönderir (önceden gönderilenler tekrar gitmez).

## 0.9.8
- Ürün düzenleme penceresinden "Satırı sil" kaldırıldı. Hesapta her satırın solunda seçme kutusu, üstte masa adının yanında "Tümü" kutusu; seçilince "Seçilenleri sil" (sebep sorulur) ve "Seçimi kaldır" çıkar.

## 0.9.9
- Hesapta seçili ürünler için: "Seçilenleri öde" (tek tek ödeme, ürün satırında ✓ Ödendi), "Cariye taşı", "Başka masaya taşı" (dolu masaya eklenir).
- Kısmi ödeme: masa kartında "Ödenen · Kalan" görünür. Sunucu (posKaydet) ödenen satır bilgisini saklar -> functions deploy gerekir.

## 0.9.10
- Seçili ürünleri dolu masaya taşırken "Emin misiniz? Bu masada açık hesap var" uyarısı.

## 0.9.11
- Kategoriler sipariş ekranında gruplara (İçecekler/Tatlılar/Yemekler…) toplanır; Ayarlar › Kategoriler › Düzenle › Grup ile değiştirilir.
- Hesap satırlarında + / − düğmeleri.
- Windows uygulamasında Gel-Al / Paket ayarı tarayıcıda açılır.
- Otomatik güncelleme sessiz: indirilince 8 sn uyarıdan sonra sihirbazsız kurulur ve program kendiliğinden yeniden açılır.
- Giriş ekranında "Beni hatırla" kutusu (kapalıysa program yeniden açılınca tekrar giriş istenir).

## 0.9.12
- Personel kaydedince şifre ile giriş otomatik doğrulanır ("✓ Giriş doğrulandı" ya da nedeni).

## 0.9.13
- Club "admin" rolündeki hesap POS'ta otomatik Üst Düzey Yönetici olur (loglar, bildirimler, üst düzey yetkiler).

## 0.9.14
- Personel: Club modunda "Sil" düğmesi (sunucu fonksiyonu `personelSil`; `npm run test-yayinla` gerekir). Üst Düzey Yönetici rolü artık "Özel" görünmüyor (Club'a `admin` olarak kaydedilir).
- Yazıcılar: her yazıcının kendi ekranında adisyon/mutfak görevi, kategori seçimi, yazdırılabilir genişlik (sağ taraf kesilmesi düzeltildi), yazı boyutu, kenar/alt boşluk, üst/alt HTML, notları/ek seçenekleri/fiyatı gizle, çalışan adı.
- Masa Zaman Renkleri: süre ve renk seçilebilir (Ayarlar › İşletme).
- Kapanan masa geri açılınca Açık Masalar'a gider; 10 sn işlem yapılmazsa eski adı ve ödemeleriyle tekrar kapanır.
- Sol menü Resto düzeninde (Raporlar, Masalar, … Finans ▸, Personel Yönetimi ▸, Kapanan Masalar, Logs, Ayarlar). Ayarlar'a basınca yan menü açılır; Müptela Club'tan gelen ayarlar ayrı kategori.
- Club: kurye ekranındaki Çıkış çalışıyor; yönetim panelinden "QR" sekmesi kaldırıldı. Yeni kurye hemen POS kurye listesine girer (2 dk'da bir de yenilenir).

## 0.9.15
- Paket Servis ekranı Resto gibi: durum ve kurye filtreleri (sayılı), arama, yakınlaştırma, Tablo/Kart görünümü; satırda Siparişler Hazır / Hesabı Kapat / Yazdır / Detay; "Ödenenleri Kapat".
- Sipariş Detayı yeni tasarım (sipariş bilgileri, siparişler, ödemeler, kurye, Paketi Üzerime Al, WhatsApp, Hazır / İptal / Teslim Edildi).
- Yetkiler tek tek bağlandı: ödeme alma, hesap kapatma, iptal, fiyat/indirim, cariye taşıma, ürün taşıma, boş masaya taşıma, masa birleştirme, sipariş hazırlama/teslim, paket onay/iptal, teslimatta ödeme, yeni sipariş, ayar bölümleri (işletme, entegrasyon, ürün, kategori, oturma düzeni, ödeme yöntemi, çalışan, cari), finans (gelir/gider), gün sonu (kısıtlı = yalnız bugün). Yetkisi olmayan buton gizlenir.
- Masa taşıma: dolu masa seçilirse hesaplar birleştirilir (Masa Birleştirme yetkisi gerekir). Garson boş masaya taşıyabilir.
- Henüz özelliği olmayan yetkiler: Kuver fiyatı, Depo, Tedarikçi, Aramalar, Paket geçmişi, Mesai QR.

## 0.9.16
- Ürün ekleme ekranı: solda ana gruplar (Yemekler/İçecekler…) hep görünür, alt kategoriler ürünlerin üstünde seçilir.
- "Diğer" menüsü Resto gibi: Masa Taşıma, Hesabı Böl, Cariye Taşı, Yazdır, Hesabı Göster, Servis Ücreti, Kişi Sayısı, Grup, Stoğu biten / Satışa kapalı ürünler (hepsi çalışır; Rezervasyon yok).
- Taşı: önce ürün seçimi, sonra "Hesabı kapatmak için" (açık hesaba ekle) veya "Başka masaya geçti" (alanlardan masa).
- Paket: adres/müşteri düzenleme; öneriye dokununca telefon artık tam doluyor. Ayarlar'dan Club bağlantı bölümü kaldırıldı.

## 0.9.17
- Sol alttaki kullanıcı kartına tıklayınca menü açılır (Hesap Ayarları, Club'a dön, Çıkış Yap).
- Hesap Ayarları'nda E-posta Değiştir eklendi (mevcut şifre + yeni adrese doğrulama bağlantısı). Şifre ve ad değiştirme zaten vardı.

## 0.9.18
- Çalışan düzenlemede (Club hesapları) E-posta alanı: admin değiştirebilir. Sunucu fonksiyonu güncellendi (test-yayinla gerekir).

## 0.9.19
- Bulut modunda ilk kurulumdaki deneme masaları (Çim Bahçe 1, Salon 2 vb.) buluta gönderilmez, silinir.
- Ağ hatalarında adres ve köken hata mesajında gösterilir (teşhis için).

## 0.9.20
- Telefon: ust cubuk ve sol menu dugmesi hep gorunur (kaydirma/centik sorunu), paket servis, Diger menusu ve urun ekrani telefona uyarlandi.
