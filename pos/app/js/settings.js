// Ayarlar ekranı (bölümler)
import { h, uid, tl, tlShort, parseTL, codeOf, clone, fileToSmallDataUrl, dataUrlToSmall, dayKey, dateText, timeText } from './util.js';
import { S, getData, mutate, logAct, replaceAll, catById, sortedMethods, printerById } from './store.js';
import { icon, toast, openModal, confirmBox, promptBox, field, toggle } from './ui.js';
import { GRADIENTS, PAY_KINDS, DEFAULT_RECEIPT, DEFAULT_KITCHEN, seedData } from './seed.js';
import { updStatus, updCheck, listPrinters, appInfo, exportData, importDataFile, importMenu, fetchImage, isNative, autostart } from './native.js';
import { printReceipt, testPrint, previewHtml, sampleReceiptVars, renderTemplate, htmlDoc, kitchenVars } from './print.js';
import { go } from './main.js';
import { MODES, realCancels, allDeletes } from './reasons.js';
import { renderClosed, showCancels } from './closed.js';
import { bizDay, currentHour, hourText, setDayEnd, pendingChange } from './bizday.js';
import { renderNotifSettings } from './bildirim.js';
import { secKurye, secTrendyol, secMenuQr, secEkEkran, secEntegrasyon, secAi, secBulut, aiDescribe } from './integr.js';
import { PRESETS, GROUPS } from './perms.js';
import { timeSteps, PALETTE } from './timecolors.js';
import { renderClubEmbed } from './clubview.js';
import { switchCloudProject, cloudOn, cloudStaffList, cloudSaveStaff, cloudCheckLogin, cloudDeleteStaff } from './cloud.js';
import { can, can2, hashPin, pinTaken, newRecoveryCode, currentStaff, startSession, usernameTaken, hasCredential } from './auth.js';

const SECTIONS = [['genel', 'Genel Ayarlar'], ['alanlar', 'Masalar & Alanlar'], ['zamanrenk', 'Masa Zaman Renkleri'], ['fis', 'Fiş Şablonu'], ['yazicilar', 'Yazıcılar'], ['kategoriler', 'Kategoriler'], ['urunler', 'Ürünler'], ['opsiyon', 'Ürün Ek Seçenekleri'], ['odeme', 'Ödeme Yöntemleri'], ['kampanya', 'Kampanyalar'], ['personel', 'Çalışanlar & Yetkiler'], ['kapanan', 'Kapanan Hesaplar'], ['ozet', 'Gün Sonu Özeti'], ['cari', 'Cari Hesaplar'], ['menuqr', 'QR Menü'], ['trendyol', 'Trendyol'], ['ekekran', 'Ek Ekran'], ['entegrasyon', 'Entegrasyon'], ['ai', 'Yapay Zeka'], ['bulut', 'Club Bağlantısı'], ['menu', 'Menüyü Club\'tan Al'], ['clubsipay', 'Gel-Al / Paket Ayarı'], ['bildirim', 'Kategoriye göre bildirim'], ['kurye', 'Kurye'], ['veri', 'Yedek / Veri']];
// Ayarlar yan menüsü grupları (Müptela Club'tan gelen ayarlar ayrı kategori)
const NAV_GROUPS = [
  ['İşletme', 'gear', ['genel', 'alanlar', 'zamanrenk', 'fis', 'yazicilar', 'bildirim']],
  ['Ürünler & Satış', 'plus', ['kategoriler', 'urunler', 'opsiyon', 'odeme', 'kampanya']],
  ['Çalışanlar', 'user', ['personel']],
  ['Raporlar', 'star', ['kapanan', 'ozet', 'cari']],
  ['Müptela Club', 'pack', ['menu', 'clubsipay', 'kurye']],
  ['Entegrasyonlar', 'dots', ['menuqr', 'trendyol', 'ekekran', 'entegrasyon', 'ai']],
  ['Sistem', 'eye', ['veri']],
];
// Ayar bölümü -> gereken ince yetki(ler) (herhangi biri yeter)
const NEED = { bildirim: ['isletme'], genel: ['isletme'], fis: ['isletme'], zamanrenk: ['isletme'], yazicilar: ['isletme'], veri: ['isletme'], bulut: ['isletme'], menu: ['isletme', 'urun_duzenle'], clubsipay: ['isletme'], kurye: ['isletme'],
  alanlar: ['oturma_duzenle'], kategoriler: ['kategori_duzenle'], urunler: ['urun_duzenle'], opsiyon: ['urun_duzenle'], kampanya: ['urun_duzenle', 'fiyat_degistir'], odeme: ['odeme_yontem'],
  personel: ['calisan_duzenle'], cari: ['cari_duzenle'], kapanan: ['kapanan_duzenle', 'kapanan_sil'], ozet: ['gunsonu_kisitli', 'gunsonu_tum'],
  menuqr: ['entegrasyon'], trendyol: ['entegrasyon'], ekekran: ['entegrasyon'], entegrasyon: ['entegrasyon'], ai: ['entegrasyon'] };
const secOk = (k) => (NEED[k] || ['isletme']).some((p) => can2(p));
export const anySettings = () => Object.keys(NEED).some(secOk);

function autoStartRow() {
  const wrap = h('div');
  if (!isNative) return h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Bilgisayar açılınca programı otomatik başlat'), h('small', null, 'Yalnızca Windows kurulum programında çalışır.')));
  autostart().then((v) => { if (v === null) return; wrap.replaceChildren(rowSwitch('Bilgisayar açılınca programı otomatik başlat', 'Windows oturumu açılınca Müptela POS kendiliğinden açılır.', !!v, async (on) => { const r = await autostart(on); toast(r ? 'Otomatik başlatma açık.' : 'Otomatik başlatma kapalı.'); })); });
  return wrap;
}
const rowSwitch = (title, desc, checked, on) => h('div', { class: 'setrow' }, h('div', null, h('b', null, title), desc ? h('small', null, desc) : null), toggle(checked, on));
const swatch = (c) => h('span', { class: 'swatch', style: { background: `linear-gradient(135deg,${c.c1},${c.c2})` } }, c.image ? h('img', { src: c.image }) : c.code);
const inp = (v, onchange, props = {}) => { const i = h('input', { class: 'inp', value: v ?? '', ...props }); i.addEventListener('change', () => onchange(i.value)); return i; };
const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: val === v }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
function reorder(list, id, dir) { // list: sıralı dizi
  const ids = list.map((x) => x.id); const i = ids.indexOf(id); const j = i + dir; if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  mutate((d) => { const all = [...d.categories, ...d.items, ...d.payMethods, ...d.tables]; ids.forEach((k, n) => { const o = all.find((y) => y.id === k); if (o) o.order = n + 1; }); });
}

// ---------------- Genel ----------------
const setS = (k, v) => mutate((d) => { d.settings[k] = v; }, { silent: true });
const card = (title, ...kids) => h('div', { class: 'card' }, title ? h('b', { style: { display: 'block', marginBottom: '8px', fontSize: '16px' } }, title) : null, ...kids);
function secGenel() {
  const s = S();
  const info = h('div', { class: 'card' }, h('b', null, 'Program bilgisi'), h('div', { id: 'info', style: { color: 'var(--mut)', marginTop: '6px' } }, 'Yükleniyor…'));
  appInfo().then((i) => { const e = info.querySelector('#info'); if (e) e.textContent = `Sürüm ${i.version} · Veri dosyası: ${i.dataFile}`; });
  if (isNative) {
    const st = h('div', { id: 'updst', style: { marginTop: '8px', fontWeight: '700' } }, '');
    const paint = (u) => { if (u) st.textContent = u.text + (u.err ? '' : ''); };
    updStatus().then(paint);
    info.append(st, h('button', { class: 'btn', style: { marginTop: '8px' }, onclick: (ev) => { ev.target.disabled = true; st.textContent = 'Yeni sürüm aranıyor…'; updCheck().then((u) => { paint(u); ev.target.disabled = false; }); } }, 'Güncellemeyi şimdi denetle'));
  }
  return [
    card('İşletme bilgileri (fişte görünür)',
      h('div', { class: 'two' }, field('İşletme adı', inp(s.business, (v) => setS('business', v.trim() || s.business))), field('Kasiyer adı (giriş zorunlu değilken)', inp(s.staffName, (v) => setS('staffName', v.trim() || 'Kasa')))),
      h('div', { class: 'three' }, field('Adres', inp(s.address, (v) => setS('address', v.trim()))), field('Telefon', inp(s.phone, (v) => setS('phone', v.trim()))), field('Vergi no', inp(s.taxNo, (v) => setS('taxNo', v.trim()))))),
    card('Gün sonu saati',
      field('Gün kaçta biter / yeni gün kaçta başlar?', sel(Array.from({ length: 24 }, (_, i) => [String(i), hourText(i)]), String((pendingChange() || { hour: currentHour() }).hour), (v) => { if (setDayEnd(+v)) toast('Yeni gün sonu saati yarından itibaren geçerli olacak. Geçmiş raporlar değişmez.'); go(location.hash); })),
      h('div', { class: 'hint' }, `Şu an: gün ${hourText(currentHour())}'da başlıyor.` + (pendingChange() ? ` Yarından itibaren: ${hourText(pendingChange().hour)}.` : '') + ' Raporlar, Kapanan Hesaplar ve Gün Sonu Özeti bu saate göre hesaplanır; ayar değişince eski günler olduğu gibi kalır.')),
    card('Sesli uyarılar',
      field('Ödeme ve mutfak uyarı sesi', sel([['yok', 'Ses yok'], ['bip', 'Bip'], ['zil', 'Zil']], s.sound, (v) => { setS('sound', v); import('./sound.js').then((m) => m.playSound('odeme')); }))),
    card('Görünüm',
      rowSwitch('Karanlık mod', 'Göz yormayan koyu tema.', s.darkMode, (v) => { setS('darkMode', v); go(location.hash); }),
      rowSwitch('Renkli ürün kutuları', 'Kapalıysa ürünler tek renk görünür.', s.coloredTiles, (v) => setS('coloredTiles', v)),
      rowSwitch('Ürünleri liste görünümünde göster', 'Küçük kutular yerine alt alta liste.', s.listView, (v) => setS('listView', v)),
      rowSwitch('Animasyonlar', null, s.animations !== false, (v) => { setS('animations', v); go(location.hash); }),
      field('Yazı boyutu', sel([['90', '%90'], ['100', '%100'], ['110', '%110'], ['125', '%125'], ['150', '%150']], String(s.fontPct), (v) => { setS('fontPct', Number(v)); go(location.hash); }))),
    card('Sipariş ayarları',
      rowSwitch('Ürüne dokununca adet/not penceresini aç', 'Kapalıysa seçeneği olmayan ürün doğrudan 1 adet eklenir.', s.confirmPopup !== false, (v) => setS('confirmPopup', v)),
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Sipariş açıklaması (garson notu)'), h('small', null, 'Ürün eklerken açıklama kutusu: kapatılabilir, isteğe bağlı bırakılabilir ya da zorunlu yapılabilir.')), sel(MODES.map(([k, l]) => [k, k === 'kapali' ? 'Gösterme' : l.replace('Sor (boş geçilebilir)', 'İsteğe bağlı')]), s.lineNoteMode || 'istege', (v) => setS('lineNoteMode', v))),
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'İptallerde açıklama'), h('small', null, 'Hesap silme, satır silme ve ödeme geri alma sırasında sebep sorulur. Sebepler Loglar\'da görünür.')), sel(MODES, s.cancelReasonMode || 'kapali', (v) => setS('cancelReasonMode', v))),
      rowSwitch('Siparişi onayladıktan sonra açık masalara dön', 'Mutfağa gönderilince Açık Masalar ekranına geçer.', s.backAfterSend, (v) => setS('backAfterSend', v)),
      rowSwitch('Hızlı siparişte kişi sayısını sor', null, s.askGuests, (v) => setS('askGuests', v)),
      rowSwitch('Masadan çıkarken mutfağa/bara otomatik gönder', 'Yeni eklenen ürünler kategorisine bağlı yazıcıdan çıkar.', s.autoKitchen, (v) => setS('autoKitchen', v)),
      rowSwitch('Başka cihazdan verilen siparişleri bu kasadan yazdır', 'Telefon, web veya ikinci POS\'tan gelen siparişler bu bilgisayarın yazıcısından çıkar. Aynı yazıcıya bağlı tek kasada açık tutun.', s.printRemote !== false, (v) => setS('printRemote', v))),
    card('Otomasyon ve yazdırma',
      rowSwitch('Ödeme tamamlanınca hesabı otomatik kapat', 'Kapalıysa hesap açık kalır, "Hesabı Kapat" ile kapatırsınız.', s.autoClose !== false, (v) => setS('autoClose', v)),
      rowSwitch('Ödeme tamamlanınca fişi otomatik yazdır', null, s.autoReceipt, (v) => setS('autoReceipt', v)),
      autoStartRow(),
      rowSwitch('Yazdırmadan önce Windows yazdırma penceresini göster', 'Kapalıysa sessiz yazdırır.', s.askBeforePrint, (v) => setS('askBeforePrint', v)),
      rowSwitch('Mutfak fişinde fiyat göster', null, s.kitchenShowPrice, (v) => setS('kitchenShowPrice', v))),
    card('Adisyonda döviz karşılığı',
      h('p', { style: { color: 'var(--mut)', margin: '0 0 8px' } }, '1 dolar / 1 euro kaç ₺ olduğunu yazın; fişte toplamın karşılığı görünür. 0 = gösterme.'),
      h('div', { class: 'two' }, field('1 USD = ₺', inp(s.fx.usd || '', (v) => mutate((d) => { d.settings.fx.usd = Math.max(0, parseFloat(String(v).replace(',', '.')) || 0); }, { silent: true }), { inputmode: 'decimal' })), field('1 EUR = ₺', inp(s.fx.eur || '', (v) => mutate((d) => { d.settings.fx.eur = Math.max(0, parseFloat(String(v).replace(',', '.')) || 0); }, { silent: true }), { inputmode: 'decimal' })))),
    info];
}

