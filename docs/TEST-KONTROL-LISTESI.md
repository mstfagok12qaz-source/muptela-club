# Test kontrol listesi (Sürüm 0 + 1) — "beklenen / gerçekleşen" sütununu doldurun

| # | Deneme | Beklenen | Gerçekleşen |
|---|---|---|---|
| 1 | Saat kaydetmeden müşteri ekranında Sipariş | "Çalışma saatleri henüz ayarlanmadı", buton kapalı | |
| 2 | Gel-Al saatini şimdiyi kapsayacak şekilde kaydet | Müşteri ekranı "Şu an sipariş alıyoruz" | |
| 3 | Saati geçmişe al / "Geçici kapat" | Müşteri ekranı kapalı der; sipariş verilemez | |
| 4 | Gece yarısını geçen vardiya (18:00–02:00) | 01:00'de açık görünür | |
| 5 | Menüye ürün ekle, müşteride görün | Fiyat doğru | |
| 6 | Ürünü "Tükendi" yap | Müşteride + yok, "Tükendi" yazar | |
| 7 | Sipariş ver | Kasiyer ekranında ses + yeni kart; #1 numarası | |
| 8 | Aynı siparişi çift dokunuşla gönder | Tek sipariş oluşur | |
| 9 | Fiyatı değiştirip yeni sipariş ver | Yeni fiyat uygulanır; eski siparişin fiyatı değişmez | |
| 10 | Onayla → Hazırlanıyor → Hazır | Müşteriye her adımda bildirim | |
| 11 | Hazırlanıyor'dan doğrudan Teslim'e geçmeyi dene | Olmaz (buton yok / hata) | |
| 12 | Nakit tahsil | Müşteriye puan eklenir, "Puanınız eklendi" bildirimi | |
| 13 | Aynı siparişe ikinci tahsilat | "Zaten alınmış" hatası, puan tekrar eklenmez | |
| 14 | Tahsilatsız Onay bekleyen siparişte tahsilat | "Onaylandıktan sonra" hatası | |
| 15 | Müşteri kendi "yeni" siparişini iptal eder | İptal olur, bildirim gitmez | |
| 16 | Onaylanmış siparişi müşteri iptal etmeyi dene | İptal düğmesi yok | |
| 17 | Tahsil edilmiş siparişi iptal et | Reddedilir | |
| 18 | Müşteri 4. açık siparişi vermeyi dene | "En fazla 3 açık sipariş" | |
| 19 | Mutfak rolüyle giriş | Yalnızca Sipariş sekmesi; fiyat ve müşteri listesi yok | |
| 20 | Kasiyer ile Menü/Ayarlar | Sekmeler görünmez | |
| 21 | Mutfak fişi / Kasa fişi yazdır | Fiş çıkar; kasa fişinde "mali değeri yoktur" | |
| 22 | Müşteri tarayıcı konsolundan orders'a yazmayı dene | Reddedilir (kurallar) | |
| 23 | Paket servis ayarını kaydetmeden müşteride Paket servis seç | "Paket servis şu an kapalı" | |
| 24 | Ayarı aç (50 ₺), Paket servis saatini şimdiyi kapsayacak şekilde kaydet | "Şu an sipariş alıyoruz" | |
| 25 | Profilde adres olmadan paket sipariş ver | "Adres gerekli", sipariş verilemez | |
| 26 | Adresi kaydet, 100 ₺'lik sipariş ver | Toplam 150 ₺ (100 + 50 paket ücreti) | |
| 27 | Kasiyer ekranı | PAKET etiketi, adres, aranabilir telefon, paket ücreti satırı | |
| 28 | Onayla → Hazırlanıyor → Hazır → Yola çıktı → Teslim | Müşteriye her adımda bildirim; "Yolda" görünür | |
| 29 | Hazır'dan doğrudan Teslim'e geçmeyi dene (paket) | Olmaz; önce "Yola çıktı" | |
| 30 | Nakit tahsil (150 ₺) | Müşteriye **100 puan** (50 ₺ paket ücretine puan yok) | |
| 31 | Mahalle listesi gir, listede olmayan mahalleyle sipariş | Reddedilir | |
| 32 | "En az sipariş" 200 ₺ yap, 100 ₺'lik paket sipariş | Reddedilir | |
| 33 | Mutfak rolüyle paket siparişe bak | Adres/telefon/fiyat görünmez, yalnızca ürünler | |
| 34 | Mutfak fişi (paket) | "PAKET #P1" başlığı, fiyat yok | |
| 35 | Kasa fişi (paket) | Adres, telefon, paket ücreti, "mali değeri yoktur" | |
| 36 | Müşteri konsolundan kendi adresine uzun/fazla alan yazmayı dene | Reddedilir (kurallar) | |
| 37 | Yazıcı ayarları: IP gir, kaydet, köprü "Bağlı" olur | | |
| 38 | Kasa ve mutfak için test fişi çıkar, Türkçe karakterler doğru | | |
| 39 | Onaydan sonra otomatik: Onayla'ya basınca iki fiş çıkar, ikinci kez çıkmaz | | |
| 40 | Gel-Al kasa fişinde paket ücreti yok; paket fişinde 50 ₺ ayrı satır | | |
| 41 | Mutfak fişinde adres, telefon, fiyat yok | | |
| 42 | Yazıcı fişini çekip sipariş onayla: sipariş kaybolmaz, bağlayınca çıkar | | |
| 43 | Fiş yazdır (ikinci kez): "TEKRAR BASKI" yazar | | |
| 44 | Basılmış siparişi iptal et: İPTAL fişi çıkar | | |
| 45 | Sipariş gelir gelmez modu, test yapılmadan seçilemez | | |
| 46 | Yetkisiz bilgisayarda köprü açılırsa baskı yapmaz | | |
| 47 | Menü toplu ekleme (menu-toplu.txt): 229 ürün, 16 kategori eklendi | | |
| 48 | Müdür girişi: Muhasebe'de Günlük, Gelir-Gider, Toptancı, Alış/Gider, Cafe satışı, Ayar görünür; Aylık, Yıllık ve Alım-Satım görünmez; kayıt girebilir | | |
| 49 | Kasiyer ve Mutfak girişi: Muhasebe sekmesi yok; adres çubuğundan da erişilemez | | |
| 50 | İşletme sahibi (rol: owner) girişi: Günlük, Gelir-Gider, Toptancı, Alım-Satım, Aylık, Yıllık görünür; kayıt formu, Ekle ve düzenle düğmeleri yok | | |
| 51 | İşletme sahibi sipariş, müşteri, puan ekranlarına erişemez | | |
| 52 | Günlük kapanış gir (nakit/kart/havale/adisyon): günlük kâr ve 14 günlük grafik güncellenir | | |
| 53 | Hammadde alışını KDV dahil gir (%10): Aylık ekranda "Hammadde alışı (KDV dahil)" ve ödenecek KDV düşer | | |
| 54 | Toptan satış (başka cafe) gir: aylık ciro, kâr ve "Cafelere göre" listesi artar; ortalama sepet değişmez | | |
| 55 | Aylık ve yıllık ekran grafikleri, "Excel (CSV) indir" dosyası Excel'de Türkçe karakterlerle açılır | | |
| 56 | Aynı ayda hammadde alışı girilince hammadde tahmini (%27) yerine gerçek alış kullanılır | | |
| 57 | Muhasebe değişiklikleri Kayıtlar > Yönetici hareketlerinde görünür | | |
| 58 | Müdür: 2 aydan eski bir gün/ay seçilemez; İşletme sahibi tüm geçmişi görür | | |
| 59 | Gün sonu formu: Kasım 1 örneği (kasa nakit 1.670, sistem nakit 3.905, POS 10.470, sistem kredi 10.470, kasa masrafı 2.315, havale 730, Trendyol 3.735) kaydedilir; nakit "Fazla 80,00 ₺", kredi "Tutuyor" görünür | | |
| 60 | Gelir-Gider: toplam gelir 18.840 ₺ (3.905 + 10.470 + 730 + 3.735), toplam gider 2.315 ₺ (kasa masrafı) görünür | | |
| 61 | Müdür: Toptancı > Yeni toptancı (telefon dahil) ekle; Ürün tanımla (örn. Tavuk, kg, %10); Hareket ekle: vadeli, ürün Tavuk, miktar 10, birim fiyat 150 → tutar 1.500 ₺ otomatik gelir; Gelir-Gider'de vadeli ürün gidere girmez, peşin/cari ödeme girer | | |
| 62 | Toptancı kartında borç = açılış + vadeli − cari ödeme; "Bu ay alınan ürünler" tablosu miktar ve ortalama fiyatı gösterir | | |
| 63 | İşletme sahibi Toptancı'da kartları, ürünleri, hareketleri ve borçları görür, hiçbirini ekleyemez/değiştiremez | | |
| 64 | Hiçbir hesapta toptancı, ürün veya hareket Sil düğmesi yok; yanlış kayıt "Düzeltme" türüyle düzeltilir | | |

