# Muhasebe bölümü

## Roller (iki rol)
| Rol | Yetki |
|---|---|
| **Müdür** | **Tüm girişleri yapar:** gün sonu formu, toptancı kartı, ürün tanımı, alım/ödeme hareketleri, alış/gider, cafe satışı, ayarlar. Günlük tutarların doğru olup olmadığını (kasa açık/fazla) kontrol eder. Yalnızca bu ay ve önceki ayı görür; Aylık/Yıllık raporlar yoktur. Menü, müşteri, sadakat, bildirim gibi diğer yönetim ekranlarını da kullanır |
| **İşletme sahibi** | **Hiçbir giriş yapamaz.** Günlük, Gelir-Gider, Toptancı, **Alım-Satım listesi**, Aylık ve Yıllık raporları tüm geçmişle görür |
| Kasiyer, Mutfak | Muhasebeyi göremez |

"Yönetici" rolü kaldırıldı. Eski "yönetici" hesapları otomatik olarak Müdür gibi çalışır, yeniden atamaya gerek yoktur. Personel eklerken yalnızca Müdür, İşletme sahibi, Kasiyer, Mutfak seçilir.
Bu ayrım yalnızca ekranda değil, güvenlik kurallarında (firestore.rules) da uygulanır.

## Personel nasıl eklenir
Kişi önce uygulamadan üye olur. Müdür: Ayarlar > Personel > e-posta > rol (Müdür veya İşletme sahibi) > Personel yap. Kişi uygulamayı yenileyince yetkisine göre ekranları görür.

## Toptancı bölümü (özet)
- **Toptancı kartı, ürün (hammadde) tanımı, alım-satım hareketleri, ödemeler, bakiye:** yalnızca müdür girer.
- **İşletme sahibi** hepsini görür; "Alım-Satım" sekmesinde neyi, kimden, ne kadar (miktar, birim fiyat, toplam) aldığımızı liste halinde, aylık veya yıllık ve Excel (CSV) olarak görür.
- **Hiçbir toptancı verisi silinemez.** Yanlış girişi düzeltmek için "Düzeltme" türünde ters kayıt girilir; ikisi de geçmişte görünür. Ürünler pasife alınır.
- **Alış kaydında:** tarih, ürün, miktar, birim fiyat ve toplam tutar girilir (toplam, miktar × birim fiyattan otomatik gelir, elle düzeltilebilir). Ürünün son fiyatı güncellenir.
- Eski borçlar bir kez "Açılış bakiyesi" ile girilir.

## Sekmeler
- **Günlük (gün sonu formu):** kâğıt formdaki alanlar: kasa nakit, sistem nakit, POS kredi, sistem kredi, kasa masrafları, havale/EFT, Kapp kurye nakdi, Trendyol, Kapp Express geliri, günlük alışveriş, faturalar, personel, ikram/zayi/fire, açıklama. Yazdıkça genel toplam, nakit ve kredi açık/fazla gösterilir. Kasadan ödenen alışverişi yalnızca birine (kasa masrafı **veya** günlük alışveriş) yazın.
- **Gelir-Gider:** formun aylık özeti. Toplam gelir = sistem nakit + sistem kredi + havale + Trendyol + Kapp geliri. Toplam gider = kasa masrafları + günlük alışveriş + toptancı ödemesi + cari ödeme + faturalar + personel. Vadeli ürün ve ikram/zayi para çıkışı olmadığı için gidere girmez. Günlük döküm ve Excel (CSV) indirme.
- **Toptancı:** toptancı kartları ve toplam borç; müdür için ürün tanımı, alım/ödeme hareketleri ve aylık özet. Hareket tutarları gün sonu formundaki toptancı, vadeli ve cari alanlarını besler; bunları formda ayrıca yazmazsınız. 
- **Toptancı (yenilendi):** üstte toplam borç, toplam avans ve toptancı sayısı kartları; arama; **Kart / Liste** görünümü. Her toptancıda kalan borç (kırmızı) veya kalan avans (yeşil) görünür. "Hareketler" düğmesi o toptancının ayrıntısını açar; her satırda borç, ödeme ve (içinde bulunulan ay için) kalan bakiye yazar.
- **Mal girişi (müdür ve işletme sahibi, salt okunur):** tarih aralığı, toptancı ve durum (Ödendi / Ödenmedi / Ödeme) filtresi; toplam işlem, toplam alım, ödenen, vadeli ve güncel borç kartları; Excel (CSV) indirme. Kayıt girişi yine Toptancı sekmesindedir. Müdür yalnızca bu ay ve önceki ayı görür.
- **Stok durumu (genişletildi):** envanter değeri (miktar × birim maliyet), aktif/stoklu/stoksuz/azalan kalem kartları, arama ve Tümü/Stoklu/Stoksuz/Azalan filtresi, kalem başına toplam değer. **Atık girişi (zayi / fire):** hammaddeyi doğrudan stoktan düşer; para hesabına girmez; Hareketler sekmesinden "Düzelt" ile geri alınır.
- **Stok › Depolar:** ana depo dışında depo tanımlanır (ör. Bar deposu). Depolar arası transfer toplam stoğu ve envanter değerini değiştirmez, yalnızca malın nerede olduğunu kaydeder. Ana depo = toplam stok − diğer depolardaki miktar. Transfer silinmez; yanlışsa ters transfer yapılır. İçinde stok olan depo pasife alınamaz.
- **Alış/Gider:** hammadde alışını faturadaki **KDV dahil** tutarla ve KDV oranıyla girersiniz (tahmini kâr hesabı için).
- **Cafe satışı:** başka cafelere verdiğiniz ürünlerden alınan para (KDV dahil).
- **Ayar:** KDV, vergi, komisyon, hammadde oranı, hedef kâr, aylık sabit giderler.
- **Alım-Satım (yalnızca işletme sahibi):** toptancıdan alınan ürünler (miktar, ortalama fiyat, toplam), alım listesi, hammadde alışları, diğer giderler, cafelere satış; aylık/yıllık.
- **Aylık / Yıllık (yalnızca işletme sahibi):** tahmini kâr, vergi, hedef ilerleme, grafikler.