// ---------------- Masa zaman renkleri ----------------
function secZamanRenk() {
  const steps = timeSteps(); const save = (l) => { const a = [...l].sort((x, y) => x.min - y.min); a[0].min = 0; mutate((d) => { d.settings.timeColors = a; if (a.length > 1) { d.settings.warnMin = a[1].min; d.settings.alertMin = a[a.length - 1].min; } }, { silent: true }); go(location.hash); };
  const out = [h('p', { class: 'lead' }, 'Açık masa kartı, son siparişten beri geçen süreye göre renk değiştirir. Her süre için dakikayı ve rengi seçin.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => { mutate((d) => { delete d.settings.timeColors; }, { silent: true }); go(location.hash); } }, '↺ Sıfırla'),
      steps.length < 8 ? h('button', { class: 'btn primary', onclick: () => save([...steps, { min: (steps[steps.length - 1].min || 30) + 15, color: PALETTE[8] }]) }, '+ Süre ekle') : null)];
  steps.forEach((st, i) => out.push(h('div', { class: 'card' },
    h('div', { class: 'tools', style: { justifyContent: 'space-between', margin: 0 } }, h('b', null, i === 0 ? 'Masa açıldığında (başlangıç rengi)' : 'Son siparişten beri geçen dakika'), h('span', { class: 'swatch', style: { background: st.color, width: '34px', height: '24px', borderRadius: '8px' } })),
    i === 0 ? null : h('div', { class: 'two' }, field('Dakika', inp(st.min, (v) => { const n = Math.max(1, parseInt(v) || 1); save(steps.map((x, k) => (k === i ? { ...x, min: n } : x))); }, { type: 'number', min: 1 })), h('div', null)),
    h('span', { class: 'fld-l' }, 'Renk seç'),
    h('div', { class: 'palette' }, PALETTE.map((c) => h('button', { type: 'button', class: 'pdot' + (c.toLowerCase() === st.color.toLowerCase() ? ' on' : ''), style: { background: c }, title: c, onclick: () => save(steps.map((x, k) => (k === i ? { ...x, color: c } : x))) })),
      h('input', { type: 'color', value: st.color, title: 'Başka renk', onchange: (e) => save(steps.map((x, k) => (k === i ? { ...x, color: e.target.value } : x))) })),
    i > 0 ? h('div', { class: 'tools' }, h('button', { class: 'btn sm danger', onclick: () => save(steps.filter((_, k) => k !== i)) }, 'Bu süreyi sil')) : null)));
  out.push(h('div', { class: 'card' }, h('b', null, 'Önizleme'), h('div', { class: 'tools' }, steps.map((st, i) => h('span', { class: 'pill', style: { background: st.color, color: '#fff', padding: '6px 12px', borderRadius: '10px', fontWeight: 700 } }, i === 0 ? '0 dk' : st.min + ' dk+')))));
  return out;
}

// ---------------- Alanlar / Masalar ----------------
function secAlanlar() {
  const d = getData(); const s = S();
  const out = [h('p', { class: 'lead' }, 'Alanlar sekme olarak görünür. Masaları alan alan ekleyin.')];
  out.push(h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: async () => { const n = await promptBox({ title: 'Yeni alan', label: 'Alan adı', placeholder: 'Örn. Teras' }); if (n && n.trim() && !s.areas.includes(n.trim())) mutate((x) => { x.settings.areas.push(n.trim()); }); } }, '+ Alan ekle')));
  for (const a of s.areas) {
    const tbs = d.tables.filter((t) => t.area === a).sort((p, q) => p.order - q.order);
    out.push(h('div', { class: 'card' },
      h('div', { class: 'tools' }, h('b', { style: { flex: 1, fontSize: '17px' } }, a, ' ', h('span', { class: 'tag' }, tbs.length + ' masa')),
        h('button', { class: 'btn sm', onclick: async () => { const n = await promptBox({ title: 'Alanı yeniden adlandır', label: 'Yeni ad', value: a }); if (n && n.trim() && !s.areas.includes(n.trim())) mutate((x) => { x.settings.areas = x.settings.areas.map((k) => (k === a ? n.trim() : k)); x.tables.forEach((t) => { if (t.area === a) { t.area = n.trim(); if (t.name === a || t.name.startsWith(a + ' ')) t.name = n.trim() + t.name.slice(a.length); } }); }); } }, 'Adı değiştir'),
        h('button', { class: 'btn sm', onclick: async () => { const n = await promptBox({ title: 'Masa ekle', label: 'Kaç masa eklensin?', value: '1', inputmode: 'numeric' }); const k = parseInt(n); if (!(k > 0 && k <= 100)) return; mutate((x) => { const ex = x.tables.filter((t) => t.area === a); const used = new Set(x.tables.map((t) => t.name)); let no = Math.max(ex.length, ...ex.map((t) => { const m = /(\d+)\s*$/.exec(t.name); return m ? +m[1] : 0; })); const mx = Math.max(0, ...x.tables.map((t) => t.order)); for (let i = 1; i <= k; i++) { do { no++; } while (used.has(`${a} ${no}`)); used.add(`${a} ${no}`); x.tables.push({ id: uid(), name: `${a} ${no}`, area: a, order: mx + i, active: true }); } }); } }, '+ Masa'),
        h('button', { class: 'btn sm danger', onclick: async () => { const open = d.tickets.some((t) => t.status === 'open' && tbs.some((b) => b.id === t.tableId)); if (open) { toast('Bu alanda açık hesap var.', 'err'); return; } if (await confirmBox(`"${a}" alanı ve masaları silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.settings.areas = x.settings.areas.filter((k) => k !== a); x.tables = x.tables.filter((t) => t.area !== a); }); } }, 'Alanı sil')),
      h('div', { class: 'chs' }, tbs.map((t) => h('button', { class: 'ch' + (t.active === false ? '' : ' on'), title: 'Tıkla: adı değiştir / sil', onclick: async () => { const n = await promptBox({ title: 'Masa adı', label: 'Ad (boş bırakıp Tamam = sil)', value: t.name }); if (n === null) return; if (!n.trim()) { if (d.tickets.some((k) => k.status === 'open' && k.tableId === t.id)) { toast('Masada açık hesap var.', 'err'); return; } mutate((x) => { x.tables = x.tables.filter((k) => k.id !== t.id); }); } else mutate((x) => { x.tables.find((k) => k.id === t.id).name = n.trim(); }); } }, t.name)))));
  }
  return out;
}

// ---------------- Kategoriler ----------------
function catModal(cat) {
  const c = cat ? clone(cat) : { id: uid(), name: '', code: '', c1: GRADIENTS[0][0], c2: GRADIENTS[0][1], image: '', order: 999, active: true, printerId: '', group: '' };
  const isNew = !cat; let codeTouched = !!cat;
  const body = h('div'); let m;
  const name = h('input', { class: 'inp', value: c.name, oninput: (e) => { c.name = e.target.value; if (!codeTouched) { c.code = codeOf(c.name); codeIn.value = c.code; } } });
  const codeIn = h('input', { class: 'inp', maxlength: 3, value: c.code, oninput: (e) => { codeTouched = true; c.code = e.target.value.toLocaleUpperCase('tr'); } });
  const file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onchange: async (e) => { const f = e.target.files[0]; if (f) { try { c.image = await fileToSmallDataUrl(f, 300); draw(); } catch (x) { toast(String(x.message || x), 'err'); } } } });
  function draw() {
    body.replaceChildren(
      h('div', { class: 'two' }, field('Kategori adı', name), field('Kısa kod (2 harf)', codeIn)),
      field('Ana grup (Yemek / İçecek… — sipariş ekranında kategoriler bu grubun altında toplanır)', h('div', null, (() => { const gs = [...new Set(['Yemekler', 'İçecekler', 'Tatlılar', 'Diğer', ...getData().categories.map((k) => (k.group || '').trim()).filter(Boolean)])]; const s2 = h('select', { class: 'inp' }, h('option', { value: '' }, '— Otomatik —'), ...gs.map((g) => h('option', { value: g, selected: g === c.group }, g)), h('option', { value: '__yeni' }, '+ Yeni grup…')); s2.addEventListener('change', async () => { if (s2.value === '__yeni') { const n = await promptBox({ title: 'Yeni grup', label: 'Grup adı', placeholder: 'Örn. Kahvaltı' }); c.group = (n || '').trim(); draw(); } else c.group = s2.value; }); return s2; })())),
      h('span', { class: 'fld-l' }, 'Renk'), h('div', { class: 'gradpick', style: { marginTop: '6px' } }, GRADIENTS.map(([a, b]) => h('button', { class: c.c1 === a && c.c2 === b ? 'on' : '', style: { background: `linear-gradient(135deg,${a},${b})` }, onclick: () => { c.c1 = a; c.c2 = b; draw(); } }))),
      h('div', { class: 'two' }, field('Renk 1', h('input', { type: 'color', value: c.c1, onchange: (e) => { c.c1 = e.target.value; draw(); } })), field('Renk 2', h('input', { type: 'color', value: c.c2, onchange: (e) => { c.c2 = e.target.value; draw(); } }))),
      h('div', { class: 'setrow' }, h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center' } }, swatch(c), h('span', null, 'Önizleme')), h('div', { class: 'tools', style: { margin: 0 } }, file, h('button', { class: 'btn sm', onclick: () => file.click() }, c.image ? 'Resmi değiştir' : 'Resim ekle'), c.image ? h('button', { class: 'btn sm', onclick: () => { c.image = ''; draw(); } }, 'Resmi kaldır') : null)),
      field('Bu kategorinin yazıcısı', sel([['', '— Varsayılan mutfak yazıcısı —'], ...getData().printers.map((p) => [p.id, p.name])], c.printerId, (v) => { c.printerId = v; }), 'Bu kategoriden sipariş girilince fiş bu yazıcıdan çıkar.'),
      rowSwitch('Satışta (menüde görünsün)', null, c.active !== false, (v) => { c.active = v; }));
  }
  draw();
  m = openModal({ title: isNew ? 'Yeni kategori' : 'Kategori düzenle', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => { if (!c.name.trim()) { toast('Ad yazın.', 'err'); return; } c.name = c.name.trim(); c.code = (c.code || codeOf(c.name)).slice(0, 3); mutate((d) => { const i = d.categories.findIndex((x) => x.id === c.id); if (i >= 0) d.categories[i] = c; else { c.order = Math.max(0, ...d.categories.map((x) => x.order)) + 1; d.categories.push(c); } }); m.close(); } }, 'Kaydet')] });
}
function secKategoriler() {
  const d = getData(); const cats = [...d.categories].sort((a, b) => a.order - b.order);
  return [h('p', { class: 'lead' }, 'Her kategori için renk, kısa kod, resim, sıra ve yazıcı ayarlayın.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => catModal(null) }, '+ Kategori ekle')),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['', 'Kategori', 'Grup', 'Ürün', 'Yazıcı', 'Sıra', ''].map((x) => h('th', null, x)))),
      h('tbody', null, cats.map((c, i) => h('tr', { class: c.active === false ? 'off' : '' }, h('td', null, swatch(c)), h('td', null, h('b', null, c.name)), h('td', null, c.group || '—'),
        h('td', null, d.items.filter((x) => x.categoryId === c.id).length), h('td', null, (printerById(c.printerId) || {}).name || '—'),
        h('td', null, h('button', { class: 'btn sm', onclick: () => reorder(cats, c.id, -1) }, '↑'), ' ', h('button', { class: 'btn sm', onclick: () => reorder(cats, c.id, 1) }, '↓')),
        h('td', { style: { textAlign: 'right' } }, h('button', { class: 'btn sm', onclick: () => catModal(c) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => { const n = d.items.filter((x) => x.categoryId === c.id).length; if (await confirmBox(`"${c.name}" kategorisi${n ? ' ve içindeki ' + n + ' ürün' : ''} silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.categories = x.categories.filter((k) => k.id !== c.id); x.items = x.items.filter((k) => k.categoryId !== c.id); }); } }, 'Sil')))))))];
}