| 65 | İşletme sahibi Alım-Satım: Aylık ve Yıllık seçilince "Neyi ne kadar aldık" tablosu, alım listesi, hammadde alışları ve cafe satışları listelenir; CSV iner | | |
| 66 | Personel eklerken rol listesinde "Yönetici" yok (Müdür, İşletme sahibi, Kasiyer, Mutfak); eski yönetici hesabı Müdür olarak çalışır ve tüm eski ekranları görür | | |

67. İşletme sahibi ile giriş: alt menüde tüm ikonlar görünmeli (Sipariş, Tara, Müşteriler, QR, Menü, Muhasebe, Sadakat, Kayıtlar, Bildirim, Ayarlar).
68. İşletme sahibi Menü/Ayarlar/Bildirim/Sipariş ekranlarında 'Salt okunur' uyarısını görmeli; düğmeler tıklanmamalı.
69. İşletme sahibi Muhasebe'de Günlük, Aylık, Yıllık, Alım-Satım raporlarını görmeli, giriş formu görmemeli.

## Güncelleme 8: garson, masa, çalışan, avans
70. Ayarlar > Masalar: "Salon" için 5 masa toplu ekleyin. Garson ekranında görünmeli.
71. Bir kişiyi Garson olarak ekleyin; giriş yapınca yalnızca Masalar ve Sipariş sekmeleri görünmeli.
72. Garson bir masaya 2 kahve + 1 börek siparişi göndersin: sipariş #M1 olarak mutfak/kasa yazıcısına düşmeli.
73. Menü > kategori "Hazırlayan": kahve kategorisini Barista, börek kategorisini Aşçı yapın. Barista yalnızca kahveyi, Aşçı yalnızca böreği görmeli; düğme ve fiyat olmamalı.
74. Kasiyer masa siparişinde "Nakit tahsil" yapabilmeli; puan mesajı çıkmamalı.
75. Muhasebe > Çalışanlar: çalışan ekle (maaş 30.000). Günlükten 5.000 avans gir: Kalan 25.000 olmalı; o günün Gelir-Gider giderine 5.000 eklenmeli.
76. "Maaş öde" kalan tutarı getirmeli; kaydedince Kalan 0 olmalı. "Düzelt" ile kayıt silinmeden düzeltilmeli.
77. İşletme sahibi Çalışanlar sekmesini görmeli ama giriş düğmesi çıkmamalı.

