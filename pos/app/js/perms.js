// Çalışan yetkileri (RestoMenum'daki gruplarla aynı yapı). [anahtar, etiket, eşlenen eski yetki, henüz yok?]
// Eşlenen eski yetki: programdaki mevcut kontroller (can('odeme') gibi) bu ince yetkilerden türetilir.
export const GROUPS = [
  { id: 'ust', title: 'Üst Düzey Yönetici', items: [
    ['ust_yonetici', 'Üst Düzey Yönetici (logları temizleme ve düzenleme, iptal/fiyat bildirimlerini alma)', 'ust']] },
  { id: 'isletme', title: 'İşletme Yönetimi', items: [
    ['isletme', 'İşletme Yönetimi (Genel Ayarlar-Entegrasyon-QR Menü vb. Düzenleme)', 'ayarlar'],
    ['entegrasyon', 'Entegrasyon Ayarları', 'ayarlar']] },
  { id: 'siparis', title: 'Sipariş & Ödeme İşlemleri', items: [
    ['odeme_al', 'Sipariş Ödemesi Alabilme (Kasa Yetkisi)', 'odeme'],
    ['hesap_kapat', 'Hesabı Kapat', 'odeme'],
    ['kapanan_duzenle', 'Kapanan Masaları Düzenleme', 'raporlar'],
    ['yeni_siparis', 'Yeni sipariş ekleme', ''],
    ['fiyat_degistir', 'Siparişin Fiyatını Düşürebilme yada Arttırma', 'indirim'],
    ['siparis_iptal', 'Sipariş iptal edebilme', 'iptal'],
    ['kuver_fiyat', 'Kuver Fiyatı Düzenleme', 'indirim', true],
    ['kapanan_sil', 'Kapanan Masalar - Sil', 'iptal']] },
  { id: 'masa', title: 'Masa İşlemleri', items: [
    ['cariye_tasima', 'Masayı Cariye Taşıma', 'tasima'],
    ['masa_birlestir', 'Masa Birleştirme', 'tasima'],
    ['urun_tasima', 'Başka Masaya Ürün Taşıma', 'tasima'],
    ['bos_masa_tasima', 'Boş Masaya Taşıma', 'tasima']] },
  { id: 'mutfak', title: 'Mutfak & Teslimat', items: [
    ['siparis_teslim', 'Sipariş Teslimatı', ''],
    ['paket_onay', 'Paket Servis (Entegrasyon) Onaylama yada iptal etme', ''],
    ['teslimatta_odeme', 'Sipariş Teslimatında Ödeme Alma', 'odeme'],
    ['siparis_hazirla', 'Sipariş Hazırlama', ''],
    ['kurye_ata', 'Kurye Atama', '']] },
  { id: 'gelir', title: 'Gelir & Gider', items: [
    ['gelir_ekle', 'Gelir Gider Ekleme', 'finans'],
    ['gelir_duzenle', 'Gelir Gider Düzenleme - Ekleme - Silme', 'finans'],
    ['muhasebe', 'Muhasebe (Toptancı, Mal girişi, Gün sonu)', 'finans'],
    ['musteri', 'Müşteriler (sorgula, puan ekle / düzenle)', 'finans'],
    ['odeme_yontem', 'Ödeme Yöntemlerini Düzenleme - Ekleme - Silme', 'ayarlar']] },
  { id: 'ayar', title: 'Ayarlar & Düzenleme', items: [
    ['urun_duzenle', 'Ürün Düzenleme - Ürün Ekleme - Ürün Silme', 'ayarlar'],
    ['kategori_duzenle', 'Ürün Kategori Düzenleme - Ekleme - Silme', 'ayarlar'],
    ['calisan_duzenle', 'Çalışan Düzenleme - Ekleme - Silme', 'personel'],
    ['cari_duzenle', 'Cari Hesap Düzenleme - Ekleme - Silme', 'raporlar'],
    ['oturma_duzenle', 'Oturma Düzeni Düzenleme - Ekleme - Silme', 'ayarlar'],
    ['depo', 'Depo Yönetimi', '', true],
    ['tedarikci', 'Tedarikçiler - Reçete Malzemeleri', '', true]] },
  { id: 'rapor', title: 'Raporlar', items: [
    ['gunsonu_kisitli', 'Kısıtlı Gün Sonu Raporu Görmek', 'raporlar'],
    ['gunsonu_tum', 'Tüm Gün Sonu Raporlarını Görmek', 'raporlar']] },
  { id: 'gorun', title: 'Görünürlük Ayarları', items: [
    ['g_acik', 'Açık Masaları Göster', ''], ['g_paket', 'Paket Servisleri Göster', ''], ['g_hizli', 'Hızlı Sipariş Göster', ''],
    ['g_arama', 'Aramaları Göster', '', true], ['g_log', 'Logları Göster', ''], ['g_cari', 'Cari Hesapları Göster', ''],
    ['g_hazirla', 'Hazırlanacakları Göster', ''], ['g_teslim', 'Teslim Edilecekleri Göster', ''], ['g_ayar', 'Ayarları Göster', ''], ['g_paketgecmis', 'Paket Geçmişini Göster', '', true], ['g_yonetim', 'Yönetim Menüsünü Göster', '']] },
  { id: 'ozel', title: 'Özel Modlar', items: [['ozel_mesai', 'Bu Hesaptan Mesai Giriş Çıkış Qr Kodunu Göster', '', true]] },
];
export const ALL_KEYS = GROUPS.flatMap((g) => g.items.map((i) => i[0]));
const G_KEYS = GROUPS.find((g) => g.id === 'gorun').items.map((i) => i[0]);
const IMPLIES = {}; // eski yetki -> ince yetki anahtarları
for (const g of GROUPS) for (const [k, , coarse] of g.items) if (coarse) (IMPLIES[coarse] ||= []).push(k);
export const COARSE = Object.keys(IMPLIES);