## İki farklı bakış
1. **Gelir-Gider (kasa esaslı):** gerçek para girişi ve çıkışı, kâğıt formla aynı mantık.
2. **Tahmini kâr (Aylık / Yıllık):** net satıştan hammadde, komisyon ve sabit gider payını düşer. Bir ayda "Hammadde" alışı girilirse gerçek alış, girilmezse net satışın %27'si kullanılır. Aynı alışı iki yerde de girmeniz gerekebilir (kasa esaslı için günlük alışveriş, kâr tahmini için Alış/Gider).

## Yayın
Önce yedek alın (YEDEK-VE-GERI-DONUS.md), sonra yayınlayın. `npm run canli-yayinla` güvenlik kurallarını da yayınlar.


## İşletme sahibi (güncel)
İşletme sahibi alt menüde tüm ikonları görür (Sipariş, Tara, Müşteriler, QR, Menü, Muhasebe, Sadakat, Kayıtlar, Bildirim, Ayarlar). Hepsi SALT OKUNURDUR: düğmeler devre dışıdır, kurallar yazmaya izin vermez. Muhasebe bölümünde Günlük, Aylık, Yıllık ve Alım-Satım raporlarını görür; giriş formu yoktur.

İstisna: İşletme sahibi **Ayarlar** bölümünde değişiklik yapabilir (personel atama, puan, ödül, kampanya, yazıcı ayarları). Diğer ekranlar salt okunurdur.

## Garson, Barista, Aşçı, masalar (güncelleme 8)
- **Roller** (Ayarlar > Personel): Garson, Barista, Aşçı. Kişi önce uygulamadan üye olur, sonra e-postasıyla eklenir.
- **Garson**: "Masalar" sekmesinden masayı seçer, menüden ürün ekler, siparişi gönderir. Sipariş doğrudan "onaylandı" olur, yazıcıya gider. Sipariş ekranında Hazırlanıyor / Hazır / Servis edildi düğmelerini kullanır. Ödeme almaz, müşteri bilgisini görmez.
- **Barista / Aşçı**: yalnızca "Sipariş" ekranını görür, düğme yoktur, fiyat görmez. Barista yalnızca "Barista" kategorilerinin, Aşçı yalnızca "Aşçı" kategorilerinin ürünlerini görür. Hangi kategorinin kime ait olduğu Menü > Menü kategorileri satırındaki "Hazırlayan" listesinden seçilir (boşsa ikisi de görür).
- **Masalar**: Ayarlar > Masalar. Bölüm (Salon, Bahçe, Teras…) seçilip toplu eklenir. Müdür ve işletme sahibi yönetir.
- Masa siparişinde müşteri olmadığı için puan verilmez; ödemeyi kasiyer/müdür "Nakit/POS tahsil" ile alır.