// ---------------- Ürünler ----------------
const groupsToText = (gs) => (gs || []).map((g) => `# ${g.name}${g.required ? ' *' : ''}${g.multiple ? ' +' : ''}\n` + g.choices.map((c) => c.name + (c.extraKurus ? ' | ' + (c.extraKurus / 100) : '')).join('\n')).join('\n\n');
function textToGroups(t) {
  const gs = []; let g = null;
  for (const raw of String(t).split('\n')) {
    const line = raw.trim(); if (!line) continue;
    if (line.startsWith('#')) { let n = line.slice(1).trim(); const required = n.includes('*'); const multiple = n.includes('+'); n = n.replace(/[*+]/g, '').trim(); g = { name: n || 'Seçenek', required, multiple, choices: [] }; gs.push(g); }
    else { if (!g) { g = { name: 'Seçenek', required: false, multiple: false, choices: [] }; gs.push(g); } const [nm, ex] = line.split('|'); const k = ex ? parseTL(ex) : 0; g.choices.push({ name: nm.trim(), extraKurus: Number.isFinite(k) ? k : 0 }); }
  }
  return gs.filter((x) => x.choices.length);
}
function itemModal(item, catId) {
  const it = item ? clone(item) : { id: uid(), name: '', categoryId: catId || (getData().categories[0] || {}).id, priceKurus: 0, image: '', vat: 10, costKurus: 0, active: true, available: true, options: [], order: 999, fav: false, barcode: '', stock: null, portions: false };
  const isNew = !item; const body = h('div'); let m;
  const file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onchange: async (e) => { const f = e.target.files[0]; if (f) { try { it.image = await fileToSmallDataUrl(f, 420); draw(); } catch (x) { toast(String(x.message || x), 'err'); } } } });
  const opt = h('textarea', { class: 'inp', rows: 8, placeholder: '# Şeker *\nSade\nAz şekerli\nŞekerli\n\n# Ekstra +\nSüt | 5\nKaramel | 10' }, groupsToText(it.options));
  const price = h('input', { class: 'inp', inputmode: 'decimal', value: it.priceKurus ? (it.priceKurus / 100).toString().replace('.', ',') : '', oninput: (e) => { const v = parseTL(e.target.value); it.priceKurus = Number.isFinite(v) ? v : 0; } });
  const nm = h('input', { class: 'inp', value: it.name, oninput: (e) => { it.name = e.target.value; } });
  function draw() {
    body.replaceChildren(
      h('div', { class: 'two' }, field('Ürün adı', nm), field('Fiyat (₺)', price)),
      field('Kategori (ana grubuyla)', (() => { const cs = [...getData().categories].sort((a, b) => a.order - b.order); const gs = [...new Set(cs.map((c) => c.group || 'Diğer'))]; const s2 = h('select', { class: 'inp' }, gs.map((g) => h('optgroup', { label: g }, cs.filter((c) => (c.group || 'Diğer') === g).map((c) => h('option', { value: c.id, selected: c.id === it.categoryId }, c.name))))); s2.addEventListener('change', () => { it.categoryId = s2.value; }); return s2; })()),
      h('div', { class: 'setrow' }, h('div', { class: 'tools', style: { margin: 0 } }, file, it.image ? h('img', { src: it.image, style: { width: '64px', height: '64px', objectFit: 'cover', borderRadius: '10px' } }) : h('span', { class: 'tag' }, 'Resim yok'), h('button', { class: 'btn sm', onclick: () => file.click() }, it.image ? 'Resmi değiştir' : 'Resim ekle'), it.image ? h('button', { class: 'btn sm', onclick: () => { it.image = ''; draw(); } }, 'Kaldır') : null)),
      field('Açıklama (QR menüde görünür)', h('div', { class: 'tools', style: { margin: 0 } }, h('input', { class: 'inp', id: 'it-desc', value: it.desc || '', placeholder: 'Örn. Taze çekilmiş, süt köpüklü', oninput: (e) => { it.desc = e.target.value; } }), S().aiKey ? h('button', { class: 'btn sm', onclick: async (e) => { if (!it.name.trim()) { toast('Önce ürün adını yazın.', 'err'); return; } e.target.disabled = true; const r = await aiDescribe(it.name, (getData().categories.find((c) => c.id === it.categoryId) || {}).name); e.target.disabled = false; if (r.ok) { it.desc = r.text.trim(); const i = document.getElementById('it-desc'); if (i) i.value = it.desc; } else toast(r.error, 'err'); } }, 'YZ yaz') : null)),
      h('div', { class: 'two' }, field('Barkod', h('input', { class: 'inp', value: it.barcode || '', oninput: (e) => { it.barcode = e.target.value.trim(); } })), field('Stok adedi (boş = takip yok)', h('input', { class: 'inp', inputmode: 'numeric', value: it.stock == null ? '' : it.stock, oninput: (e) => { const n = parseInt(e.target.value); it.stock = Number.isFinite(n) ? n : null; } }))),
      rowSwitch('Favori ürün (Favoriler sekmesinde görünür)', null, !!it.fav, (v) => { it.fav = v; }),
      rowSwitch('Porsiyon seçimi (1 / 1,5 / yarım)', null, !!it.portions, (v) => { it.portions = v; }),
      getData().optionTemplates.length ? field('Hazır seçenek grubu ekle', sel([['', 'Seçin…'], ...getData().optionTemplates.map((t) => [t.id, t.name])], '', (v) => { const t = getData().optionTemplates.find((q) => q.id === v); if (t) { opt.value = (opt.value.trim() ? opt.value.trim() + '\n\n' : '') + groupsToText([t]); } })) : null,
      h('div', { class: 'card', style: { background: 'var(--card2, #f7f3e8)' } },
        h('b', null, 'Müşteriye sorulacak sorular (bu ürüne özel)'),
        h('p', { class: 'lead', style: { margin: '4px 0 8px' } }, 'Ürün sepete eklenirken bu sorular çıkar. Örnek: "Kahveniz nasıl olsun?" → Sade / Orta / Şekerli.'),
        h('div', { class: 'tools', style: { margin: '0 0 8px' } },
          h('button', { class: 'btn sm', onclick: () => { opt.value = (opt.value.trim() ? opt.value.trim() + '\n\n' : '') + '# Soru adı *\nSeçenek 1\nSeçenek 2\nSeçenek 3'; opt.focus(); } }, '+ Zorunlu soru ekle (tek seçim)'),
          h('button', { class: 'btn sm', onclick: () => { opt.value = (opt.value.trim() ? opt.value.trim() + '\n\n' : '') + '# Ekstralar +\nSüt | 5\nKaramel | 10'; opt.focus(); } }, '+ İsteğe bağlı ekstra ekle (çoklu seçim, ek ücretli)')),
        opt,
        h('small', { style: { color: 'var(--mut)' } }, '"# Soru adı" başlıktır. Sonuna * koyarsanız cevap zorunlu olur, + koyarsanız birden fazla seçilebilir. Her satır bir seçenektir; ek ücret için "Ad | 5" yazın.')),
      rowSwitch('Satışta', null, it.active !== false, (v) => { it.active = v; }), rowSwitch('Stokta var (kapatılırsa satılamaz)', null, it.available !== false, (v) => { it.available = v; }));
  }
  draw();
  m = openModal({ title: isNew ? 'Yeni ürün' : 'Ürünü düzenle', wide: true, body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => { if (!it.name.trim()) { toast('Ad yazın.', 'err'); return; } if (!it.categoryId) { toast('Önce kategori ekleyin.', 'err'); return; } it.name = it.name.trim(); it.options = textToGroups(opt.value); mutate((d) => { const i = d.items.findIndex((x) => x.id === it.id); if (i >= 0) d.items[i] = it; else { it.order = Math.max(0, ...d.items.map((x) => x.order || 0)) + 1; d.items.push(it); } }); m.close(); } }, 'Kaydet')] });
}
let prodCat = '';
function secUrunler() {
  const d = getData(); const cats = [...d.categories].sort((a, b) => a.order - b.order);
  if (!prodCat || !cats.some((c) => c.id === prodCat)) prodCat = cats[0] ? cats[0].id : '';
  const items = d.items.filter((i) => i.categoryId === prodCat).sort((a, b) => (a.order || 0) - (b.order || 0));
  return [h('p', { class: 'lead' }, 'Ürünleri kategoriye göre düzenleyin; fiyat, resim ve seçenek grupları (şeker, boy, ekstra…) buradan.'),
    h('div', { class: 'tools' }, sel(cats.map((c) => [c.id, c.name]), prodCat, (v) => { prodCat = v; go(location.hash); }), h('button', { class: 'btn primary', onclick: () => itemModal(null, prodCat) }, '+ Ürün ekle')),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['', 'Ürün', 'Fiyat', 'Seçenek', 'Satışta', 'Sıra', ''].map((x) => h('th', null, x)))),
      h('tbody', null, items.map((i) => h('tr', { class: i.active === false ? 'off' : '' }, h('td', null, i.image ? h('img', { src: i.image, style: { width: '38px', height: '38px', objectFit: 'cover', borderRadius: '8px' } }) : ''), h('td', null, h('b', null, i.name)), h('td', null, tl(i.priceKurus)), h('td', null, (i.options || []).map((g) => g.name).join(', ') || '—'),
        h('td', null, toggle(i.available !== false, (v) => mutate((x) => { x.items.find((k) => k.id === i.id).available = v; }, { silent: true }))),
        h('td', null, h('button', { class: 'btn sm', onclick: () => reorder(items, i.id, -1) }, '↑'), ' ', h('button', { class: 'btn sm', onclick: () => reorder(items, i.id, 1) }, '↓')),
        h('td', { style: { textAlign: 'right' } }, h('button', { class: 'btn sm', onclick: () => itemModal(i) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`"${i.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.items = x.items.filter((k) => k.id !== i.id); }); } }, 'Sil')))))),
      !items.length ? h('div', { class: 'hint' }, 'Bu kategoride ürün yok.') : null)];
}

// ---------------- Ödeme yöntemleri ----------------
function secOdeme() {
  const ms = sortedMethods(true);
  return [h('p', { class: 'lead' }, 'Ödeme ekranında görünen yöntemler. "Tür" fişte ve muhasebede nasıl sayılacağını belirler. "Açıklama": ödeme alırken sebep sorulsun mu. "Gelir değil": açıkken bu yöntemle alınan tutar raporlarda ciroya yazılmaz (örn. İkram). "Çalışanlar": bu yöntemi kimler kullanabilir.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => mutate((d) => { d.payMethods.push({ id: uid(), name: 'Yeni yöntem', kind: 'diger', active: true, order: Math.max(0, ...d.payMethods.map((x) => x.order)) + 1 }); }) }, '+ Yöntem ekle')),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ad', 'Tür', 'Açıklama', 'Gelir değil', 'Çalışanlar', 'Açık', 'Sıra', ''].map((x) => h('th', null, x)))),
      h('tbody', null, ms.map((m) => h('tr', { class: m.active === false ? 'off' : '' }, h('td', null, inp(m.name, (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).name = v.trim() || m.name; }, { silent: true }))),
        h('td', null, sel(PAY_KINDS.map((k) => [k.id, k.label]), m.kind, (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).kind = v; }, { silent: true }))),
        h('td', null, sel([['yok', 'Sorma'], ['istege', 'İsteğe bağlı'], ['zorunlu', 'Zorunlu']], m.reasonMode || (m.kind === 'ikram' ? 'istege' : 'yok'), (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).reasonMode = v; }, { silent: true }))),
        h('td', null, toggle(m.noRevenue != null ? !!m.noRevenue : m.kind === 'ikram', (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).noRevenue = v; }))),
        h('td', null, h('button', { class: 'btn sm', onclick: () => staffPick(m) }, Array.isArray(m.staffIds) && m.staffIds.length ? m.staffIds.length + ' çalışan' : 'Tüm çalışanlar')),
        h('td', null, toggle(m.active !== false, (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).active = v; }))),
        h('td', null, h('button', { class: 'btn sm', onclick: () => reorder(ms, m.id, -1) }, '↑'), ' ', h('button', { class: 'btn sm', onclick: () => reorder(ms, m.id, 1) }, '↓')),
        h('td', null, h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`"${m.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((d) => { d.payMethods = d.payMethods.filter((k) => k.id !== m.id); }); } }, 'Sil')))))))];
}

async function staffPick(m) {
  let list = [];
  try { list = S().cloudSync && cloudOn() ? (await cloudStaffList()).map((x) => ({ id: x.uid || x.id, name: x.name })) : getData().staff.filter((x) => x.active !== false).map((x) => ({ id: x.id, name: x.name })); } catch { list = getData().staff.map((x) => ({ id: x.id, name: x.name })); }
  const cur = new Set(m.staffIds || []); const body = h('div');
  const all = h('label', { style: { display: 'flex', gap: '8px', padding: '8px 0', fontWeight: 700 } }, h('input', { type: 'radio', name: 'sp', checked: !cur.size }), 'Tüm çalışanlar');
  body.append(all);
  const boxes = list.map((x) => { const cb = h('input', { type: 'checkbox', checked: cur.has(x.id) }); body.append(h('label', { style: { display: 'flex', gap: '8px', padding: '6px 0' } }, cb, x.name)); return [x.id, cb]; });
  body.append(h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => { const ids = boxes.filter(([, cb]) => cb.checked).map(([id]) => id); mutate((d) => { d.payMethods.find((k) => k.id === m.id).staffIds = ids; }); mo.close(); } }, 'Kaydet')));
  const mo = openModal({ title: m.name + ' — kimler kullanabilir?', body });
}

// ---------------- Yazıcılar ----------------
async function printerModal(p) {
  const pr = p ? clone(p) : { id: uid(), name: '', type: 'windows', deviceName: '', ip: '', port: 9100, paperMm: 80, copies: 1, codePage: 13, active: true };
  const wins = await listPrinters();
  const body = h('div'); let m;
  const D0 = getData(); const S0 = S();
  const role = { rec: S0.receiptPrinterId === pr.id, kit: S0.defaultKitchenPrinterId === pr.id, cats: new Set(D0.categories.filter((c) => c.printerId === pr.id).map((c) => c.id)) };
  function draw() {
    body.replaceChildren(
      field('Yazıcı adı (ör. Mutfak, Bar, Kasa)', h('input', { class: 'inp', value: pr.name, oninput: (e) => { pr.name = e.target.value; } })),
      field('Bağlantı türü', sel([['windows', 'Windows yazıcısı (USB / kurulu sürücü)'], ['network', 'Ağ yazıcısı (IP, ESC/POS)']], pr.type, (v) => { pr.type = v; draw(); })),
      pr.type === 'windows'
        ? field('Windows yazıcısı', sel([['', '— Seçin —'], ...wins.map((w) => [w.name, (w.displayName || w.name) + (w.isDefault ? ' (varsayılan)' : '')])], pr.deviceName, (v) => { pr.deviceName = v; if (!pr.name) { pr.name = v; draw(); } }), 'Liste boşsa yazıcı sürücüsünü Windows\'a kurduğunuzdan emin olun.')
        : h('div', { class: 'two' }, field('IP adresi', h('input', { class: 'inp', value: pr.ip, placeholder: '192.168.1.50', oninput: (e) => { pr.ip = e.target.value.trim(); } })), field('Port', h('input', { class: 'inp', type: 'number', value: pr.port, oninput: (e) => { pr.port = parseInt(e.target.value) || 9100; } }))),
      h('div', { class: 'three' }, field('Kağıt genişliği', sel([['58', '58 mm'], ['80', '80 mm']], String(pr.paperMm), (v) => { pr.paperMm = Number(v); })), field('Kopya sayısı', h('input', { class: 'inp', type: 'number', min: 1, max: 5, value: pr.copies, oninput: (e) => { pr.copies = Math.max(1, parseInt(e.target.value) || 1); } })), pr.type === 'network' ? field('Karakter tablosu (Türkçe)', h('input', { class: 'inp', type: 'number', value: pr.codePage, oninput: (e) => { pr.codePage = parseInt(e.target.value) || 13; } }), 'Çoğu yazıcıda 13 (CP857). Harfler bozuksa 19 deneyin.') : h('div')),
      pr.type === 'windows' ? h('div', { class: 'card', style: { margin: '10px 0' } }, h('b', null, 'Fiş görünümü'), h('small', { class: 'hint', style: { display: 'block' } }, 'Sağ taraf kesiliyorsa "Yazdırılabilir genişlik"i küçültün (80 mm kağıt için 72 önerilir).'),
        rowSwitch('Çalışan isimlerini göster', null, pr.showStaff !== false, (v) => { pr.showStaff = v; }),
        rowSwitch('Sipariş notlarını gizle', null, !!pr.hideNotes, (v) => { pr.hideNotes = v; }),
        rowSwitch('Ek seçenekleri gizle', null, !!pr.hideOptions, (v) => { pr.hideOptions = v; }),
        rowSwitch('Fiyat gizle', 'Satır fiyatları bu yazıcının fişinde görünmez.', !!pr.hidePrice, (v) => { pr.hidePrice = v; }),
        h('div', { class: 'three' }, field('Yazdırılabilir genişlik (mm)', h('input', { class: 'inp', type: 'number', value: pr.safeMm ?? (pr.paperMm >= 80 ? 72 : 52), oninput: (e) => { const v = parseFloat(e.target.value); pr.safeMm = Number.isFinite(v) ? Math.max(0, (pr.paperMm || 80) - v) : ''; } })), field('Yazı boyutu (px)', h('input', { class: 'inp', type: 'number', value: pr.fontPx ?? 12, oninput: (e) => { pr.fontPx = Number(e.target.value) || 12; } })), field('Kenar boşluğu (mm)', h('input', { class: 'inp', type: 'number', value: pr.sideMm ?? 0, oninput: (e) => { pr.sideMm = Number(e.target.value) || 0; } }))),
        h('div', { class: 'two' }, field('Alt boşluk (mm)', h('input', { class: 'inp', type: 'number', value: pr.bottomMm ?? 0, oninput: (e) => { pr.bottomMm = Number(e.target.value) || 0; } })), h('div', null)),
        field('Üst kısım (HTML olabilir)', h('textarea', { class: 'inp', rows: 2, value: pr.headerHtml || '', oninput: (e) => { pr.headerHtml = e.target.value; } })), field('Alt kısım (HTML olabilir)', h('textarea', { class: 'inp', rows: 2, value: pr.footerHtml || '', oninput: (e) => { pr.footerHtml = e.target.value; } }))) : null,
      h('div', { class: 'card', style: { margin: '10px 0' } }, h('b', null, 'Bu yazıcı ne yazdırsın?'),
        rowSwitch('Adisyon / fiş yazıcısı (kasa)', 'Hesap fişleri bu yazıcıdan çıkar.', role.rec, (v) => { role.rec = v; }),
        rowSwitch('Varsayılan mutfak yazıcısı', 'Yazıcısı seçilmemiş kategoriler bu yazıcıdan çıkar.', role.kit, (v) => { role.kit = v; }),
        h('small', { class: 'hint', style: { display: 'block', margin: '8px 0 4px' } }, 'Mutfak/bar fişi bu yazıcıdan çıkacak kategoriler:'),
        h('div', { class: 'chs' }, [...D0.categories].sort((a, b) => a.order - b.order).map((c) => h('button', { type: 'button', class: 'ch' + (role.cats.has(c.id) ? ' on' : ''), onclick: (e) => { if (role.cats.has(c.id)) role.cats.delete(c.id); else role.cats.add(c.id); e.currentTarget.classList.toggle('on'); } }, c.name)))),
      rowSwitch('Kullanımda', null, pr.active !== false, (v) => { pr.active = v; }));
  }
  draw();
  const save = () => { if (!pr.name.trim()) { toast('Yazıcıya bir ad verin.', 'err'); return false; } if (pr.type === 'windows' && !pr.deviceName) { toast('Windows yazıcısını seçin.', 'err'); return false; } if (pr.type === 'network' && !pr.ip) { toast('IP adresi yazın.', 'err'); return false; } pr.name = pr.name.trim(); mutate((d) => { const i = d.printers.findIndex((x) => x.id === pr.id); if (i >= 0) d.printers[i] = pr; else d.printers.push(pr); if (role.rec) d.settings.receiptPrinterId = pr.id; else if (d.settings.receiptPrinterId === pr.id) d.settings.receiptPrinterId = ''; if (role.kit) d.settings.defaultKitchenPrinterId = pr.id; else if (d.settings.defaultKitchenPrinterId === pr.id) d.settings.defaultKitchenPrinterId = ''; d.categories.forEach((c) => { if (role.cats.has(c.id)) c.printerId = pr.id; else if (c.printerId === pr.id) c.printerId = ''; }); }); return true; };
  m = openModal({ title: p ? 'Yazıcıyı düzenle' : 'Yazıcı ekle', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn gold', onclick: async () => { if (!save()) return; const r = await testPrint(pr); toast(r.ok ? 'Deneme fişi gönderildi.' : 'Hata: ' + r.error, r.ok ? 'ok' : 'err'); } }, 'Kaydet + Deneme fişi'), h('button', { class: 'btn primary', onclick: () => { if (save()) m.close(); } }, 'Kaydet')] });
}
function secYazicilar() {
  const d = getData(); const s = S();
  const catsOf = (p) => d.categories.filter((c) => c.printerId === p.id).sort((x, y) => x.order - y.order);
  const unrouted = d.categories.filter((c) => !c.printerId);
  const delP = async (p) => { if (await confirmBox(`"${p.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.printers = x.printers.filter((k) => k.id !== p.id); x.categories.forEach((c) => { if (c.printerId === p.id) c.printerId = ''; }); if (x.settings.receiptPrinterId === p.id) x.settings.receiptPrinterId = ''; if (x.settings.defaultKitchenPrinterId === p.id) x.settings.defaultKitchenPrinterId = ''; }); };
  const test = async (p) => { const r = await testPrint(p); toast(r.ok ? 'Deneme fişi gönderildi.' : 'Hata: ' + r.error, r.ok ? 'ok' : 'err'); };
  const pcard = (p) => h('div', { class: 'card prn' + (p.active === false ? ' off' : '') },
    h('div', { class: 'prn-h' }, h('div', null, icon('print'), ' ', h('b', null, p.name), p.active === false ? h('span', { class: 'tag' }, 'Pasif') : null),
      h('div', { class: 'tools', style: { margin: 0 } }, h('button', { class: 'btn sm', onclick: () => test(p) }, 'Deneme fişi'), h('button', { class: 'btn sm', onclick: () => printerModal(p) }, 'Düzenle'), h('button', { class: 'btn sm danger', onclick: () => delP(p) }, 'Sil'))),
    h('div', { class: 'hint' }, (p.type === 'network' ? `Ağ yazıcısı · ${p.ip}:${p.port}` : `Windows · ${p.deviceName}`) + ` · ${p.paperMm} mm · ${p.copies || 1} kopya`),
    h('div', { class: 'tools' },
      s.receiptPrinterId === p.id ? h('span', { class: 'tag', style: { background: '#2e9e63', color: '#fff' } }, 'Adisyon / fiş') : null,
      s.defaultKitchenPrinterId === p.id ? h('span', { class: 'tag', style: { background: '#E08E1B', color: '#fff' } }, 'Varsayılan mutfak') : null,
      ...catsOf(p).map((c) => h('span', { class: 'tag' }, c.name)),
      (s.receiptPrinterId !== p.id && s.defaultKitchenPrinterId !== p.id && !catsOf(p).length) ? h('small', { class: 'hint' }, 'Henüz görev atanmadı. Düzenle › "Bu yazıcı ne yazdırsın?"') : null));
  return [h('p', { class: 'lead' }, 'Yazıcıları ekleyin; her yazıcının adisyon mu, mutfak mı, hangi kategorileri yazdıracağını yazıcının kendi ekranından seçin.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => printerModal(null) }, '+ Yazıcı ekle')),
    d.printers.length ? d.printers.map(pcard) : h('div', { class: 'card hint' }, 'Henüz yazıcı eklenmedi.'),
    (d.printers.length && unrouted.length) ? h('div', { class: 'card' }, h('b', null, 'Yazıcısı seçilmemiş kategoriler'), h('div', { class: 'hint' }, s.defaultKitchenPrinterId ? 'Bunlar varsayılan mutfak yazıcısından çıkar: ' : 'Bunlar yazdırılmaz (varsayılan mutfak yazıcısı seçilmedi): ', unrouted.map((c) => c.name).join(', '))) : null].filter(Boolean);
}

// ---------------- Fiş şablonu ----------------
function secFis() {
  const s = S();
  const frame = h('iframe', { title: 'Önizleme' });
  const rt = h('textarea', { class: 'inp', rows: 14, style: { fontFamily: 'Consolas,monospace', fontSize: '12.5px' } }, s.receiptTemplate);
  const kt = h('textarea', { class: 'inp', rows: 10, style: { fontFamily: 'Consolas,monospace', fontSize: '12.5px' } }, s.kitchenTemplate);
  let which = 'receipt';
  const upd = () => {
    const v = sampleReceiptVars();
    frame.srcdoc = which === 'receipt' ? previewHtml(rt.value, v, s.receiptWidthMm) : htmlDoc(renderTemplate(kt.value, kitchenVars({ no: 14, name: 'Çim Bahçe 1', staff: s.staffName, note: 'Acele lütfen' }, [{ qty: 2, name: 'Çay', options: [{ choice: 'Demli', extraKurus: 0 }], note: '', priceKurus: 4000 }, { qty: 1, name: 'Türk Kahvesi Fincan', options: [{ choice: 'Orta', extraKurus: 0 }], note: 'Yanında su', priceKurus: 10000 }], 'MUTFAK')), s.receiptWidthMm);
  };
  const save = () => mutate((d) => { d.settings.receiptTemplate = rt.value; d.settings.kitchenTemplate = kt.value; }, { silent: true });
  rt.addEventListener('input', () => { save(); upd(); }); kt.addEventListener('input', () => { save(); upd(); });
  const tabs = h('div', { class: 'tools' });
  const drawTabs = () => tabs.replaceChildren(h('button', { class: 'btn' + (which === 'receipt' ? ' primary' : ''), onclick: () => { which = 'receipt'; drawTabs(); upd(); rt.parentElement.style.display = ''; kt.parentElement.style.display = 'none'; } }, 'Müşteri fişi'), h('button', { class: 'btn' + (which === 'kitchen' ? ' primary' : ''), onclick: () => { which = 'kitchen'; drawTabs(); upd(); rt.parentElement.style.display = 'none'; kt.parentElement.style.display = ''; } }, 'Mutfak / bar fişi'));
  drawTabs();
  setTimeout(() => { kt.parentElement.style.display = 'none'; upd(); }, 0);
  return [h('p', { class: 'lead' }, 'Fişin görünümünü düzenleyin. Sağda canlı önizleme var.'),
    h('div', { class: 'card' }, h('div', { class: 'three' }, field('Üst yazı (adres vb.)', inp(s.receiptHeader, (v) => { mutate((d) => { d.settings.receiptHeader = v; }, { silent: true }); upd(); })), field('Alt yazı', inp(s.receiptFooter, (v) => { mutate((d) => { d.settings.receiptFooter = v; }, { silent: true }); upd(); })), field('Kağıt genişliği (mm)', sel([['58', '58'], ['80', '80']], String(s.receiptWidthMm), (v) => { mutate((d) => { d.settings.receiptWidthMm = Number(v); }, { silent: true }); upd(); })))),
    tabs,
    h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '14px' } },
      h('div', null, h('div', null, field('Müşteri fişi şablonu', rt)), h('div', null, field('Mutfak fişi şablonu', kt)),
        h('div', { class: 'tools' }, h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Şablonlar varsayılana dönsün mü?')) { rt.value = DEFAULT_RECEIPT; kt.value = DEFAULT_KITCHEN; save(); upd(); } } }, 'Varsayılana döndür')),
        h('small', { style: { color: 'var(--mut)', lineHeight: 1.6 } }, 'Değişkenler: ', ...['business', 'header', 'footer', 'date', 'time', 'ticketNo', 'tableName', 'staff', 'subtotal', 'discount', 'total', 'paid', 'change', 'remaining', 'station', 'note'].map((k) => [h('code', { class: 'k' }, '{{' + k + '}}'), ' ']), h('br'), 'Listeler: ', h('code', { class: 'k' }, '{{#each lines}}…{{/each}}'), ' (qty, name, total, options, note) · ', h('code', { class: 'k' }, '{{#each payments}}'), ' (name, amount) · koşul: ', h('code', { class: 'k' }, '{{#if değişken}}…{{/if}}'), ' · sınıflar: c b big small row ind')),
      h('div', { class: 'preview' }, frame))];
}

// ---------------- Gün sonu özeti ----------------
function secOzet() {
  const d = getData(); const today = dayKey();
  const closed = d.tickets.filter((t) => t.status === 'closed' && dayKey(t.closedAt || t.openedAt) === today);
  const by = {}; let tot = 0;
  closed.forEach((t) => t.payments.forEach((p) => { const k = p.kind === 'cari' ? 'Cari' : (p.methodName || 'Diğer').split(' – ')[0]; by[k] = (by[k] || 0) + p.amountKurus; tot += p.amountKurus; }));
  const open = d.tickets.filter((t) => t.status === 'open');
  const bd = bizDay(Date.now()); const a0 = bd.start; const b0 = bd.end;
  const cn = realCancels(d).filter((c) => c.at >= a0 && c.at < b0); const cnTot = cn.reduce((a, c) => a + (c.amountKurus || 0), 0);
  const dl = can('ust') ? allDeletes(d).filter((c) => c.at >= a0 && c.at < b0) : []; const dlTot = dl.reduce((a, c) => a + (c.amountKurus || 0), 0);
  return [h('p', { class: 'lead' }, `${dateText()} — bugün kapanan hesaplar`),
    h('div', { class: 'card', style: { cursor: 'pointer' }, title: 'İptalleri aç', onclick: () => showCancels(a0, b0, 'iptal') }, h('div', { class: 'kv', style: { color: '#B3382C' } }, h('b', null, `İptaller (${cn.length})`), h('b', null, '−' + tl(cnTot))), can('ust') ? h('div', { class: 'kv', style: { color: '#B3382C' }, onclick: (e) => { e.stopPropagation(); showCancels(a0, b0, 'silinen'); } }, h('span', null, `Silinen hesaplar (${dl.length})`), h('b', null, tl(dlTot))) : null, h('div', { class: 'hint' }, 'Tahsilat toplamına iptaller dahil değildir.')),
    h('div', { class: 'card' }, h('div', { class: 'kv big' }, h('span', null, 'Toplam tahsilat'), h('span', null, tl(tot))), h('div', { class: 'kv' }, h('span', null, 'Kapanan hesap'), h('span', null, closed.length)), h('div', { class: 'kv' }, h('span', null, 'Hâlâ açık hesap'), h('span', null, open.length)),
      Object.entries(by).map(([k, v]) => h('div', { class: 'kv' }, h('span', null, k), h('b', null, tl(v))))),
    h('div', { class: 'card' }, h('b', null, 'Kapanan hesaplar'), h('table', { class: 'tbl' }, h('tbody', null, closed.map((t) => h('tr', null, h('td', null, '#' + t.no), h('td', null, t.name), h('td', null, timeText(t.closedAt || t.openedAt)), h('td', null, tl(t.payments.reduce((a, p) => a + p.amountKurus, 0))))))), !closed.length ? h('div', { class: 'hint' }, 'Bugün kapanan hesap yok.') : null)];
}

// ---------------- Kapanan hesaplar ----------------
function secKapanan() { return renderClosed(); }

// ---------------- Cari ----------------
function cariBal(c) { return c.entries.reduce((a, e) => a + e.amountKurus, 0); }
async function cariTahsilat(c) {
  const ms = sortedMethods().filter((m) => m.kind !== 'cari' && m.kind !== 'ikram'); if (!ms.length) { toast('Tahsilat için ödeme yöntemi tanımlı değil.', 'err'); return; }
  const bal = cariBal(c); let sel = ms.find((m) => m.kind === 'nakit') || ms[0]; let mo;
  const amt = h('input', { class: 'inp', inputmode: 'decimal', placeholder: 'Tutar (₺)', value: bal > 0 ? String(bal / 100).replace('.', ',') : '', style: { textAlign: 'center', fontSize: '22px', fontWeight: '800' } });
  const wrap = h('div', { class: 'tools', style: { flexWrap: 'wrap', margin: '10px 0' } });
  const draw = () => wrap.replaceChildren(...ms.map((m) => h('button', { class: 'btn' + (m.id === sel.id ? ' primary' : ''), onclick: () => { sel = m; draw(); } }, m.name)));
  draw();
  const body = h('div', null, h('div', { class: 'hint', style: { textAlign: 'left' } }, `${c.name} — güncel borç: ${tl(bal)}`), amt, h('b', null, 'Nasıl alındı?'), wrap,
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => {
      const k = parseTL(amt.value); if (!(k > 0)) { toast('Geçerli tutar yazın.', 'err'); return; }
      mutate((x) => { x.cari.find((z) => z.id === c.id).entries.push({ id: uid(), at: Date.now(), ticketNo: 0, amountKurus: -k, note: 'Tahsilat — ' + sel.name, methodId: sel.id, methodName: sel.name, kind: sel.kind }); });
      logAct('Cari tahsilat', `${c.name} · ${tl(k)} · ${sel.name}`); toast('Tahsilat alındı.'); mo.close(); go(location.hash);
    } }, 'Tahsilatı kaydet')));
  mo = openModal({ title: 'Tahsilat', body });
}
async function cariBorc(c) {
  let mo;
  const amt = h('input', { class: 'inp', inputmode: 'decimal', placeholder: 'Tutar (₺)', style: { textAlign: 'center', fontSize: '22px', fontWeight: '800' } });
  const note = h('input', { class: 'inp', placeholder: 'Açıklama (örn. Veresiye, ek sipariş)' });
  const save = () => {
    const k = parseTL(amt.value); if (!(k > 0)) { toast('Geçerli tutar yazın.', 'err'); return; }
    mutate((x) => { x.cari.find((z) => z.id === c.id).entries.push({ id: uid(), at: Date.now(), ticketNo: 0, amountKurus: k, note: note.value.trim() || 'Borç eklendi', manual: true }); });
    logAct('Cari borç eklendi', `${c.name} · ${tl(k)}${note.value.trim() ? ' · ' + note.value.trim() : ''}`); toast('Borç eklendi.'); mo.close(); go(location.hash);
  };
  mo = openModal({ title: 'Borç ekle — ' + c.name, body: h('div', null, h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Güncel borç: ' + tl(cariBal(c))), amt, note, h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: save }, 'Borcu ekle'))) });
}
async function cariYeni() {
  const name = await promptBox({ title: 'Yeni cari', label: 'Cari hesap adı', placeholder: 'Örn. Ahmet Bey' });
  const nm = (name || '').trim(); if (!nm) return;
  if (getData().cari.some((k) => k.name.toLocaleLowerCase('tr') === nm.toLocaleLowerCase('tr'))) { toast('Bu isimde cari zaten var.', 'err'); return; }
  mutate((x) => { x.cari.push({ id: uid(), name: nm, entries: [] }); }); toast('Cari oluşturuldu.'); go(location.hash);
}
function cariDetail(c) {
  const d = getData(); let mo;
  const rows = [...c.entries].reverse().map((e) => {
    const tk = e.ticketId ? d.tickets.find((t) => t.id === e.ticketId) : e.ticketNo ? d.tickets.find((t) => t.no === e.ticketNo) : null;
    const lines = e.reversalOf ? [] : e.lines || (tk ? tk.lines.map((l) => ({ name: l.name, qty: l.qty, priceKurus: (l.priceKurus || 0) + (l.extraKurus || 0), note: l.note })) : []);
    const head = e.reversalOf ? 'Cari borç geri alındı · #' + e.ticketNo : e.amountKurus < 0 ? (e.methodName ? 'Tahsilat · ' + e.methodName : 'Tahsilat') : 'Hesap #' + (e.ticketNo || '—') + (e.tname || (tk && tk.name) ? ' · ' + (e.tname || tk.name) : '');
    return h('div', { class: 'card', style: { marginBottom: '8px' } },
      h('div', { class: 'tools', style: { margin: 0 } }, h('b', { style: { flex: 1 } }, head), h('span', { class: 'hint', style: { margin: 0 } }, dateText(e.at) + ' ' + timeText(e.at)), h('b', { style: { color: e.amountKurus < 0 ? 'var(--green)' : 'var(--red, #b3382c)' } }, (e.amountKurus < 0 ? '−' : '+') + tl(Math.abs(e.amountKurus)))),
      lines.length ? h('table', { class: 'tbl' }, h('tbody', null, lines.map((l) => h('tr', null, h('td', null, l.qty + '×'), h('td', null, l.name + (l.note ? ' (' + l.note + ')' : '')), h('td', { style: { textAlign: 'right' } }, tl((l.priceKurus || 0) * l.qty)))))) : (e.note && e.amountKurus > 0 ? h('div', { class: 'hint', style: { textAlign: 'left' } }, e.note) : null));
  });
  const body = h('div', null, h('div', { class: 'tools' }, h('b', { style: { flex: 1, fontSize: '18px' } }, 'Güncel borç: ' + tl(cariBal(c))), h('button', { class: 'btn', onclick: () => { mo.close(); cariBorc(c); } }, 'Borç ekle'), h('button', { class: 'btn primary', onclick: () => { mo.close(); cariTahsilat(c); } }, 'Tahsilat al')), rows.length ? rows : h('div', { class: 'hint' }, 'Kayıt yok.'));
  mo = openModal({ title: c.name, wide: true, body });
}
function secCari() {
  const d = getData(); const tot = d.cari.reduce((a, c) => a + Math.max(0, cariBal(c)), 0);
  return [h('p', { class: 'lead' }, 'Cariye yazılan hesaplar burada toplanır. Bir cariye tıklayınca hangi hesapta ne alındığı görünür; tahsilat alırken nakit mi kart mı olduğunu seçersiniz.'),
    h('div', { class: 'tools' }, h('span', { class: 'tag' }, d.cari.length + ' cari'), h('span', { class: 'tag' }, 'Toplam borç: ' + tl(tot)), h('button', { class: 'btn primary', onclick: cariYeni }, '+ Yeni cari')),
    d.cari.length ? h('div', { class: 'tgrid', style: { display: 'grid', gridTemplateColumns: 'repeat(auto-fill,minmax(210px,1fr))', gap: '12px' } }, d.cari.map((c) => { const bal = cariBal(c);
      return h('div', { class: 'card', style: { cursor: 'pointer', marginBottom: 0 }, onclick: () => cariDetail(c) },
        h('b', { style: { fontSize: '17px' } }, c.name), h('div', { class: 'hint', style: { textAlign: 'left', margin: '2px 0 8px' } }, c.entries.length + ' hareket'),
        h('div', { style: { fontSize: '22px', fontWeight: 800, color: bal > 0 ? 'var(--red, #b3382c)' : 'var(--green)' } }, tl(bal)),
        h('div', { class: 'tools', style: { margin: '8px 0 0' } }, h('button', { class: 'btn sm', onclick: (ev) => { ev.stopPropagation(); cariTahsilat(c); } }, 'Tahsilat al'), h('button', { class: 'btn sm', onclick: (ev) => { ev.stopPropagation(); cariBorc(c); } }, 'Borç ekle'),
          h('button', { class: 'btn sm danger', onclick: async (ev) => { ev.stopPropagation(); if (await confirmBox(`"${c.name}" cari kaydı silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.cari = x.cari.filter((z) => z.id !== c.id); }); } }, 'Sil')));
    })) : h('div', { class: 'hint' }, 'Henüz cari kayıt yok.')];
}

