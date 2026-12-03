# Müptela Club 5.0 — Gel-Al + Paket servis, menü, çalışma saatleri

Bu pakette olanlar:
- **Gel-Al sipariş:** müşteri menüden sipariş verir, fiyat ve toplam sunucuda yeniden hesaplanır.
- **Çalışma saatleri:** Gel-Al ve Paket servis için ayrı; her gün için açılış/kapanış, gece yarısını geçen vardiya, kapalı günler, geçici kapat. Sunucu da kontrol eder (müşteri ekranını atlatarak sipariş verilemez).
- **Sipariş ekranı (kasiyer/yönetici) ve mutfak ekranı:** yeni siparişte ses + titreşim. Durumlar: Onay bekliyor → Onaylandı → Hazırlanıyor → Hazır → Teslim edildi (veya İptal).
- **Ödeme ayrı adımdır:** kasiyer "Nakit tahsil" / "POS tahsil" der; **puan yalnızca o anda** eklenir (çift puan olmaz). Online ödeme yoktur.
- **Müşteriye durum bildirimi:** onaylandı, hazırlanıyor, hazır, iptal.
- **Menü yönetimi (yönetici):** kategori, ürün, fiyat, "Tükendi", toplu ürün ekleme.
- **Yeni rol: Mutfak.** Yalnızca sipariş ekranını görür; müşteri bilgisine ve puana erişemez.
- **Elle fiş yazdırma:** Mutfak fişi ve Kasa fişi (80 mm, "mali değeri yoktur"). Otomatik yazıcı köprüsü Sürüm 2'de.
- **Paket servis (yalnızca Reyhanlı):** müşteri Sipariş sekmesinde "Paket servis"i seçer. Adres, Profil sekmesinde kayıtlıdır (mahalle, sokak, bina/daire no, tarif) ve sunucu siparişte bu kayıtlı adresi kullanır. **Paket ücreti varsayılan 50 TL**, yönetici değiştirir; **ücrete puan verilmez** (puan yalnızca ürün tutarından). İsteğe bağlı: hizmet verilen mahalle listesi ve en az sipariş tutarı. Kurye sizin personeliniz: durumlar Onaylandı → Hazırlanıyor → Hazır → **Yolda** → Teslim edildi. Ödeme kapıda nakit/POS; kasiyer "tahsil" der. Kasiyer ekranında adres ve telefon (aranabilir) görünür; mutfak adresi görmez. Kasa fişinde adres, telefon ve paket ücreti yazar.
- **Sipariş durumunu öğrenmek için ara** butonu (0530 677 68 78).
- Test projesi ve yedek rehberleri (`docs/` klasörü).

Bu pakette **olmayanlar** (sonraki sürümler): otomatik yazıcı baskısı, Kamu Club, yeni ödül tarifesi, kampanya motoru, pasta, maliyet raporları.

## ÖNEMLİ — sırayla yapın
1. `docs/YEDEK-VE-GERI-DONUS.md` ile **yedek alın**.
2. `docs/TEST-PROJESI.md` ile **test projesinde** deneyin.
3. Her şey iyiyse canlıya alın (aşağıda).

## Dosyaları yerleştirme
Zip'i açın; içindeki klasörleri ve dosyaları mevcut `muptela-club` klasörünüzün üzerine **kopyalayıp "değiştir"** deyin (src, functions, docs, firestore.rules, package.json). `.env` dosyanıza dokunulmaz.

## Canlıya alma (test başarılıysa)
Proje klasöründe terminalde:
```
npm run canli-yayinla
```
Bu komut siteyi, güvenlik kurallarını ve sunucu fonksiyonlarını birlikte yayınlar. Hata "yetki / permission" derse 5 dakika bekleyip tekrar çalıştırın.

## İlk kurulum (canlıda bir kez)
1. Yönetim paneli → **Menü** sekmesi → **Çalışma saatleri**: Gel-Al (ve isterseniz Paket servis) saatlerini girip **Saatleri kaydet**. *Saat kaydedilmezse Gel-Al sipariş alınmaz.*
2. **Menü**: kategorileri ve ürünleri ekleyin (ya da "Toplu ürün ekleme": `Kategori | Ürün | Fiyat`).
3. **Paket servis:** Menü sekmesi → **Paket servis ayarları** → "Paket servis siparişi alınsın" kutusunu işaretleyin, ücreti (50) girin, isterseniz mahalle listesini yazıp **kaydedin**. Çalışma saatlerinde Paket servis bölümünü de doldurun. *Bu ayar kaydedilmeden paket servis kapalı kalır.*
4. Mutfak personeli: önce uygulamadan üye olur → **Ayarlar → Personel** → rolü **Mutfak** seçip e-postasını ekleyin.

## Günlük kullanım
- Yeni sipariş **Sipariş** sekmesinde görünür, sekme adında bekleyen sayısı yazar (örn. "Sipariş (2)").
- Kasiyer **Onayla** → (isterse **Mutfak fişi**) → mutfak **Hazırlanıyor / Hazır** → müşteri gelince **Nakit/POS tahsil** ve **Teslim edildi**.
- Kasiyer/yönetici ekranı açık ve internet bağlı olmalı; ses için ekrana bir kez dokunmak gerekebilir.
- Yazıcıdan çıktı: "Mutfak fişi" / "Kasa fişi" → tarayıcının yazdır penceresinde yazıcıyı seçin. İlk seferde yazıcıyı varsayılan yapıp "Kenar boşluğu: yok" seçmeniz iyi olur.

## KVKK notu
Adres ve telefon artık sipariş teslimi için saklanıyor. Aydınlatma metninize (src/Auth.jsx) "teslimat adresi" kaydını ekleyip avukatınıza/KVKK danışmanınıza onaylatın. Müşteri Profil sekmesinden adresini değiştirebilir; hesap silinirse adresi de silinir.

## Paket ücreti ve KDV
Paket ücreti siparişin toplamına eklenir ve fişte ayrı satır görünür. Fişler mali fiş değildir. Paket ücretinin KDV/muhasebe işlenişini muhasebecinize sorun; sistem otomatik vergi hesabı yapmaz.

## Bilinen sınırlar (dürüst liste)
- Bu sürüm **gerçek ortamda tarafımdan çalıştırılıp denenmedi** (burada Firebase ve telefon yok). Bu yüzden önce test projesi şart. Kodun sözdizimi ve saat/vardiya mantığı denendi; sipariş akışı, tahsilat ve bildirimler test projesinde sizin tarafınızda doğrulanmalı.
- Eski kasa akışı (QR okut + fiş no ile puan) olduğu gibi çalışmaya devam eder; yeni siparişler ayrı ve sunucudan işlenir.
- Kasa fişleri yalnızca bilgi amaçlıdır, mali fiş değildir.
- Açık sipariş sınırı: müşteri başına 3. Tahsil edilmiş sipariş iptal edilemez (yönetici puan düzeltmesi yapar).
- Gel-Al "ödemesiz teslim" edilirse sipariş açık kalır; kasiyer tahsilat yapınca kapanır. Aynısı kapıda tahsilat bekleyen paket siparişler için geçerli.
- Paket servis için mesafe/harita hesabı yok; bölge, mahalle listesine göredir. Kurye atama ve kurye ekranı yok (kurye siparişi kasiyerin ekranından "Yola çıktı" ile işaretlenir).
- Mutfak rolü teknik olarak sipariş kaydını okuyabildiği için adres verisi ekranda gizlenir ama veri tabanında bulunur; mutfağa yalnızca güvendiğiniz kişileri ekleyin.