## Güncelleme 9: kasa, stok, reçete
78. Toptancı sekmesinden 1.500 ₺ peşin ödeme girin. Aynı günün Günlük formunda "Toptancı ödemeleri (otomatik)" 1.500 ₺ görünmeli, kasa nakit buna göre düşmeli.
79. Sistem nakit 10.000, Kapp nakit 1.000, elle masraf 500, toptancı 1.500 ise beklenen net nakit 9.000 ₺ görünmeli. Kasa nakit alanına sayılan tutarı elle yazın; fark (açık/fazla) hesaplanmalı.
80. "Ertesi güne bırakılan" 2.000 yazıp kaydedin. Ertesi günün formunda "önceki günden kasada kalan" 2.000 ₺ görünmeli; cebe alınan hesabı buna göre değişmeli.
81. POS kredi sistem kredinin altındaysa "açık", üstündeyse "fazla" yazmalı.
82. Cafe satışı girin: o günün toplam gelirine ayrı olarak eklenmeli. Kapp geliri de ayrı gelir olarak sayılmalı.
83. Stok > Yeni stok kalemi (Süt, lt, 20). Reçeteler'de Latte için 0,2 lt süt girin. "Satış / ikram / zayi"de Latte × 5 İkram girin: süt 19 lt'ye düşmeli; Gelir-Gider toplamları değişmemeli.
84. Stok > Hareketler'de "Düzelt" ile işlem geri alınmalı (süt 20 lt'ye dönmeli), kayıt silinmemeli.