// ---------------- Menü al ----------------
function secMenu() {
  const c = S().cloud; const res = h('div'); const pass = h('input', { class: 'inp', type: 'password', autocomplete: 'off', placeholder: 'Şifre (kaydedilmez)' });
  return [h('p', { class: 'lead' }, 'Müptela Club\'taki kategori ve ürünleri bu programa kopyalar. Yalnızca OKUR; canlı sisteme hiçbir şey yazmaz.'),
    h('div', { class: 'card' },
      !isNative ? h('div', { class: 'hint' }, 'Bu özellik yalnızca kurulu programda çalışır.') : null,
      h('div', { class: 'two' }, field('Firebase Web API anahtarı', inp(c.apiKey, (v) => mutate((d) => { d.settings.cloud.apiKey = v.trim(); }, { silent: true }), { placeholder: 'AIza…' }), 'Firebase konsolu › Proje ayarları › Web API Key'), field('Proje kimliği', inp(c.projectId, async (v) => { const np = v.trim(); if (np && np !== S().cloud.projectId && S().cloudSync) { if (!(await confirmBox('Proje değiştirilirse bu programdaki önceki projeye ait hesaplar ve menü silinip yeni projeden alınır, yeniden giriş istenir. Devam edilsin mi?', { okText: 'Projeyi değiştir' }))) { go('#/settings/' + location.hash.split('/')[2]); return; } switchCloudProject(np); } else mutate((d) => { d.settings.cloud.projectId = np; }, { silent: true }); }))),
      h('div', { class: 'two' }, field('Yönetici e-postası', inp(c.email, (v) => mutate((d) => { d.settings.cloud.email = v.trim(); }, { silent: true }))), field('Şifre', pass)),
      h('div', { class: 'tools' }, h('button', { class: 'btn primary', disabled: !isNative, onclick: async () => {
        res.textContent = 'Bağlanılıyor…';
        const r = await importMenu({ apiKey: S().cloud.apiKey, projectId: S().cloud.projectId, email: S().cloud.email, password: pass.value });
        pass.value = '';
        if (!r.ok) { res.textContent = ''; toast(r.error, 'err'); return; }
        const pr = (x) => (Number.isFinite(x.priceKurus) ? x.priceKurus : Math.round(Number(x.price ?? x.fiyat ?? 0) * 100));
        const cats = r.categories.map((k, i) => ({ id: k.id, name: String(k.name ?? k.title ?? k.ad ?? 'Kategori'), code: codeOf(k.name ?? k.title ?? k.ad), c1: GRADIENTS[i % GRADIENTS.length][0], c2: GRADIENTS[i % GRADIENTS.length][1], image: '', order: Number(k.order ?? k.sira ?? i + 1), active: k.active !== false, printerId: '' }));
        const imgOf = (k) => { for (const key of ['imageUrl', 'image', 'photoUrl', 'photo', 'img', 'foto', 'resim', 'imageURL', 'picture', 'thumbnail']) if (typeof k[key] === 'string' && /^https:/.test(k[key])) return k[key]; for (const v of Object.values(k)) if (typeof v === 'string' && /^https:.*(firebasestorage|\.(png|jpe?g|webp))/i.test(v)) return v; return ''; };
        const its = r.items.map((k, i) => ({ _img: imgOf(k), id: k.id, name: String(k.name ?? k.title ?? k.ad ?? 'Ürün'), categoryId: k.categoryId ?? k.category ?? '', priceKurus: pr(k), image: '', vat: Number(k.vat ?? 10), costKurus: 0, active: k.active !== false, available: k.available !== false && k.inStock !== false, options: [], order: Number(k.order ?? i + 1) })).filter((x) => cats.some((c2) => c2.id === x.categoryId));
        res.replaceChildren(h('div', { class: 'card' }, h('b', null, `${cats.length} kategori, ${its.length} ürün bulundu (${its.filter((x) => x._img).length} tanesinde resim var).`), h('p', null, 'Uygulanırsa mevcut kategori ve ürünler bunlarla DEĞİŞİR (açık hesaplar etkilenmez). Fiyatları ve resimleri kontrol edip düzenleyebilirsiniz.'),
          h('button', { class: 'btn gold', onclick: async () => { if (await confirmBox('Mevcut menü silinip bulunan menü yüklensin mi? (Önce Yedek/Veri bölümünden yedek almanız önerilir.)', { okText: 'Uygula' })) { mutate((d) => { d.categories = cats; d.items = its.map(({ _img, ...x }) => x); }, { silent: true }); toast('Menü yüklendi.');
            const withImg = its.filter((x) => x._img); let done = 0, ok = 0; const prog = h('div', { class: 'hint' }, ''); res.append(prog);
            const work = async () => { while (withImg.length) { const it = withImg.shift(); const f = await fetchImage(it._img); if (f.ok) { try { const small = await dataUrlToSmall(f.dataUrl, 420); mutate((d) => { const t = d.items.find((q) => q.id === it.id); if (t) t.image = small; }, { silent: true }); ok++; } catch { /* atla */ } } done++; prog.textContent = `Resimler indiriliyor… ${done} (başarılı: ${ok})`; } };
            await Promise.all([work(), work(), work(), work()]); mutate(() => {}, { silent: true }); prog.textContent = `Resimler tamamlandı: ${ok} resim alındı.`; } } }, 'Menüyü uygula')));
      } }, 'Menüyü getir')), res)];
}