## Çalışanlar, maaş ve avans
- Muhasebe > **Çalışanlar**: çalışan, görev ve aylık net maaş tanımlanır (müdür). İşletme sahibi salt okunur görür. Çalışanlar silinmez, pasife alınır.
- **Avans**: Muhasebe > Günlük ekranının altındaki "Avans / maaş ödemesi" formundan (veya Çalışanlar sekmesinden) girilir. Avans yazıldığı ayın maaşından otomatik düşer: Kalan = maaş − avans − ödenen maaş.
- Avans ve maaş ödemeleri o günün **gider**ine eklenir (Gelir-Gider raporu). O günün avans + maaş toplamı, Günlük formdaki "Personel avans / ödemesi" alanına otomatik yazılır (alan kilitlenir); elle yazmayın, çakışma olmaz.
- Çalışan tanımlıysa Aylık/Yıllık tahmini kârda "Personel" gideri, çalışanların maaş toplamı olur.
- Girilen kayıt silinmez; yanlışsa "Düzelt" ile düzeltme hareketi eklenir.

## Kasa hesabı, cafe satışı, stok ve reçete (güncelleme 9)
**Günlük formu (otomatik kasa):**
- Kasa nakit = sistem nakit + Kapp nakit − kasa masrafları. Elle girilmez, kendiliğinden hesaplanır (cebimize giren net nakit).
- Kasa masrafları = elle yazılan masraf + o gün Toptancı sekmesinden girilen **peşin toptancı ödemeleri ve cari ödemeler**. Toptancı kısmı otomatik gelir ve değiştirilemez (defter kayıtları silinmez).
- "Ertesi güne kasada bırakılan nakit" alanı girilir. Ertesi gün bu tutar "önceki günden kasada kalan" olarak görünür. Cebe alınan = önceki günden kalan + kasa nakit − bırakılan.
- Kredi kontrolü: POS kredi − sistem kredi. POS azsa açık, çoksa fazla.
- Gelir = sistem nakit + sistem kredi + havale + Trendyol + Kapp geliri + **cafe satışı** (ayrı gelir). Vadeli ürün gidere girmez.
- Kapp Express geliri ayrı gelirdir; Kapp'tan alınan nakit kasaya eklenir.
- **İkram / zayi / fire para hesabına girmez.** Yalnızca stoktan düşer.

**Stok ve reçete (Muhasebe > Stok):**
- *Stok durumu*: hammadde kalemleri (süt, un, fıstık…), birim, miktar, alt sınır (azalınca kırmızı uyarı). Mal gelince "Giriş", raf sayımında "Sayım" yapılır.
- *Reçeteler*: menüdeki her ürün için 1 porsiyonda kullanılan hammaddeler girilir.
- *Satış / ikram / zayi / fire*: ürün ve adet girilir; reçeteye göre stoktan otomatik düşer. Kasa programındaki günlük ürün satış adetleri de "Satış" olarak girilebilir.
- *Hareketler*: tüm stok hareketleri; silinmez, "Düzelt" ile ters hareket eklenir.
- Stok girişini müdür yapar; işletme sahibi salt okunur görür.

İşletme sahibi **Günlük** sekmesinde gün sonu formunun tüm kalemlerini, otomatik kasa hesabını, avans/maaş kayıtlarını ve o günün toptancı, cafe satışı ve gider ayrıntılarını görür; hiçbir alanı değiştiremez, kaydet/sil düğmesi yoktur.

## Verileri sıfırlama (iki kişi onayı)
Ayarlar > "Verileri sıfırla". İşletme sahibi bölümleri seçip "SIFIRLA" yazarak talep oluşturur. **Farklı bir kişi** (müdür veya başka bir işletme sahibi) talebi "SIFIRLA" yazarak onaylayana kadar hiçbir veri silinmez; kişi kendi talebini onaylayamaz. Talep 24 saat geçerlidir, iptal edilebilir. Bölümler: Muhasebe, Stok (miktarlar 0), Siparişler ve yazdırma kuyruğu, Müşteri puanları ve işlem geçmişi (varsayılan kapalı). Personel yetkileri, menü, ayarlar, masalar, toptancı/çalışan/stok tanımları, reçeteler ve denetim kayıtları silinmez. Silme işlemini sunucu yapar ve denetim kaydına yazılır; geri alınamaz.