export const PRESETS = {
  ust: { label: 'Üst Düzey Yönetici', desc: 'Tam yetki + logları temizleme/düzenleme + bildirimler', perms: ALL_KEYS },
  yonetici: { label: 'Yönetici', desc: 'Tam yönetim; log düzenleme ve bildirim hariç', perms: ALL_KEYS.filter((k) => k !== 'ust_yonetici') },
  garson: { label: 'Garson', desc: 'Sipariş alma ve servis', perms: ['yeni_siparis', 'bos_masa_tasima', 'siparis_teslim', 'g_acik', 'g_hizli', 'g_paket', 'g_hazirla', 'g_teslim'] },
  kasiyer: { label: 'Kasiyer', desc: 'Ödeme ve hesap işlemleri', perms: ['musteri', 'odeme_al', 'hesap_kapat', 'kapanan_duzenle', 'kurye_ata', 'yeni_siparis', 'fiyat_degistir', 'cariye_tasima', 'bos_masa_tasima', 'siparis_teslim', 'teslimatta_odeme', 'gelir_ekle', 'gunsonu_kisitli', ...G_KEYS.filter((k) => k !== 'g_ayar' && k !== 'g_yonetim')] },
  mutfak: { label: 'Mutfak Personeli', desc: 'Sipariş hazırlama', perms: ['siparis_hazirla', 'siparis_teslim', 'g_hazirla', 'g_teslim'] },
  kurye: { label: 'Kurye', desc: 'Teslimat işlemleri', perms: ['siparis_teslim', 'teslimatta_odeme', 'g_paket', 'g_teslim'] },
  ozel: { label: 'Özel', desc: 'Manuel seçim', perms: [] },
};

// Eski (7 yetkili) kayıtları ince yetkilere çevirir.
export function expandLegacy(perms) {
  const has = (k) => perms.includes(k); const out = new Set(['yeni_siparis', 'siparis_teslim', 'siparis_hazirla']);
  for (const c of Object.keys(IMPLIES)) if (has(c)) IMPLIES[c].forEach((k) => out.add(k));
  if (has('raporlar')) ['gelir_ekle', 'gelir_duzenle'].forEach((k) => out.add(k));
  G_KEYS.forEach((k) => out.add(k));
  if (['ayarlar', 'raporlar', 'odeme', 'personel', 'iptal'].every(has)) out.add('ust_yonetici'); // eski tam yetkili yönetici -> üst düzey
  if (!has('ayarlar') && !has('personel')) out.delete('g_yonetim'); if (!has('ayarlar')) out.delete('g_ayar'); if (!has('raporlar')) { out.delete('g_log'); out.delete('g_cari'); }
  return [...out];
}
// perms içinde eski yetki anahtarı varsa onu ince yetkilere çevirir
export const normalizePerms = (perms) => (perms || []).some((p) => COARSE.includes(p) || p === 'finans') && !(perms || []).some((p) => ALL_KEYS.includes(p)) ? expandLegacy(perms) : (perms || []);

// ince yetkiler -> eski yetki var mı?
export const hasCoarse = (perms, c) => (perms || []).includes(c) || (IMPLIES[c] || []).some((k) => (perms || []).includes(k));