// ---------------- Personel & yetkiler ----------------
const DAYS = [[1, 'Pazartesi'], [2, 'Salı'], [3, 'Çarşamba'], [4, 'Perşembe'], [5, 'Cuma'], [6, 'Cumartesi'], [0, 'Pazar']];
const isUst = (k) => (k.perms || []).includes('ust_yonetici');
function staffModal(st) {
  if (st && isUst(st) && !can('ust')) { toast('Üst düzey yönetici hesabını yalnızca üst düzey yönetici değiştirebilir.', 'err'); return; }
  const x = st ? clone(st) : { id: uid(), name: '', username: '', role: 'garson', pinHash: '', passHash: '', active: true, perms: [...PRESETS.garson.perms], days: [1, 2, 3, 4, 5, 6, 0], shiftStart: '', shiftEnd: '', shared: false };
  let newPin = '', newPass = '', linkEmail = '', newEmail = ''; const body = h('div'); let m; const open = new Set(['siparis']); const CL = cloudOn();
  const name = h('input', { class: 'inp', value: x.name, oninput: (e) => { x.name = e.target.value; } });
  const user = h('input', { class: 'inp', value: x.username || '', autocapitalize: 'none', autocomplete: 'off', placeholder: 'örn. mehmet', oninput: (e) => { x.username = e.target.value.replace(/\s/g, '').toLocaleLowerCase('tr'); e.target.value = x.username; } });
  const mail = h('input', { class: 'inp', type: 'email', value: x.email || '', placeholder: 'İsteğe bağlı', autocapitalize: 'none', oninput: (e) => { x.email = e.target.value.trim().toLocaleLowerCase('tr'); } });
  const pass = h('input', { class: 'inp', type: 'password', autocomplete: 'new-password', placeholder: x.passHash || x.cloud ? '•••••• (değiştirmek için yeni şifre, en az 6 karakter)' : (cloudOn() ? 'En az 6 karakter' : 'En az 4 karakter'), oninput: (e) => { newPass = e.target.value; } });
  const eye = h('button', { type: 'button', class: 'pw-eye', onclick: () => { pass.type = pass.type === 'password' ? 'text' : 'password'; } }, '\u{1F441}');
  const pin = h('input', { class: 'inp', type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: x.pinHash ? '•••• (değiştirmek için yeni 4 hane)' : 'İsteğe bağlı 4 haneli PIN', oninput: (e) => { newPin = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = newPin; } });
  const time = (key) => h('input', { class: 'inp', type: 'time', value: x[key] || '', onchange: (e) => { x[key] = e.target.value; } });
  const setPerms = (keys, on) => { const cur = new Set(x.perms); keys.forEach((k) => (on ? cur.add(k) : cur.delete(k))); x.perms = [...cur]; x.role = 'ozel'; };
  function draw() {
    body.replaceChildren(
      h('div', { class: 'card' }, h('b', null, 'Başlık'),
        field('Çalışan Adı', name), field('Çalışan Kullanıcı Adı', user, 'Çalışanınız bu kullanıcı adı ile giriş yapacak. E-posta gerekmez.'),
        ...(CL ? [(!st || !st.cloud) ? field('Mevcut Club üyesinin e-postası (varsa)', h('input', { class: 'inp', type: 'email', autocapitalize: 'none', placeholder: 'Boş bırakırsanız yeni hesap açılır', oninput: (e) => { linkEmail = e.target.value.trim().toLocaleLowerCase('tr'); } }), 'Üyelik e-postasını yazarsanız o kişi yeni şifre gerekmeden aynı hesabıyla çalışır; ayrıca bu kullanıcı adıyla da girer.') : null, (st && st.cloud) ? field('Çalışan E-postası', h('input', { class: 'inp', type: 'email', autocapitalize: 'none', value: (st.email && !/@personel\.muptela\.local$/i.test(st.email)) ? st.email : '', placeholder: 'Boş: yalnız kullanıcı adıyla girer', oninput: (e) => { newEmail = e.target.value.trim().toLocaleLowerCase('tr'); } }), 'Yeni e-posta yazıp kaydederseniz çalışan bu e-postayla da girebilir (doğrulama gerekmez).') : null, field('Çalışan Şifresi', h('span', { class: 'pw-wrap' }, pass, eye)), h('small', { class: 'hint' }, 'Şifre en az 6 karakter; boş bırakırsanız değişmez.')] : [field('Çalışan E-postası (isteğe bağlı)', mail, 'E-posta ile de giriş yapabilir. Yetki e-postaya bağlı değildir, yetkileri siz verirsiniz.'), field('Çalışan Şifresi', h('span', { class: 'pw-wrap' }, pass, eye)), field('Çalışan Pin kodu (ortak cihazlar için)', pin)])),
      h('div', { class: 'card' }, h('b', null, 'Çalışanın Mesai Günleri'), h('small', { style: { display: 'block', color: 'var(--mut)' } }, 'Seçili gün/saat dışında bu çalışan giriş yapamaz (personel yönetimi yetkisi olanlar hariç). Saat boşsa gün boyu.'),
        DAYS.map(([n, l]) => h('div', { class: 'setrow' }, h('span', null, l), toggle(x.days.includes(n), (v) => { x.days = v ? [...new Set([...x.days, n])] : x.days.filter((q) => q !== n); }))),
        h('div', { class: 'two' }, field('İşbaşı Saati', time('shiftStart')), field('İş sonu Saati', time('shiftEnd'))),
        rowSwitch('Ortak cihaz hesabı', 'Bu hesapla açılan ortak cihazlarda çalışanların kendi PIN kodu ile giriş yapması gerekir (kilitleme ekranı).', !!x.shared, (v) => { x.shared = v; })),
      h('div', { class: 'card' }, h('b', null, 'Çalışan Yetkileri'), h('div', { class: 'hint' }, 'Hızlı başlamak için hazır rollerden birini seçebilir veya detaylı yetki ayarlarından özelleştirebilirsiniz.'),
        h('div', { class: 'rolegrid' }, Object.entries(PRESETS).map(([k, r]) => h('button', { type: 'button', class: 'rolecard' + (x.role === k ? ' on' : ''), disabled: k === 'ust' && !can('ust'), title: k === 'ust' && !can('ust') ? 'Bu rolü yalnızca üst düzey yönetici verebilir' : '', onclick: () => { x.role = k; if (k !== 'ozel') x.perms = [...r.perms]; draw(); } }, h('b', null, r.label), h('small', null, r.desc)))),
        h('b', { style: { display: 'block', margin: '12px 0 6px' } }, 'Detaylı Yetki Ayarları'),
        GROUPS.map((g) => {
          const keys = g.items.map((i) => i[0]); const n = keys.filter((k) => x.perms.includes(k)).length; const isOpen = open.has(g.id);
          return h('div', { class: 'permgrp' + (isOpen ? ' open' : '') },
            h('button', { type: 'button', class: 'pg-head', onclick: () => { if (open.has(g.id)) open.delete(g.id); else open.add(g.id); draw(); } }, h('span', null, g.title), h('span', { class: 'pg-n' }, `${n}/${keys.length}`)),
            isOpen ? h('div', { class: 'pg-body' }, h('div', { class: 'tools' }, g.id === 'ust' && !can('ust') ? h('small', { class: 'hint' }, 'Bu yetkiyi yalnızca üst düzey yönetici verebilir.') : [h('button', { type: 'button', class: 'btn sm primary', onclick: () => { setPerms(keys, true); draw(); } }, '✓ Hepsini Seç'), h('button', { type: 'button', class: 'btn sm danger', onclick: () => { setPerms(keys, false); draw(); } }, '✕ Temizle')]),
              g.items.map(([k, lab, , todo]) => h('label', { class: 'pg-item' }, h('input', { type: 'checkbox', checked: x.perms.includes(k), disabled: g.id === 'ust' && !can('ust'), onchange: (e) => { setPerms([k], e.target.checked); draw(); } }), h('span', null, lab, todo ? h('em', { class: 'soon' }, ' · yakında') : null)))) : null);
        })),
      rowSwitch('Çalışıyor (kapalıysa giriş yapamaz)', null, x.active !== false, (v) => { x.active = v; }));
  }
  draw();
  m = openModal({ title: st ? 'Çalışanı düzenle' : 'Yeni çalışan', wide: true, body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async () => {
    if (!x.name.trim()) { toast('Ad yazın.', 'err'); return; }
    if (CL) {
      if (!/^[a-z0-9][a-z0-9._-]{2,23}$/.test(x.username || '')) { toast('Kullanıcı adı 3-24 karakter: küçük harf, rakam, nokta, tire, alt çizgi.', 'err'); return; }
      const isNew = !x.cloud; if (isNew && !linkEmail && newPass.length < 6) { toast('Şifre en az 6 karakter olmalı.', 'err'); return; }
      if (newPass && newPass.length < 6) { toast('Şifre en az 6 karakter olmalı.', 'err'); return; }
      if (!can('ust')) { x.perms = x.perms.filter((p) => p !== 'ust_yonetici'); if (x.role === 'ust') x.role = 'ozel'; }
      try { await cloudSaveStaff(x, newPass, linkEmail, newEmail); } catch (e) { toast('Kaydedilemedi: ' + e.message, 'err'); return; }
      logAct(isNew ? 'Çalışan eklendi (Club)' : 'Çalışan düzenlendi (Club)', x.name); toast('Kaydedildi.'); m.close();
      if (newPass && !linkEmail) { cloudCheckLogin(x.username, newPass).then((r) => { if (r.ok) toast(`✓ Giriş doğrulandı: ${x.username} bu şifreyle girebilir.`); else toast('Kaydedildi ama giriş doğrulanamadı: ' + r.error, 'err'); }); } cloudStaffCache = null; go(location.hash); return;
    }
    if (x.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x.email)) { toast('Geçerli bir e-posta yazın.', 'err'); return; }
    if (x.email && getData().staff.some((k) => k.id !== x.id && ((k.email || '').toLocaleLowerCase('tr') === x.email || (k.username || '').toLocaleLowerCase('tr') === x.email))) { toast('Bu e-posta başka bir çalışanda var.', 'err'); return; }
    if (x.passHash && !x.username && !x.email) { toast('Şifre için kullanıcı adı veya e-posta yazın.', 'err'); return; }
    if (x.username && usernameTaken(x.username, x.id)) { toast('Bu kullanıcı adı başka bir çalışanda var.', 'err'); return; }
    if (newPass) { if (newPass.length < 4) { toast('Şifre en az 4 karakter olmalı.', 'err'); return; } x.passHash = await hashPin(newPass, x.id); }
    if (newPin) { if (newPin.length !== 4) { toast('PIN 4 haneli olmalı.', 'err'); return; } if (await pinTaken(newPin, x.id)) { toast('Bu PIN başka bir çalışanda var.', 'err'); return; } x.pinHash = await hashPin(newPin, x.id); }
    // Üst düzey yetkiyi yalnızca üst düzey yönetici verebilir/alabilir (müdür kendini yükseltemez)
    if (!can('ust')) { x.perms = x.perms.filter((p) => p !== 'ust_yonetici'); if (st && isUst(st)) { toast('Bu hesabı değiştirme yetkiniz yok.', 'err'); return; } if (x.role === 'ust') x.role = 'ozel'; }
    x.name = x.name.trim();
    const mgr = (q) => q.active !== false && (q.perms || []).includes('calisan_duzenle') && hasCredential(q);
    const others = getData().staff.filter((k) => k.id !== x.id && mgr(k));
    if (S().requireLogin && !others.length && !mgr(x)) { toast('Giriş zorunluyken şifre/PIN\'i olan, "Çalışan Düzenleme" yetkili en az bir yönetici kalmalı.', 'err'); return; }
    mutate((d) => { const i = d.staff.findIndex((k) => k.id === x.id); if (i >= 0) d.staff[i] = x; else d.staff.push(x); });
    logAct(st ? 'Çalışan düzenlendi' : 'Çalışan eklendi', x.name);
    m.close();
  } }, 'Kaydet')] });
}
let cloudStaffCache = null; let cloudStaffErr = '';
function loadCloudStaff() { cloudStaffCache = cloudStaffCache || []; cloudStaffList().then((l) => { cloudStaffCache = l; cloudStaffErr = ''; go(location.hash); }).catch((e) => { cloudStaffErr = e.message || 'Liste alınamadı.'; go(location.hash); }); }
function secPersonelCloud() {
  if (cloudStaffCache === null) loadCloudStaff();
  const list = cloudStaffCache || [];
  return [h('p', { class: 'lead' }, 'Personel Club hesaplarında tutulur: burada eklediğiniz kişi kullanıcı adı ve şifreyle hem POS\'a hem Club uygulamasına girer. Zaten Club üyesi olan birine kullanıcı adı vermek için "Mevcut Club üyesinin e-postası"nı yazın; üyenin kendi girişi bozulmaz.'),
    cloudStaffErr ? h('div', { class: 'card hint' }, cloudStaffErr) : null,
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => staffModal(null) }, '+ Personel ekle'), h('button', { class: 'btn', onclick: () => { cloudStaffCache = null; go(location.hash); } }, 'Yenile')),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ad', 'Kullanıcı adı', 'Rol', 'Durum', ''].map((q) => h('th', null, q)))),
      h('tbody', null, list.map((k) => h('tr', { class: k.active === false ? 'off' : '' }, h('td', null, h('b', null, k.name)), h('td', null, k.username || h('span', { class: 'tag' }, 'Yok')), h('td', null, (PRESETS[k.role] || {}).label || k.role), h('td', null, k.active === false ? 'Pasif' : 'Aktif'),
        h('td', { style: { textAlign: 'right' } }, isUst(k) && !can('ust') ? h('span', { class: 'tag' }, '🔒 Korumalı') : [h('button', { class: 'btn sm', onclick: () => staffModal(k) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => {
          if (k.id === (currentStaff() || {}).id) { toast('Kendi hesabınızı silemezsiniz.', 'err'); return; }
          if (!(await confirmBox(`"${k.name}" kalıcı olarak silinsin mi? Bu kişi POS'a ve Club personel girişine bir daha giremez. Geri alınamaz.`, { danger: true, okText: 'Sil' }))) return;
          try { await cloudDeleteStaff(k.id); cloudStaffCache = (cloudStaffCache || []).filter((q) => q.id !== k.id); logAct('Personel silindi (Club)', k.name); toast('Silindi.'); go(location.hash); }
          catch (e) { toast('Silinemedi: ' + (/not.?found|NOT_FOUND/i.test(e.message || '') ? 'sunucu güncel değil (npm run test-yayinla gerekli).' : e.message), 'err'); }
        } }, 'Sil')]))))))];
}
function secPersonel() {
  if (cloudOn()) return secPersonelCloud();
  const d = getData(); const s = S();
  const eligible = d.staff.some((k) => k.active !== false && hasCredential(k) && (k.perms || []).includes('calisan_duzenle'));
  return [h('p', { class: 'lead' }, 'Personel ekleyin; kullanıcı adı, şifre (ve istenirse PIN) verin, rol ve yetkilerini belirleyin. Giriş zorunlu olursa herkes kendi bilgileriyle girer, hesaplarda o kişinin adı görünür.'),
    h('div', { class: 'card' },
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Girişte şifre / PIN zorunlu olsun'), h('small', null, eligible ? 'Açılınca program her açılışta giriş ister. Menüdeki "Çıkış Yap" ile oturum kapatılır.' : 'Önce şifresi veya PIN\'i olan bir yönetici tanımlayın (Yönetici satırında Düzenle).')),
        toggle(!!s.requireLogin, async (v) => {
          if (v) {
            if (!eligible) { toast('Önce şifre/PIN\'i olan, personel yetkili bir yönetici ekleyin.', 'err'); go(location.hash); return; }
            const code = newRecoveryCode(); const me = d.staff.find((k) => k.active !== false && hasCredential(k) && (k.perms || []).includes('calisan_duzenle')); if (me) startSession(me.id);
            mutate((x) => { x.settings.requireLogin = true; x.settings.recoveryCode = code; });
            logAct('Giriş zorunluluğu açıldı', '');
            openModal({ title: 'Kurtarma kodunuz', body: h('div', null, h('p', null, 'Şifre/PIN unutulursa giriş ekranında bu kodla yönetici olarak girebilirsiniz. Bir kâğıda yazıp güvenli bir yerde saklayın:'), h('div', { class: 'bigamt', style: { letterSpacing: '4px' } }, code)), footer: [h('button', { class: 'btn primary', onclick: (e) => e.target.closest('.modal-bg').remove() }, 'Yazdım, tamam')] });
          } else { mutate((x) => { x.settings.requireLogin = false; }); logAct('Giriş zorunluluğu kapatıldı', ''); }
        }))),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => staffModal(null) }, '+ Personel ekle')),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ad', 'Kullanıcı adı', 'Rol', 'Şifre', 'PIN', 'Durum', ''].map((q) => h('th', null, q)))),
      h('tbody', null, d.staff.map((k) => h('tr', { class: k.active === false ? 'off' : '' }, h('td', null, h('b', null, k.name)), h('td', null, k.username || h('span', { class: 'tag' }, 'Yok')), h('td', null, (PRESETS[k.role] || {}).label || k.role), h('td', null, k.passHash ? 'Var' : h('span', { class: 'tag' }, 'Yok')), h('td', null, k.pinHash ? 'Var' : h('span', { class: 'tag' }, 'Yok')), h('td', null, k.active === false ? 'Pasif' : 'Çalışıyor'),
        h('td', { style: { textAlign: 'right' } }, isUst(k) && !can('ust') ? h('span', { class: 'tag' }, '🔒 Korumalı') : [h('button', { class: 'btn sm', onclick: () => staffModal(k) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => {
          const rest = d.staff.filter((q) => q.id !== k.id && q.active !== false && hasCredential(q) && (q.perms || []).includes('calisan_duzenle'));
          if (s.requireLogin && !rest.length) { toast('Giriş zorunluyken son yöneticiyi silemezsiniz.', 'err'); return; }
          if (d.staff.length <= 1) { toast('En az bir personel kalmalı.', 'err'); return; }
          if (k.id === (currentStaff() || {}).id) { toast('Kendi hesabınızı silemezsiniz.', 'err'); return; }
          if (await confirmBox(`"${k.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) { mutate((x) => { x.staff = x.staff.filter((q) => q.id !== k.id); }); logAct('Personel silindi', k.name); }
        } }, 'Sil')]))))))];
}

// ---------------- Ürün ek seçenekleri (hazır gruplar) ----------------
function secOpsiyon() {
  const d = getData();
  const edit = (t) => {
    const x = t ? clone(t) : { id: uid(), name: '', required: false, multiple: false, choices: [] };
    const txt = h('textarea', { class: 'inp', rows: 8, placeholder: 'Satır başına bir seçenek. Ek ücret: "Süt | 5"' }, x.choices.map((c) => c.name + (c.extraKurus ? ' | ' + c.extraKurus / 100 : '')).join('\n'));
    const nm = h('input', { class: 'inp', value: x.name, oninput: (e) => { x.name = e.target.value; } });
    const body = h('div'); let m;
    const draw = () => body.replaceChildren(field('Grup adı', nm), rowSwitch('Seçilmesi zorunlu', null, x.required, (v) => { x.required = v; }), rowSwitch('Birden fazla seçilebilir', null, x.multiple, (v) => { x.multiple = v; }), field('Seçenekler', txt));
    draw();
    m = openModal({ title: t ? 'Grubu düzenle' : 'Yeni seçenek grubu', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => {
      if (!x.name.trim()) { toast('Grup adı yazın.', 'err'); return; }
      x.choices = txt.value.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => { const [n, e] = l.split('|'); const k = e ? parseTL(e) : 0; return { name: n.trim(), extraKurus: Number.isFinite(k) ? k : 0 }; });
      if (!x.choices.length) { toast('En az bir seçenek yazın.', 'err'); return; }
      x.name = x.name.trim(); mutate((dd) => { const i = dd.optionTemplates.findIndex((q) => q.id === x.id); if (i >= 0) dd.optionTemplates[i] = x; else dd.optionTemplates.push(x); }); m.close();
    } }, 'Kaydet')] });
  };
  return [h('p', { class: 'lead' }, 'Sık kullanılan seçenek gruplarını (Şeker, Boy, Ekstra…) bir kez tanımlayın; ürün düzenlerken tek tıkla ekleyin.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => edit(null) }, '+ Grup ekle')),
    h('div', { class: 'card' }, d.optionTemplates.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Grup', 'Seçenekler', 'Zorunlu', ''].map((q) => h('th', null, q)))), h('tbody', null, d.optionTemplates.map((t) => h('tr', null, h('td', null, h('b', null, t.name)), h('td', null, t.choices.map((c) => c.name).join(', ')), h('td', null, t.required ? 'Evet' : '—'),
      h('td', { style: { textAlign: 'right' } }, h('button', { class: 'btn sm', onclick: () => edit(t) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`"${t.name}" silinsin mi? (Ürünlerdeki kopyalar kalır.)`, { danger: true, okText: 'Sil' })) mutate((x) => { x.optionTemplates = x.optionTemplates.filter((q) => q.id !== t.id); }); } }, 'Sil')))))) : h('div', { class: 'hint' }, 'Grup yok.'))];
}

// ---------------- Kampanyalar ----------------
function secKampanya() {
  const d = getData();
  const edit = (c) => {
    const x = c ? clone(c) : { id: uid(), name: '', type: 'yuzde', value: 10, minKurus: 0, active: true };
    const body = h('div'); let m;
    const draw = () => body.replaceChildren(field('Kampanya adı', h('input', { class: 'inp', value: x.name, placeholder: 'Örn. Öğrenci indirimi', oninput: (e) => { x.name = e.target.value; } })),
      h('div', { class: 'two' }, field('Tür', sel([['yuzde', 'Yüzde (%)'], ['tutar', 'Tutar (₺)']], x.type, (v) => { x.type = v; })), field('Değer', h('input', { class: 'inp', inputmode: 'decimal', value: x.type === 'yuzde' ? x.value : x.value / 100, oninput: (e) => { const n = parseFloat(String(e.target.value).replace(',', '.')) || 0; x.value = x.type === 'yuzde' ? n : Math.round(n * 100); } }))),
      field('Asgari hesap tutarı (₺, 0 = sınırsız)', h('input', { class: 'inp', inputmode: 'decimal', value: x.minKurus / 100, oninput: (e) => { x.minKurus = Math.round((parseFloat(String(e.target.value).replace(',', '.')) || 0) * 100); } })), rowSwitch('Aktif', null, x.active !== false, (v) => { x.active = v; }));
    draw();
    m = openModal({ title: c ? 'Kampanyayı düzenle' : 'Yeni kampanya', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => { if (!x.name.trim()) { toast('Ad yazın.', 'err'); return; } x.name = x.name.trim(); mutate((dd) => { const i = dd.campaigns.findIndex((q) => q.id === x.id); if (i >= 0) dd.campaigns[i] = x; else dd.campaigns.push(x); }); m.close(); } }, 'Kaydet')] });
  };
  return [h('p', { class: 'lead' }, 'Hazır indirim kuralları. Sipariş ekranında Diğer › Kampanya uygula ile tek dokunuşta hesaba uygulanır.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => edit(null) }, '+ Kampanya ekle')),
    h('div', { class: 'card' }, d.campaigns.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Kampanya', 'İndirim', 'Asgari tutar', 'Durum', ''].map((q) => h('th', null, q)))), h('tbody', null, d.campaigns.map((c) => h('tr', { class: c.active === false ? 'off' : '' }, h('td', null, h('b', null, c.name)), h('td', null, c.type === 'yuzde' ? '%' + c.value : tl(c.value)), h('td', null, c.minKurus ? tl(c.minKurus) : '—'), h('td', null, c.active === false ? 'Pasif' : 'Aktif'),
      h('td', { style: { textAlign: 'right' } }, h('button', { class: 'btn sm', onclick: () => edit(c) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`"${c.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.campaigns = x.campaigns.filter((q) => q.id !== c.id); }); } }, 'Sil')))))) : h('div', { class: 'hint' }, 'Kampanya yok.'))];
}

// ---------------- Veri ----------------
function secVeri() {
  return [h('p', { class: 'lead' }, 'Tüm veriler bu bilgisayarda tutulur. Düzenli yedek alın.'),
    h('div', { class: 'card' },
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Yedek al'), h('small', null, 'Tüm menü, ayar ve hesapları bir dosyaya kaydeder.')), h('button', { class: 'btn primary', onclick: async () => { const r = await exportData(getData()); if (r && r.ok) toast('Yedek kaydedildi.'); else if (r && r.error) toast(r.error, 'err'); } }, 'Yedeği kaydet')),
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Yedekten geri yükle'), h('small', null, 'Mevcut veriler yedektekilerle değiştirilir.')), h('button', { class: 'btn', onclick: async () => { const r = await importDataFile(); if (!r || !r.ok) { if (r && r.error) toast(r.error, 'err'); return; } if (r.data && r.data.settings && await confirmBox('Mevcut veriler silinip yedek yüklensin mi?', { danger: true, okText: 'Yükle' })) { await replaceAll(r.data); toast('Geri yüklendi.'); } else if (!(r.data && r.data.settings)) toast('Geçerli bir yedek dosyası değil.', 'err'); } }, 'Dosya seç')),
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Deneme verisini sıfırla'), h('small', null, 'Her şeyi silip örnek menü ve masalarla yeniden başlar.')), h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('TÜM veriler silinip örnek veriler yüklensin mi? Geri alınamaz.', { danger: true, okText: 'Sıfırla' })) { await replaceAll(seedData()); toast('Sıfırlandı.'); go('#/tables'); } } }, 'Sıfırla')))];
}

const VIEWS = { bildirim: renderNotifSettings, zamanrenk: secZamanRenk, clubsipay: () => renderClubEmbed('sipay'), genel: secGenel, alanlar: secAlanlar, kategoriler: secKategoriler, urunler: secUrunler, odeme: secOdeme, yazicilar: secYazicilar, fis: secFis, kapanan: secKapanan, personel: secPersonel, opsiyon: secOpsiyon, bulut: secBulut, menuqr: secMenuQr, kurye: secKurye, trendyol: secTrendyol, ekekran: secEkEkran, entegrasyon: secEntegrasyon, ai: secAi, kampanya: secKampanya, ozet: secOzet, cari: secCari, menu: secMenu, veri: secVeri };

export function renderSettings(section) {
  if (!VIEWS[section]) section = 'genel';
  if (!secOk(section)) { const ok = SECTIONS.find(([k]) => secOk(k)); if (!ok) { setTimeout(() => go('#/tables'), 0); return h('div'); } section = ok[0]; }
  const title = (SECTIONS.find((x) => x[0] === section) || [])[1];
  const label = Object.fromEntries(SECTIONS);
  const btn = (k) => h('button', { class: k === section ? 'on' : '', 'data-sec': k, onclick: () => go('#/settings/' + k) }, label[k]);
  const nav = h('div', { class: 'snav snav2' }, h('button', { class: 'back', onclick: () => go('#/tables') }, '← Açık Masalar'),
    NAV_GROUPS.map(([gt, ic, keys]) => { const ks = keys.filter((k) => secOk(k)); return ks.length ? h('div', { class: 'sng' + (gt === 'Müptela Club' ? ' club' : '') }, h('div', { class: 'sng-h' }, icon(ic), gt), ks.map(btn)) : null; }));
  return h('div', { class: 'settings' }, nav, h('div', { class: 'sbody' }, h('h2', null, title), VIEWS[section]()));
}
void tlShort; void catById;
