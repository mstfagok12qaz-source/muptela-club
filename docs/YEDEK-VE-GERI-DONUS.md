# Yedek alma ve geri dönüş

**Her güncellemeden önce** yedek alın.

## 1) Üye hesapları yedeği (kolay)
Terminalde, proje klasöründe:
```
firebase auth:export hesaplar-yedek.json --format=json --project default
```
Dosyayı bilgisayarınızda güvenli bir yerde saklayın (içinde müşteri e-postaları vardır, kimseyle paylaşmayın).

## 2) Veri yedeği (Firestore)
Konsol → Firestore Database → **İçe/Dışa aktar (Import/Export)** → Dışa aktar → bir Cloud Storage kovası seçin/oluşturun (Blaze gerekir; küçük veri için maliyet ihmal edilebilir) → tüm koleksiyonlar.
Alternatif: Google Cloud Shell'de `gcloud firestore export gs://KOVA-ADI` komutu.

## 3) Geri dönüş
- **Site:** Firebase konsolu → Hosting → **Sürüm geçmişi** → önceki sürümde ⋮ → *Geri al (Rollback)*.
- **Güvenlik kuralları:** Firestore → Kurallar → Geçmiş (önceki sürümü seç, yayınla).
- **Fonksiyonlar:** önceki kodu klasöre geri koyup `firebase deploy --only functions` çalıştırın.
- **Veri:** yedekten geri yükleme önce test projesinde denenmelidir. Bu pakette yeni veriler yalnızca yeni koleksiyonlara yazılır (`menuCategories`, `menuItems`, `orders`, `counters`, `settings/hours`); mevcut müşteri ve puan verisi değiştirilmez.