**Düzeltme:** Kasa nakit yine elle girilir (kasada sayılan nakit). Beklenen net nakit = sistem nakit + Kapp nakit − masraflar (toptancı ödemeleri dahil); nakit farkı = sayılan − (önceki günden kalan + beklenen). Cebe alınan = sayılan kasa nakit − ertesi güne bırakılan.

**Bırakılan nakit:** Önceki günden bırakılan nakit ertesi günün kasa nakdine otomatik eklenir, açık olarak görünmez. Kasa nakit alanına yalnızca o günkü nakdi yazın; toplam kasa nakit = girilen + önceki günden bırakılan. Cebe alınan = toplam kasa nakit − ertesi güne bırakılan.

**Cebe alınan nakit** = toplam kasa nakit − günlük masraflar (elle girilen + toptancı/cari ödemeleri) − personel avans/ödeme − ertesi güne bırakılan.

Kasa hesabı paneli kasa nakit üzerinden yürür: kasa nakit + önceki günden bırakılan = toplam kasa nakit; − masraflar − personel avans/ödeme − ertesi güne bırakılan = cebe alınan. Sistem nakitle karşılaştırma yalnızca altta kontrol satırı olarak görünür.

**Son kasa formülü:** Kasa nakit = sistem nakit + Kapp kurye nakit + dünden gelen kasa (otomatik). Cebe giren para = kasa nakit − günlük masraflar (elle + toptancı/cari ödemeleri) − personel avans/ödeme − bırakılan kasa. Kasa nakit hesaplandığı için nakit açık/fazla kontrolü yoktur; yalnızca kredi (POS − sistem kredi) kontrol edilir. Bu bölüm önceki kasa nakit tarifini geçersiz kılar.

**Kasa nakit (en son tarif):** "Kasa nakit" elle girilir (boş bırakılırsa sistem nakit + Kapp kurye nakit alınır). Yanındaki kilitli kutu **Toplam kasa nakit (Dünün kasası dahil)** = kasa nakit + dünden gelen kasa. **Cebe kalan** = toplam kasa nakit − tüm nakit giderler (elle masraf, günlük alışveriş, faturalar, peşin toptancı, cari ödeme, personel avans/ödeme) − bırakılan kasa. Giderler kırmızı ve eksi (−), gelirler yeşil ve artı (+) gösterilir. Nakit farkı = kasa nakit − (sistem nakit + Kapp nakit). Bu bölüm önceki kasa nakit tariflerini geçersiz kılar.

**Nakit gelir / gider özeti (Günlük sekmesi, en altta):** Toplam nakit gelir (cebe giren nakit para) = kasa nakit + Kapp kurye nakit. Toplam nakit gider = günlük masraflar, günlük alışveriş, faturalar, peşin toptancı, cari ödeme ve personel avans/ödeme. Kasa nakit boş bırakılırsa sistem nakit alınır (Kapp nakit ayrıca eklenir). Cebe kalan = toplam kasa nakit (dünün kasası dahil) + Kapp nakit − nakit giderler − bırakılan kasa.

## Ürün karlılığı (Stok > Ürün karlılığı)
- Stok kalemine birim maliyet (₺ / birim) girilir; "Stok girişi"nde birim alış fiyatı yazılırsa maliyet güncellenir.
- Reçete porsiyon maliyeti = Σ (miktar × birim maliyet). Satış / ikram / zayi / fire kaydı reçeteden stok düşer ve o anki birim maliyeti harekete yazar.
- Ürün kârı = satılan adet × KDV hariç fiyat (fiyat × 10/11) − satış maliyeti − ikram/zayi/fire maliyeti. Düzeltme hareketi ilk kaydı geri alır.

## Toptancı ödemeleri (güncelleme 11)
- Toptancı / cari ödemeleri **günlük kasa hesabına (gün sonu formu, toplam nakit gider, cebe kalan) yansımaz**; yalnızca Toptancılar sekmesinde izlenir.
- **Aylık/yıllık kâr hesabında** toptancıya yapılan ödemeler (peşin toptancı + cari ödeme, düzeltmeler dahil, KDV dahil girilir) gerçek hammadde alışı sayılır. O ay ödeme ya da "Hammadde" gideri varsa gerçek alış (KDV hariç) kullanılır; hiçbiri yoksa net satışın %27'si tahmin edilir. Aynı alışı hem toptancıda hem Hammadde giderinde girmeyin.
- Toptancılar sekmesinde her toptancının "Ayrıntı" bölümü vardır: güncel bakiye, ay içi ödenen / vadeli alım / borç değişimi, alınan ürünler ve tüm hareketler.
