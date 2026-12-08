// Ayarlar ekranı (bölümler)
import { h, uid, tl, tlShort, parseTL, codeOf, clone, fileToSmallDataUrl, dataUrlToSmall, dayKey, dateText, timeText } from './util.js';
import { S, getData, mutate, replaceAll, catById, sortedMethods, printerById } from './store.js';
import { icon, toast, openModal, confirmBox, promptBox, field, toggle } from './ui.js';
import { GRADIENTS, PAY_KINDS, DEFAULT_RECEIPT, DEFAULT_KITCHEN, seedData } from './seed.js';
import { listPrinters, appInfo, exportData, importDataFile, importMenu, fetchImage, isNative } from './native.js';
import { printReceipt, testPrint, previewHtml, sampleReceiptVars, renderTemplate, htmlDoc, kitchenVars } from './print.js';
import { go } from './main.js';
import { can, PERMS, ROLES, hashPin, pinTaken, newRecoveryCode, currentStaff, startSession } from './auth.js';

const SECTIONS = [['genel', 'Genel'], ['alanlar', 'Masalar & Alanlar'], ['kategoriler', 'Kategoriler'], ['urunler', 'Ürünler'], ['odeme', 'Ödeme Yöntemleri'], ['yazicilar', 'Yazıcılar'], ['fis', 'Fiş Şablonu'], ['kapanan', 'Kapanan Hesaplar'], ['ozet', 'Gün Sonu Özeti'], ['cari', 'Cari Hesaplar'], ['menu', 'Menüyü Müptela Club\'tan Al'], ['personel', 'Personel & Yetkiler'], ['veri', 'Yedek / Veri']];
const NEED = { kapanan: 'raporlar', ozet: 'raporlar', cari: 'raporlar', personel: 'personel' };
const needOf = (k) => NEED[k] || 'ayarlar';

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
function secGenel() {
  const s = S();
  const info = h('div', { class: 'card' }, h('b', null, 'Program bilgisi'), h('div', { id: 'info', style: { color: 'var(--mut)', marginTop: '6px' } }, 'Yükleniyor…'));
  appInfo().then((i) => { const e = info.querySelector('#info'); if (e) e.textContent = `Sürüm ${i.version} · Veri dosyası: ${i.dataFile}`; });
  return [
    h('div', { class: 'card' },
      h('div', { class: 'two' }, field('İşletme adı (fişte görünür)', inp(s.business, (v) => mutate((d) => { d.settings.business = v.trim() || d.settings.business; }, { silent: true }))), field('Kasiyer / garson adı (yeni hesaplarda)', inp(s.staffName, (v) => mutate((d) => { d.settings.staffName = v.trim() || 'Kasa'; }, { silent: true })))),
      h('div', { class: 'two' }, field('Masa rengi: turuncuya dönme süresi (dk)', inp(s.warnMin, (v) => mutate((d) => { d.settings.warnMin = Math.max(1, parseInt(v) || 30); }, { silent: true }), { type: 'number' })), field('Masa rengi: kırmızıya dönme süresi (dk)', inp(s.alertMin, (v) => mutate((d) => { d.settings.alertMin = Math.max(1, parseInt(v) || 60); }, { silent: true }), { type: 'number' })))),
    h('div', { class: 'card' },
      rowSwitch('Masadan çıkarken mutfağa/bara otomatik gönder', 'Yeni eklenen ürünler kategorisine bağlı yazıcıdan çıkar.', s.autoKitchen, (v) => mutate((d) => { d.settings.autoKitchen = v; }, { silent: true })),
      rowSwitch('Ödeme tamamlanınca fişi otomatik yazdır', null, s.autoReceipt, (v) => mutate((d) => { d.settings.autoReceipt = v; }, { silent: true })),
      rowSwitch('Yazdırmadan önce Windows yazdırma penceresini göster', 'Kapalıysa sessiz (pencere açmadan) yazdırır.', s.askBeforePrint, (v) => mutate((d) => { d.settings.askBeforePrint = v; }, { silent: true })),
      rowSwitch('Mutfak fişinde fiyat göster', null, s.kitchenShowPrice, (v) => mutate((d) => { d.settings.kitchenShowPrice = v; }, { silent: true }))),
    info];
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
        h('button', { class: 'btn sm', onclick: async () => { const n = await promptBox({ title: 'Alanı yeniden adlandır', label: 'Yeni ad', value: a }); if (n && n.trim() && !s.areas.includes(n.trim())) mutate((x) => { x.settings.areas = x.settings.areas.map((k) => (k === a ? n.trim() : k)); x.tables.forEach((t) => { if (t.area === a) t.area = n.trim(); }); }); } }, 'Adı değiştir'),
        h('button', { class: 'btn sm', onclick: async () => { const n = await promptBox({ title: 'Masa ekle', label: 'Kaç masa eklensin?', value: '1', inputmode: 'numeric' }); const k = parseInt(n); if (!(k > 0 && k <= 100)) return; mutate((x) => { const ex = x.tables.filter((t) => t.area === a); let no = ex.length; const mx = Math.max(0, ...x.tables.map((t) => t.order)); for (let i = 1; i <= k; i++) { no++; x.tables.push({ id: uid(), name: `${a} ${no}`, area: a, order: mx + i, active: true }); } }); } }, '+ Masa'),
        h('button', { class: 'btn sm danger', onclick: async () => { const open = d.tickets.some((t) => t.status === 'open' && tbs.some((b) => b.id === t.tableId)); if (open) { toast('Bu alanda açık hesap var.', 'err'); return; } if (await confirmBox(`"${a}" alanı ve masaları silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.settings.areas = x.settings.areas.filter((k) => k !== a); x.tables = x.tables.filter((t) => t.area !== a); }); } }, 'Alanı sil')),
      h('div', { class: 'chs' }, tbs.map((t) => h('button', { class: 'ch' + (t.active === false ? '' : ' on'), title: 'Tıkla: adı değiştir / sil', onclick: async () => { const n = await promptBox({ title: 'Masa adı', label: 'Ad (boş bırakıp Tamam = sil)', value: t.name }); if (n === null) return; if (!n.trim()) { if (d.tickets.some((k) => k.status === 'open' && k.tableId === t.id)) { toast('Masada açık hesap var.', 'err'); return; } mutate((x) => { x.tables = x.tables.filter((k) => k.id !== t.id); }); } else mutate((x) => { x.tables.find((k) => k.id === t.id).name = n.trim(); }); } }, t.name)))));
  }
  return out;
}

// ---------------- Kategoriler ----------------
function catModal(cat) {
  const c = cat ? clone(cat) : { id: uid(), name: '', code: '', c1: GRADIENTS[0][0], c2: GRADIENTS[0][1], image: '', order: 999, active: true, printerId: '' };
  const isNew = !cat; let codeTouched = !!cat;
  const body = h('div'); let m;
  const name = h('input', { class: 'inp', value: c.name, oninput: (e) => { c.name = e.target.value; if (!codeTouched) { c.code = codeOf(c.name); codeIn.value = c.code; } } });
  const codeIn = h('input', { class: 'inp', maxlength: 3, value: c.code, oninput: (e) => { codeTouched = true; c.code = e.target.value.toLocaleUpperCase('tr'); } });
  const file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onchange: async (e) => { const f = e.target.files[0]; if (f) { try { c.image = await fileToSmallDataUrl(f, 300); draw(); } catch (x) { toast(String(x.message || x), 'err'); } } } });
  function draw() {
    body.replaceChildren(
      h('div', { class: 'two' }, field('Kategori adı', name), field('Kısa kod (2 harf)', codeIn)),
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
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['', 'Kategori', 'Ürün', 'Yazıcı', 'Sıra', ''].map((x) => h('th', null, x)))),
      h('tbody', null, cats.map((c, i) => h('tr', { class: c.active === false ? 'off' : '' }, h('td', null, swatch(c)), h('td', null, h('b', null, c.name)),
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
  const it = item ? clone(item) : { id: uid(), name: '', categoryId: catId || (getData().categories[0] || {}).id, priceKurus: 0, image: '', vat: 10, costKurus: 0, active: true, available: true, options: [], order: 999 };
  const isNew = !item; const body = h('div'); let m;
  const file = h('input', { type: 'file', accept: 'image/*', style: { display: 'none' }, onchange: async (e) => { const f = e.target.files[0]; if (f) { try { it.image = await fileToSmallDataUrl(f, 420); draw(); } catch (x) { toast(String(x.message || x), 'err'); } } } });
  const opt = h('textarea', { class: 'inp', rows: 8, placeholder: '# Şeker *\nSade\nAz şekerli\nŞekerli\n\n# Ekstra +\nSüt | 5\nKaramel | 10' }, groupsToText(it.options));
  const price = h('input', { class: 'inp', inputmode: 'decimal', value: it.priceKurus ? (it.priceKurus / 100).toString().replace('.', ',') : '', oninput: (e) => { const v = parseTL(e.target.value); it.priceKurus = Number.isFinite(v) ? v : 0; } });
  const nm = h('input', { class: 'inp', value: it.name, oninput: (e) => { it.name = e.target.value; } });
  function draw() {
    body.replaceChildren(
      h('div', { class: 'two' }, field('Ürün adı', nm), field('Fiyat (₺)', price)),
      field('Kategori', sel(getData().categories.map((c) => [c.id, c.name]), it.categoryId, (v) => { it.categoryId = v; })),
      h('div', { class: 'setrow' }, h('div', { class: 'tools', style: { margin: 0 } }, file, it.image ? h('img', { src: it.image, style: { width: '64px', height: '64px', objectFit: 'cover', borderRadius: '10px' } }) : h('span', { class: 'tag' }, 'Resim yok'), h('button', { class: 'btn sm', onclick: () => file.click() }, it.image ? 'Resmi değiştir' : 'Resim ekle'), it.image ? h('button', { class: 'btn sm', onclick: () => { it.image = ''; draw(); } }, 'Kaldır') : null)),
      field('Seçenek grupları', opt, 'Satır başına bir seçenek. "# Grup adı" başlık; sonuna * = zorunlu, + = birden fazla seçilebilir. Ek ücret için "Ad | 5".'),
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
  return [h('p', { class: 'lead' }, 'Ödeme ekranında görünen yöntemler. "Tür" fişte ve muhasebede nasıl sayılacağını belirler.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => mutate((d) => { d.payMethods.push({ id: uid(), name: 'Yeni yöntem', kind: 'diger', active: true, order: Math.max(0, ...d.payMethods.map((x) => x.order)) + 1 }); }) }, '+ Yöntem ekle')),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ad', 'Tür', 'Açık', 'Sıra', ''].map((x) => h('th', null, x)))),
      h('tbody', null, ms.map((m) => h('tr', { class: m.active === false ? 'off' : '' }, h('td', null, inp(m.name, (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).name = v.trim() || m.name; }, { silent: true }))),
        h('td', null, sel(PAY_KINDS.map((k) => [k.id, k.label]), m.kind, (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).kind = v; }, { silent: true }))),
        h('td', null, toggle(m.active !== false, (v) => mutate((d) => { d.payMethods.find((k) => k.id === m.id).active = v; }))),
        h('td', null, h('button', { class: 'btn sm', onclick: () => reorder(ms, m.id, -1) }, '↑'), ' ', h('button', { class: 'btn sm', onclick: () => reorder(ms, m.id, 1) }, '↓')),
        h('td', null, h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`"${m.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((d) => { d.payMethods = d.payMethods.filter((k) => k.id !== m.id); }); } }, 'Sil')))))))];
}

// ---------------- Yazıcılar ----------------
async function printerModal(p) {
  const pr = p ? clone(p) : { id: uid(), name: '', type: 'windows', deviceName: '', ip: '', port: 9100, paperMm: 80, copies: 1, codePage: 13, active: true };
  const wins = await listPrinters();
  const body = h('div'); let m;
  function draw() {
    body.replaceChildren(
      field('Yazıcı adı (ör. Mutfak, Bar, Kasa)', h('input', { class: 'inp', value: pr.name, oninput: (e) => { pr.name = e.target.value; } })),
      field('Bağlantı türü', sel([['windows', 'Windows yazıcısı (USB / kurulu sürücü)'], ['network', 'Ağ yazıcısı (IP, ESC/POS)']], pr.type, (v) => { pr.type = v; draw(); })),
      pr.type === 'windows'
        ? field('Windows yazıcısı', sel([['', '— Seçin —'], ...wins.map((w) => [w.name, (w.displayName || w.name) + (w.isDefault ? ' (varsayılan)' : '')])], pr.deviceName, (v) => { pr.deviceName = v; if (!pr.name) { pr.name = v; draw(); } }), 'Liste boşsa yazıcı sürücüsünü Windows\'a kurduğunuzdan emin olun.')
        : h('div', { class: 'two' }, field('IP adresi', h('input', { class: 'inp', value: pr.ip, placeholder: '192.168.1.50', oninput: (e) => { pr.ip = e.target.value.trim(); } })), field('Port', h('input', { class: 'inp', type: 'number', value: pr.port, oninput: (e) => { pr.port = parseInt(e.target.value) || 9100; } }))),
      h('div', { class: 'three' }, field('Kağıt genişliği', sel([['58', '58 mm'], ['80', '80 mm']], String(pr.paperMm), (v) => { pr.paperMm = Number(v); })), field('Kopya sayısı', h('input', { class: 'inp', type: 'number', min: 1, max: 5, value: pr.copies, oninput: (e) => { pr.copies = Math.max(1, parseInt(e.target.value) || 1); } })), pr.type === 'network' ? field('Karakter tablosu (Türkçe)', h('input', { class: 'inp', type: 'number', value: pr.codePage, oninput: (e) => { pr.codePage = parseInt(e.target.value) || 13; } }), 'Çoğu yazıcıda 13 (CP857). Harfler bozuksa 19 deneyin.') : h('div')),
      rowSwitch('Kullanımda', null, pr.active !== false, (v) => { pr.active = v; }));
  }
  draw();
  const save = () => { if (!pr.name.trim()) { toast('Yazıcıya bir ad verin.', 'err'); return false; } if (pr.type === 'windows' && !pr.deviceName) { toast('Windows yazıcısını seçin.', 'err'); return false; } if (pr.type === 'network' && !pr.ip) { toast('IP adresi yazın.', 'err'); return false; } pr.name = pr.name.trim(); mutate((d) => { const i = d.printers.findIndex((x) => x.id === pr.id); if (i >= 0) d.printers[i] = pr; else d.printers.push(pr); }); return true; };
  m = openModal({ title: p ? 'Yazıcıyı düzenle' : 'Yazıcı ekle', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn gold', onclick: async () => { if (!save()) return; const r = await testPrint(pr); toast(r.ok ? 'Deneme fişi gönderildi.' : 'Hata: ' + r.error, r.ok ? 'ok' : 'err'); } }, 'Kaydet + Deneme fişi'), h('button', { class: 'btn primary', onclick: () => { if (save()) m.close(); } }, 'Kaydet')] });
}
function secYazicilar() {
  const d = getData(); const s = S();
  const popt = [['', '— Seçilmedi —'], ...d.printers.map((p) => [p.id, p.name])];
  return [h('p', { class: 'lead' }, 'Önce yazıcıları ekleyin; sonra fiş yazıcısını ve her kategorinin hangi yazıcıdan çıkacağını seçin.'),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => printerModal(null) }, '+ Yazıcı ekle')),
    h('div', { class: 'card' }, d.printers.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ad', 'Bağlantı', 'Kağıt', ''].map((x) => h('th', null, x)))),
      h('tbody', null, d.printers.map((p) => h('tr', { class: p.active === false ? 'off' : '' }, h('td', null, h('b', null, p.name)), h('td', null, p.type === 'network' ? `Ağ · ${p.ip}:${p.port}` : `Windows · ${p.deviceName}`), h('td', null, p.paperMm + ' mm'),
        h('td', { style: { textAlign: 'right' } }, h('button', { class: 'btn sm', onclick: async () => { const r = await testPrint(p); toast(r.ok ? 'Deneme fişi gönderildi.' : 'Hata: ' + r.error, r.ok ? 'ok' : 'err'); } }, 'Deneme fişi'), ' ', h('button', { class: 'btn sm', onclick: () => printerModal(p) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`"${p.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.printers = x.printers.filter((k) => k.id !== p.id); x.categories.forEach((c) => { if (c.printerId === p.id) c.printerId = ''; }); if (x.settings.receiptPrinterId === p.id) x.settings.receiptPrinterId = ''; if (x.settings.defaultKitchenPrinterId === p.id) x.settings.defaultKitchenPrinterId = ''; }); } }, 'Sil')))))) : h('div', { class: 'hint' }, 'Henüz yazıcı eklenmedi.')),
    h('div', { class: 'card' }, h('div', { class: 'two' }, field('Fiş / adisyon yazıcısı (kasa)', sel(popt, s.receiptPrinterId, (v) => mutate((x) => { x.settings.receiptPrinterId = v; }, { silent: true }))), field('Varsayılan mutfak yazıcısı', sel(popt, s.defaultKitchenPrinterId, (v) => mutate((x) => { x.settings.defaultKitchenPrinterId = v; }, { silent: true })), 'Kategoriye özel yazıcı seçilmemişse bu kullanılır.')),
      h('small', { style: { color: 'var(--mut)' } }, 'Kategori → yazıcı eşleştirmesi: Ayarlar › Kategoriler › Düzenle.')),
    h('div', { class: 'card' }, h('b', null, 'Kategori → yazıcı özeti'), h('div', { style: { marginTop: '8px' } }, [...d.categories].sort((a, b) => a.order - b.order).map((c) => h('div', { class: 'setrow' }, h('span', null, swatch(c), ' ', c.name), sel(popt, c.printerId || '', (v) => mutate((x) => { x.categories.find((k) => k.id === c.id).printerId = v; }, { silent: true }))))))];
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
  return [h('p', { class: 'lead' }, `${dateText()} — bugün kapanan hesaplar`),
    h('div', { class: 'card' }, h('div', { class: 'kv big' }, h('span', null, 'Toplam tahsilat'), h('span', null, tl(tot))), h('div', { class: 'kv' }, h('span', null, 'Kapanan hesap'), h('span', null, closed.length)), h('div', { class: 'kv' }, h('span', null, 'Hâlâ açık hesap'), h('span', null, open.length)),
      Object.entries(by).map(([k, v]) => h('div', { class: 'kv' }, h('span', null, k), h('b', null, tl(v))))),
    h('div', { class: 'card' }, h('b', null, 'Kapanan hesaplar'), h('table', { class: 'tbl' }, h('tbody', null, closed.map((t) => h('tr', null, h('td', null, '#' + t.no), h('td', null, t.name), h('td', null, timeText(t.closedAt || t.openedAt)), h('td', null, tl(t.payments.reduce((a, p) => a + p.amountKurus, 0))))))), !closed.length ? h('div', { class: 'hint' }, 'Bugün kapanan hesap yok.') : null)];
}

// ---------------- Kapanan hesaplar ----------------
function secKapanan() {
  const d = getData();
  const closed = d.tickets.filter((t) => t.status === 'closed').sort((a, b) => (b.closedAt || 0) - (a.closedAt || 0)).slice(0, 200);
  return [h('p', { class: 'lead' }, 'Kapanan hesapların son 200 tanesi. Fişi tekrar yazdırabilir veya hesabı yeniden açabilirsiniz.'),
    h('div', { class: 'card' }, closed.length ? h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['No', 'Hesap', 'Tarih', 'Tutar', 'Ödeme', ''].map((x) => h('th', null, x)))),
      h('tbody', null, closed.map((t) => h('tr', null, h('td', null, '#' + t.no), h('td', null, t.name), h('td', null, dateText(t.closedAt || t.openedAt) + ' ' + timeText(t.closedAt || t.openedAt)), h('td', null, tl(t.payments.reduce((a, p) => a + p.amountKurus, 0))), h('td', null, [...new Set(t.payments.map((p) => p.methodName.split(' – ')[0]))].join(', ')),
        h('td', { style: { textAlign: 'right' } }, h('button', { class: 'btn sm', onclick: async () => { const r = await printReceipt(t); toast(r.ok ? 'Fiş gönderildi' : r.error, r.ok ? 'ok' : 'err'); } }, 'Fişi yazdır'), ' ',
          h('button', { class: 'btn sm', onclick: async () => { if (d.tickets.some((x) => x.status === 'open' && t.tableId && x.tableId === t.tableId)) { toast('Bu masada açık hesap var.', 'err'); return; } if (await confirmBox('Hesap yeniden açılsın mı? Ödemeleri silinir.', { okText: 'Aç' })) { mutate((x) => { const k = x.tickets.find((z) => z.id === t.id); k.status = 'open'; k.payments = []; delete k.closedAt; }); go('#/ticket/' + t.id); } } }, 'Yeniden aç')))))) : h('div', { class: 'hint' }, 'Kapanan hesap yok.'))];
}

// ---------------- Cari ----------------
function secCari() {
  const d = getData();
  return [h('p', { class: 'lead' }, 'Cariye yazılan hesaplar burada toplanır. (Temel kayıt: borç görüntüleme ve tahsilat düşme.)'),
    d.cari.length ? d.cari.map((c) => { const bal = c.entries.reduce((a, e) => a + e.amountKurus, 0); return h('div', { class: 'card' }, h('div', { class: 'tools' }, h('b', { style: { flex: 1, fontSize: '17px' } }, c.name), h('span', { class: 'tag' }, 'Bakiye: ' + tl(bal)),
      h('button', { class: 'btn sm', onclick: async () => { const v = await promptBox({ title: 'Tahsilat', label: `${c.name} — alınan tutar (₺)`, inputmode: 'decimal' }); const k = parseTL(v); if (!(k > 0)) return; mutate((x) => { x.cari.find((z) => z.id === c.id).entries.push({ id: uid(), at: Date.now(), ticketNo: 0, amountKurus: -k, note: 'Tahsilat' }); }); } }, 'Tahsilat al'),
      h('button', { class: 'btn sm danger', onclick: async () => { if (await confirmBox(`"${c.name}" cari kaydı silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.cari = x.cari.filter((z) => z.id !== c.id); }); } }, 'Sil')),
      h('table', { class: 'tbl' }, h('tbody', null, [...c.entries].reverse().map((e) => h('tr', null, h('td', null, dateText(e.at) + ' ' + timeText(e.at)), h('td', null, e.ticketNo ? '#' + e.ticketNo : e.note || ''), h('td', { style: { textAlign: 'right', color: e.amountKurus < 0 ? 'var(--green)' : 'inherit' } }, tl(e.amountKurus))))))); }) : h('div', { class: 'hint' }, 'Henüz cari kayıt yok.')];
}

// ---------------- Menü al ----------------
function secMenu() {
  const c = S().cloud; const res = h('div'); const pass = h('input', { class: 'inp', type: 'password', autocomplete: 'off', placeholder: 'Şifre (kaydedilmez)' });
  return [h('p', { class: 'lead' }, 'Müptela Club\'taki kategori ve ürünleri bu programa kopyalar. Yalnızca OKUR; canlı sisteme hiçbir şey yazmaz.'),
    h('div', { class: 'card' },
      !isNative ? h('div', { class: 'hint' }, 'Bu özellik yalnızca kurulu programda çalışır.') : null,
      h('div', { class: 'two' }, field('Firebase Web API anahtarı', inp(c.apiKey, (v) => mutate((d) => { d.settings.cloud.apiKey = v.trim(); }, { silent: true }), { placeholder: 'AIza…' }), 'Firebase konsolu › Proje ayarları › Web API Key'), field('Proje kimliği', inp(c.projectId, (v) => mutate((d) => { d.settings.cloud.projectId = v.trim(); }, { silent: true })))),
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
function staffModal(st) {
  const x = st ? clone(st) : { id: uid(), name: '', role: 'garson', pinHash: '', active: true, perms: [...ROLES.garson.perms] };
  let newPin = ''; const body = h('div'); let m;
  const name = h('input', { class: 'inp', value: x.name, oninput: (e) => { x.name = e.target.value; } });
  const pin = h('input', { class: 'inp', type: 'password', inputmode: 'numeric', maxlength: 4, placeholder: x.pinHash ? '•••• (değiştirmek için yeni 4 hane)' : '4 haneli PIN', oninput: (e) => { newPin = e.target.value.replace(/\D/g, '').slice(0, 4); e.target.value = newPin; } });
  function draw() {
    body.replaceChildren(
      h('div', { class: 'two' }, field('Ad', name), field('PIN (4 hane)', pin)),
      field('Rol (yetkileri hazır doldurur)', sel(Object.entries(ROLES).map(([k, r]) => [k, r.label]), x.role, (v) => { x.role = v; x.perms = [...ROLES[v].perms]; draw(); })),
      h('div', { class: 'card' }, h('b', null, 'Yetkiler'), PERMS.map(([k, lab]) => h('div', { class: 'setrow' }, h('span', null, lab), toggle(x.perms.includes(k), (v) => { x.perms = v ? [...new Set([...x.perms, k])] : x.perms.filter((q) => q !== k); })))),
      rowSwitch('Çalışıyor (kapalıysa giriş yapamaz)', null, x.active !== false, (v) => { x.active = v; }));
  }
  draw();
  m = openModal({ title: st ? 'Personeli düzenle' : 'Yeni personel', body, footer: [h('button', { class: 'btn ghost', onclick: () => m.close() }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: async () => {
    if (!x.name.trim()) { toast('Ad yazın.', 'err'); return; }
    if (newPin) { if (newPin.length !== 4) { toast('PIN 4 haneli olmalı.', 'err'); return; } if (await pinTaken(newPin, x.id)) { toast('Bu PIN başka bir personelde var.', 'err'); return; } x.pinHash = await hashPin(newPin, x.id); }
    x.name = x.name.trim();
    const others = getData().staff.filter((k) => k.id !== x.id && k.active !== false && (k.perms || []).includes('personel') && k.pinHash);
    if (S().requireLogin && !others.length && !((x.perms || []).includes('personel') && x.active !== false && x.pinHash)) { toast('Giriş zorunluyken PIN\'li, personel yetkili en az bir yönetici kalmalı.', 'err'); return; }
    mutate((d) => { const i = d.staff.findIndex((k) => k.id === x.id); if (i >= 0) d.staff[i] = x; else d.staff.push(x); });
    m.close();
  } }, 'Kaydet')] });
}
function secPersonel() {
  const d = getData(); const s = S();
  const eligible = d.staff.some((k) => k.active !== false && k.pinHash && (k.perms || []).includes('personel'));
  return [h('p', { class: 'lead' }, 'Personel ekleyin, rol ve yetki verin. Giriş zorunlu olursa herkes kendi 4 haneli PIN\'i ile girer; hesaplarda o kişinin adı görünür.'),
    h('div', { class: 'card' },
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Girişte PIN zorunlu olsun'), h('small', null, eligible ? 'Açılınca program her açılışta PIN ister.' : 'Önce PIN\'i olan bir yönetici tanımlayın.')),
        toggle(!!s.requireLogin, async (v) => {
          if (v) {
            if (!eligible) { toast('Önce PIN\'i olan, personel yetkili bir yönetici ekleyin.', 'err'); go(location.hash); return; }
            const code = newRecoveryCode(); const me = d.staff.find((k) => k.active !== false && k.pinHash && (k.perms || []).includes('personel')); if (me) startSession(me.id);
            mutate((x) => { x.settings.requireLogin = true; x.settings.recoveryCode = code; });
            openModal({ title: 'Kurtarma kodunuz', body: h('div', null, h('p', null, 'PIN unutulursa giriş ekranında bu kodla yönetici olarak girebilirsiniz. Bir kâğıda yazıp güvenli bir yerde saklayın:'), h('div', { class: 'bigamt', style: { letterSpacing: '4px' } }, code)), footer: [h('button', { class: 'btn primary', onclick: (e) => e.target.closest('.modal-bg').remove() }, 'Yazdım, tamam')] });
          } else mutate((x) => { x.settings.requireLogin = false; });
        }))),
    h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: () => staffModal(null) }, '+ Personel ekle')),
    h('div', { class: 'card' }, h('table', { class: 'tbl' }, h('thead', null, h('tr', null, ['Ad', 'Rol', 'PIN', 'Durum', ''].map((q) => h('th', null, q)))),
      h('tbody', null, d.staff.map((k) => h('tr', { class: k.active === false ? 'off' : '' }, h('td', null, h('b', null, k.name)), h('td', null, (ROLES[k.role] || {}).label || k.role), h('td', null, k.pinHash ? 'Var' : h('span', { class: 'tag' }, 'Yok')), h('td', null, k.active === false ? 'Pasif' : 'Çalışıyor'),
        h('td', { style: { textAlign: 'right' } }, h('button', { class: 'btn sm', onclick: () => staffModal(k) }, 'Düzenle'), ' ', h('button', { class: 'btn sm danger', onclick: async () => {
          const rest = d.staff.filter((q) => q.id !== k.id && q.active !== false && q.pinHash && (q.perms || []).includes('personel'));
          if (s.requireLogin && !rest.length) { toast('Giriş zorunluyken son yöneticiyi silemezsiniz.', 'err'); return; }
          if (d.staff.length <= 1) { toast('En az bir personel kalmalı.', 'err'); return; }
          if (k.id === (currentStaff() || {}).id) { toast('Kendi hesabınızı silemezsiniz.', 'err'); return; }
          if (await confirmBox(`"${k.name}" silinsin mi?`, { danger: true, okText: 'Sil' })) mutate((x) => { x.staff = x.staff.filter((q) => q.id !== k.id); });
        } }, 'Sil')))))))];
}