## Güncelleme 10: veri sıfırlama
85. İşletme sahibi Ayarlar > Verileri sıfırla: bölüm seçip SIFIRLA yazarak talep oluştursun. Hiçbir veri silinmemeli.
86. Aynı hesapla talebi onaylamayı deneyin: düğme çıkmamalı (yalnızca "ikinci kişi bekleniyor").
87. Müdür hesabıyla Ayarlar'da talebi görüp "SIFIRLA" yazarak onaylasın: seçilen bölümler sıfırlanmalı; personel, menü, ayarlar kalmalı.
88. Talebi iptal edin: durum "İptal edildi" olmalı, veri silinmemeli. (Gerçek verilerde denemeden önce CSV yedeği alın.)
89. Stok kalemine birim maliyet yazın; reçete ekranında porsiyon maliyeti ve kâr % görünür.
90. Stok girişinde birim alış fiyatı yazın; kalemin maliyeti güncellenir.
91. Satış ve fire kaydı girin; "Ürün karlılığı" sekmesinde ürün bazında net satış, maliyet, fire maliyeti ve kâr görünür. Kaydı "Düzelt" yapınca rakamlar geri alınır.
92. Garson olarak masa seçin, arama kutusuna "2 latte" yazıp Enter'a basın: ilk eşleşen ürün 2 adet sepete girer (harf/Türkçe karakter farkı önemsiz).
93. "Hızlı giriş"i açın: ürün düğmesine dokununca +1 eklenir; sipariş kutusundan −/+ ile düzeltilir. Sık kullanılanlar satırı görünür.
94. Garson siparişi gönderince yazıcı modu ne olursa olsun MUTFAK yazıcısından fiyatsız fiş çıkar (kasa yazıcısından çıkmaz).
95. Garson masadaki siparişi iptal eder: mutfağa İPTAL fişi gider. "Masayı taşı" ile siparişler başka masaya geçer, mutfağa "MASA DEĞİŞTİ" fişi çıkar.
96. Kasiyer masa/gel-al/paket siparişinde ödemeyi alınca KASA yazıcısından "ÖDEME ALINDI" fişi çıkar.
97. Toptancı ödemesi girin: gün sonu formundaki toplam nakit gider ve cebe kalan DEĞİŞMEZ. Aylık sekmede "Bu dönem toptancılara ödenen" ve hammadde maliyeti artar.
98. Toptancılar'da bir toptancının "Ayrıntı"sını açın: bakiye, ay özeti, ürünler ve hareketler görünür.
99. Yeni üye üyelik sırasında bildirimleri açar: hesabına bir kereye mahsus 100 puan ("Bonus · Bildirim bonusu") eklenir, bildirim gelir. Bildirimi sonra açan eski üye de aynı bonusu bir kez alır.
100. Aynı üye bildirimi kapatıp açsa ya da başka cihazdan girse ikinci kez bonus almaz. Aynı telefonda başka hesap açıp bildirim açan da bonus alamaz.
101. Ayarlar'da "Bildirim bonusu" 0 yapılınca bonus verilmez ve müşteri ekranında mesaj görünmez.