// ---------------- Veri ----------------
function secVeri() {
  return [h('p', { class: 'lead' }, 'Tüm veriler bu bilgisayarda tutulur. Düzenli yedek alın.'),
    h('div', { class: 'card' },
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Yedek al'), h('small', null, 'Tüm menü, ayar ve hesapları bir dosyaya kaydeder.')), h('button', { class: 'btn primary', onclick: async () => { const r = await exportData(getData()); if (r && r.ok) toast('Yedek kaydedildi.'); else if (r && r.error) toast(r.error, 'err'); } }, 'Yedeği kaydet')),
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Yedekten geri yükle'), h('small', null, 'Mevcut veriler yedektekilerle değiştirilir.')), h('button', { class: 'btn', onclick: async () => { const r = await importDataFile(); if (!r || !r.ok) { if (r && r.error) toast(r.error, 'err'); return; } if (r.data && r.data.settings && await confirmBox('Mevcut veriler silinip yedek yüklensin mi?', { danger: true, okText: 'Yükle' })) { await replaceAll(r.data); toast('Geri yüklendi.'); } else if (!(r.data && r.data.settings)) toast('Geçerli bir yedek dosyası değil.', 'err'); } }, 'Dosya seç')),
      h('div', { class: 'setrow' }, h('div', null, h('b', null, 'Deneme verisini sıfırla'), h('small', null, 'Her şeyi silip örnek menü ve masalarla yeniden başlar.')), h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('TÜM veriler silinip örnek veriler yüklensin mi? Geri alınamaz.', { danger: true, okText: 'Sıfırla' })) { await replaceAll(seedData()); toast('Sıfırlandı.'); go('#/tables'); } } }, 'Sıfırla')))];
}

const VIEWS = { genel: secGenel, alanlar: secAlanlar, kategoriler: secKategoriler, urunler: secUrunler, odeme: secOdeme, yazicilar: secYazicilar, fis: secFis, kapanan: secKapanan, personel: secPersonel, ozet: secOzet, cari: secCari, menu: secMenu, veri: secVeri };

export function renderSettings(section) {
  if (!VIEWS[section]) section = 'genel';
  if (!can(needOf(section))) { const ok = SECTIONS.find(([k]) => can(needOf(k))); if (!ok) { setTimeout(() => go('#/tables'), 0); return h('div'); } section = ok[0]; }
  const title = (SECTIONS.find((x) => x[0] === section) || [])[1];
  const nav = h('div', { class: 'snav' }, h('button', { onclick: () => go('#/tables') }, '← Açık Masalar'), SECTIONS.filter(([k]) => can(needOf(k))).map(([k, l]) => h('button', { class: k === section ? 'on' : '', 'data-sec': k, onclick: () => go('#/settings/' + k) }, l)));
  return h('div', { class: 'settings' }, nav, h('div', { class: 'sbody' }, h('h2', null, title), VIEWS[section]()));
}
void tlShort; void catById;
