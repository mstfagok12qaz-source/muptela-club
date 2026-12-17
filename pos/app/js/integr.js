// Ayarlar: QR Menü, Ek Ekran, Entegrasyon, Yapay Zekâ + Asistan ekranı
import { h, tl, tlShort, dateText } from './util.js';
import { S, getData, mutate, logAct } from './store.js';
import { toast, openModal, field, toggle, confirmBox } from './ui.js';
import { qrSvg } from './qr.js';
import { lanState, applyLan, menuUrls, buildMenu, genToken, emit, publishNow } from './lan.js';
import { displayList, displayOpen, displayClose, displayIsOpen, saveTextFile, printHtml, aiAsk, isNative, lanStatus } from './native.js';
import { htmlDoc } from './print.js';
import { rangeFor, computeReport } from './reports.js';
import { go } from './main.js';
import { cloudLogin, cloudLogout, syncMenu, cloudState, clubCourierList, loadClubCouriers } from './cloud.js';
import { couriers, courierToken } from './delivery.js';
import { tgoGet, tgoSet, tgoTest, tgoStore } from './native.js';
import { cloudFn } from './cloud.js';
// Trendyol bağlantı bilgilerini buluta (yalnızca sunucuda, yetkili hesaplara açık) yedekler: yeniden kurulumda elle girmeye gerek kalmaz.
async function tgoBulutaYaz(f, enabled) { try { await cloudFn('tgoAyarKaydet', { supplierId: f.supplierId, storeId: f.storeId, executor: f.executor, env: f.env, apiKey: f.apiKey, apiSecret: f.apiSecret, autoAccept: f.autoAccept, prepMin: f.prepMin, enabled }); } catch (e) { /* bulut yoksa yerel çalışır */ } }

const row = (title, desc, checked, on) => h('div', { class: 'setrow' }, h('div', null, h('b', null, title), desc ? h('small', null, desc) : null), toggle(checked, on));
const sel = (opts, v, onchange) => { const s = h('select', { class: 'inp' }, opts.map(([val, lab]) => h('option', { value: val, selected: String(val) === String(v) }, lab))); s.addEventListener('change', () => onchange(s.value)); return s; };
const txt = (key, opts = {}) => h('input', { class: 'inp', type: opts.type || 'text', value: S()[key] || '', placeholder: opts.ph || '', autocomplete: 'off', onchange: (e) => mutate((d) => { d.settings[key] = e.target.value.trim(); }, { silent: true }) });
const copy = async (t) => { try { await navigator.clipboard.writeText(t); toast('Kopyalandı.'); } catch { toast('Kopyalanamadı: ' + t, 'err'); } };
const set = (k, v, silent = true) => mutate((d) => { d.settings[k] = v; }, { silent });

// ---------------- QR Menü ----------------
let qrPick = 0;
async function staticMenuHtml() {
  const t = await (await fetch('menu.html', { cache: 'no-store' })).text();
  return t.replace('<script>\n(function(){', '<script>window.__MENU__=' + JSON.stringify(buildMenu()).replace(/</g, '\\u003c') + ';</script>\n<script>\n(function(){');
}
function qrSheet(urls, titleFn, labels) {
  const cells = labels.map((lb) => `<div class="c"><div class="t">${titleFn(lb)}</div>${qrSvg(urls(lb), { px: 260 })}<div class="s">Menü için kodu okutun</div></div>`).join('');
  return htmlDoc(`<style>.g{display:flex;flex-wrap:wrap;gap:14px}.c{width:300px;text-align:center;border:2px solid #0E2B22;border-radius:14px;padding:10px;page-break-inside:avoid}.t{font:700 20px sans-serif;margin-bottom:4px}.s{font:14px sans-serif;color:#444}</style><div class="g">${cells}</div>`, 210);
}
export function secMenuQr() {
  const s = S(); const urls = menuUrls(); if (qrPick >= urls.length) qrPick = 0; const url = urls[qrPick] || '';
  let svg = ''; let qerr = '';
  if (url) { try { svg = qrSvg(url, { px: 260 }); } catch (e) { qerr = String(e.message || e); } }
  const printOne = async () => { const r = await printHtml({ html: qrSheet(() => url, () => s.business, ['x']), deviceName: '', widthMm: 210, copies: 1, silent: false }); if (!r.ok && r.error) toast(r.error, 'err'); };
  const printTables = async () => {
    const tabs = getData().tables.filter((t) => t.active !== false && t.area !== 'Paket Servis');
    const join = url.includes('?') ? '&' : '?';
    const r = await printHtml({ html: qrSheet((n) => url + join + 'masa=' + encodeURIComponent(n), (n) => n, tabs.map((t) => t.name)), deviceName: '', widthMm: 210, copies: 1, silent: false }); if (!r.ok && r.error) toast(r.error, 'err');
  };
  return [h('p', { class: 'lead' }, 'Müşteriler masadaki QR kodu telefonla okutup menüyü görür. İki yol var: işletmenin Wi-Fi ağı üzerinden (hemen çalışır) veya internette yayınlanan bir adres üzerinden (her yerden çalışır).'),
    h('div', { class: 'card' }, h('b', null, '1) Wi-Fi üzerinden (yerel ağ)'),
      row('Menü sunucusunu aç', 'Bu bilgisayar açıkken, aynı Wi-Fi\'ye bağlı telefonlar menüyü açabilir. Windows ilk açılışta güvenlik duvarı sorabilir: "Özel ağlar"a izin verin.', !!s.lanEnabled, async (v) => { set('lanEnabled', v); await applyLan(); go(location.hash); }),
      h('div', { class: 'two' }, field('Port', h('input', { class: 'inp', inputmode: 'numeric', value: s.lanPort || 8787, onchange: async (e) => { set('lanPort', parseInt(e.target.value) || 8787); await applyLan(); go(location.hash); } }))),
      s.lanEnabled ? h('div', { class: 'hint' }, lanState.running ? 'Çalışıyor: ' + lanState.ips.map((i) => `http://${i}:${lanState.port}/menu`).join('  ·  ') : (lanState.error || (isNative ? 'Başlatılıyor…' : 'Yalnızca kurulu programda çalışır.'))) : null),
    h('div', { class: 'card' }, h('b', null, '2) İnternet adresi (isteğe bağlı)'),
      field('Yayınlanmış menü adresi', txt('menuBaseUrl', { ph: 'https://…' }), 'Menüyü bir web adresinde yayınlarsanız buraya yazın; QR bu adresi kullanır. Yayın için aşağıdaki "HTML dosyası olarak kaydet" ile oluşan tek dosya yeterlidir.'),
      h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: async () => { const r = await saveTextFile('menu.html', await staticMenuHtml()); if (r.ok) toast('Menü dosyası kaydedildi.'); } }, 'Menüyü HTML dosyası olarak kaydet'))),
    h('div', { class: 'card' }, h('b', null, 'Müşteri siparişi ve garson çağırma (üyeliksiz)'),
      h('div', { class: 'hint' }, 'QR menüyü açan kişi üye olmak zorunda değildir; puan/üyelik bölümü yoktur. Müşteri yalnızca ürünleri görür, sipariş verir veya garson çağırır. Garsonlar masa ve sipariş içeriğini görür, müşteri bilgisi tutulmaz. Wi-Fi menü sunucusu açıkken çalışır.'),
      row('Müşteriler QR\'dan sipariş verebilsin', null, !!s.qrOrder, (v) => { set('qrOrder', v); applyLan(); }),
      row('Gelen QR siparişi otomatik onayla', 'Kapalıysa garson onaylayana kadar masaya eklenmez (önerilir).', !!s.qrAutoAccept, (v) => set('qrAutoAccept', v)),
      row('Müşteri garson çağırabilsin', null, !!s.qrCall, (v) => { set('qrCall', v); applyLan(); }),
      field('Çağrı seçenekleri (virgülle ayırın)', h('input', { class: 'inp', value: s.qrCallReasons || 'Garson çağır, Hesap iste, Peçete / su', onchange: (e) => { set('qrCallReasons', e.target.value); applyLan(); } }))),
    h('div', { class: 'card' }, h('b', null, 'Menü görünümü'),
      field('Karşılama yazısı', txt('menuIntro')), row('Fiyatları göster', null, s.menuShowPrices !== false, (v) => set('menuShowPrices', v)), row('Tükenen ürünleri göster ("Tükendi" etiketiyle)', null, s.menuShowUnavail !== false, (v) => set('menuShowUnavail', v)),
      h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: async () => { publishNow(); const html = await staticMenuHtml(); openModal({ title: 'Menü önizleme', wide: true, body: h('iframe', { srcdoc: html, style: { width: '100%', height: '60vh', border: '1px solid #ddd', borderRadius: '10px' } }) }); } }, 'Önizle'))),
    h('div', { class: 'card' }, h('b', null, 'QR kod'),
      !url ? h('div', { class: 'hint' }, 'QR üretmek için yukarıdan bir yol açın: Wi-Fi menü sunucusu veya yayınlanmış adres.') : [
        urls.length > 1 ? field('Adres', sel(urls.map((u, i) => [i, u]), qrPick, (v) => { qrPick = Number(v); go(location.hash); })) : h('div', { class: 'hint' }, url),
        qerr ? h('div', { class: 'hint' }, qerr) : h('div', { style: { display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' } }, h('div', { html: svg, style: { width: '260px', height: '260px', background: '#fff', borderRadius: '12px' } }),
          h('div', { class: 'tools', style: { flexDirection: 'column', alignItems: 'flex-start' } }, h('button', { class: 'btn', onclick: () => copy(url) }, 'Adresi kopyala'), h('button', { class: 'btn primary', onclick: printOne }, 'QR sayfasını yazdır'), h('button', { class: 'btn', onclick: printTables }, 'Masa masa QR yazdır'), h('small', { style: { color: 'var(--mut)' } }, 'Masa QR\'ı menüde "Masa 5" gibi bir etiket gösterir.')))])];
}

// ---------------- Ek Ekran ----------------
export function secEkEkran() {
  const s = S(); const body = h('div');
  (async () => {
    const list = await displayList(); const open = await displayIsOpen();
    body.replaceChildren(
      field('Gösterilecek ekran', sel(list.map((d) => [d.index, d.label]), s.displayMonitor ?? 1, (v) => set('displayMonitor', parseInt(v)))),
      h('div', { class: 'tools' }, open ? h('button', { class: 'btn danger', onclick: async () => { await displayClose(); go(location.hash); } }, 'Ek ekranı kapat') : h('button', { class: 'btn primary', onclick: async () => { const r = await displayOpen({ monitor: S().displayMonitor ?? 1 }); if (r && r.ok === false) toast(r.error, 'err'); else toast(r.multi ? 'Ek ekran açıldı.' : 'Tek ekran var; müşteri ekranı pencere olarak açıldı (Esc ile kapanır).'); setTimeout(() => go(location.hash), 300); } }, 'Ek ekranı aç')),
      list.length < 2 ? h('div', { class: 'hint' }, 'Şu an tek ekran görünüyor. İkinci bir monitör/TV bağlayınca "Ekran 2" listede çıkar; ekranı yine de pencere olarak deneyebilirsiniz.') : null);
  })();
  const lanUrl = lanState.running && lanState.ips[0] ? `http://${lanState.ips[0]}:${lanState.port}/display.html` : '';
  return [h('p', { class: 'lead' }, 'Müşteri tarafına bakan ikinci ekran: siparişte eklediğiniz ürünler ve toplam anlık görünür; hesap yokken karşılama yazısı ve ürün resimleri döner.'),
    h('div', { class: 'card' }, row('Program açılınca ek ekranı otomatik aç', null, !!s.displayEnabled, (v) => set('displayEnabled', v)), body),
    h('div', { class: 'card' }, h('b', null, 'Ekran içeriği'), field('Karşılama yazısı (boştayken)', txt('displayMsg')), field('Alt yazı', txt('displayFooter')),
      h('small', { style: { color: 'var(--mut)' } }, 'Resimli ürünler boş ekranda sırayla gösterilir. Fiyat gösterimi QR Menü ayarını izler.')),
    h('div', { class: 'card' }, h('b', null, 'Tablet / ikinci cihazla kullanım'),
      lanUrl ? h('div', null, h('p', { class: 'lead', style: { margin: '6px 0' } }, 'Aynı Wi-Fi\'deki bir tablet/telefonun tarayıcısında şu adresi açın:'), h('div', { class: 'tools' }, h('code', null, lanUrl), h('button', { class: 'btn sm', onclick: () => copy(lanUrl) }, 'Kopyala'))) : h('div', { class: 'hint' }, 'Bunun için QR Menü bölümünde "Menü sunucusunu aç" etkin olmalı.'))];
}

// ---------------- Entegrasyon ----------------
export function secEntegrasyon() {
  const s = S(); const urls = lanState.running ? lanState.ips.map((i) => `http://${i}:${lanState.port}/api/order`) : [];
  const sample = `{
  "source": "Telefon",
  "customer": "Ahmet Bey",
  "phone": "05xx xxx xx xx",
  "address": "Reyhanlı, ...",
  "note": "Zil çalışmıyor",
  "items": [ { "name": "Türk Kahvesi", "qty": 2, "note": "orta" } ]
}`;
  return [h('p', { class: 'lead' }, 'POS\'u başka sistemlerle konuşturun: hesaplar kapanınca dışarıya bildirim gönderin, dışarıdan gelen siparişleri Paket Servis\'e düşürün.'),
    h('div', { class: 'card' }, h('b', null, 'Giden bildirim (Webhook)'), h('p', { class: 'lead', style: { margin: '4px 0 8px' } }, 'Seçtiğiniz olayda adresinize JSON gönderilir. Zapier, Make, n8n veya kendi sunucunuzla muhasebe, Google Sheets, WhatsApp bildirimi gibi işler bağlanabilir.'),
      field('Webhook adresi', txt('webhookUrl', { ph: 'https://…' })), field('Gizli anahtar (isteğe bağlı, "X-Muptela-Secret" başlığında gider)', txt('webhookSecret', { type: 'password' })),
      row('Hesap kapanınca gönder', null, s.webhookOnClose !== false, (v) => set('webhookOnClose', v)), row('Mutfağa gönderilince gönder', null, !!s.webhookOnSend, (v) => set('webhookOnSend', v)),
      h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: async () => { const { sendWebhook } = await import('./native.js'); const u = S().webhookUrl; if (!u) { toast('Önce adres yazın.', 'err'); return; } const r = await sendWebhook({ url: u, secret: S().webhookSecret, body: { event: 'test', business: S().business, at: new Date().toISOString() } }); toast(r.ok ? 'Test gönderildi (HTTP ' + r.status + ').' : 'Gönderilemedi: ' + (r.error || 'HTTP ' + r.status), r.ok ? 'ok' : 'err'); } }, 'Test gönder'))),
    h('div', { class: 'card' }, h('b', null, 'Gelen sipariş (API)'), h('p', { class: 'lead', style: { margin: '4px 0 8px' } }, 'Dışarıdan gelen siparişler (telefon formu, web sitesi, aracı yazılım) bu adrese POST edilir ve "Paket Servis"te açık hesap olarak görünür. Ürün adı menüyle eşleşirse fiyat otomatik gelir.'),
      row('Gelen sipariş API\'sini aç', 'Yerel ağ sunucusu (QR Menü › Menü sunucusunu aç) de açık olmalı.', !!s.apiOrderEnabled, async (v) => { if (v && !s.apiToken) set('apiToken', genToken()); set('apiOrderEnabled', v); await applyLan(); go(location.hash); }),
      s.apiOrderEnabled ? h('div', null,
        field('Erişim anahtarı (token)', h('div', { class: 'tools', style: { margin: 0 } }, h('input', { class: 'inp', readonly: true, value: s.apiToken || '' }), h('button', { class: 'btn sm', onclick: () => copy(s.apiToken) }, 'Kopyala'), h('button', { class: 'btn sm', onclick: async () => { if (await confirmBox('Yeni anahtar üretilsin mi? Eski anahtarı kullanan sistemler çalışmayı bırakır.', { okText: 'Üret' })) { set('apiToken', genToken()); await applyLan(); go(location.hash); } } }, 'Yenile'))),
        urls.length ? h('div', { class: 'hint' }, 'Adres: ' + urls.join('  ·  ')) : h('div', { class: 'hint' }, lanState.error || 'Yerel ağ sunucusu kapalı.'),
        h('pre', { style: { background: 'var(--cream)', padding: '10px', borderRadius: '10px', overflow: 'auto', fontSize: '12px' } }, `POST ${urls[0] || 'http://IP:8787/api/order'}\nX-Token: ${s.apiToken}\nContent-Type: application/json\n\n${sample}`)) : null),
    h('div', { class: 'card' }, h('b', null, 'Müptela Club'), h('p', { class: 'lead', style: { margin: '4px 0 8px' } }, 'Mevcut Müptela Club menüsünü salt okunur olarak içeri alabilirsiniz (Club sistemine hiçbir şey yazılmaz).'), h('button', { class: 'btn', onclick: () => go('#/settings/menu') }, 'Menü aktarma ekranına git')),
    h('div', { class: 'card' }, h('b', null, 'Yemeksepeti / Getir / Trendyol Go'), h('p', { class: 'lead', style: { margin: '4px 0 0' } }, 'Bu platformlar siparişi yalnızca kendi ortak (partner) API anlaşmasıyla, onaylı hesaplara açar; anahtarları platformdan başvuruyla alınır. Anahtarlar elinize geçince bir aracı yazılım (örn. Make/n8n) bu platformlardan gelen siparişi yukarıdaki "Gelen sipariş" adresine iletebilir; ayrıca doğrudan bağlantı yazılması gerekir.'))];
}

// ---------------- Yapay Zekâ ayarları ----------------
export function secAi() {
  const s = S();
  return [h('p', { class: 'lead' }, 'Satış verilerinizi yorumlayan, sorularınızı yanıtlayan ve ürün açıklaması yazan asistan. Çalışması için kendi Anthropic API anahtarınız gerekir. Anahtarı yalnızca siz yazarsınız; bu bilgisayarda yerel veri dosyasında tutulur.'),
    h('div', { class: 'card' }, row('Yapay zekâ asistanını aç', 'Soldaki menüde "Asistan" görünür. Anahtarsız da günlük özet/içgörü kartları çalışır.', !!s.aiEnabled, (v) => { set('aiEnabled', v, false); }),
      field('API anahtarı', h('input', { class: 'inp', type: 'password', autocomplete: 'off', placeholder: s.aiKey ? '•••••••• (kayıtlı; değiştirmek için yeni anahtar yazın)' : 'sk-ant-…', onchange: (e) => { const v = e.target.value.trim(); if (v) { set('aiKey', v); toast('Anahtar kaydedildi.'); e.target.value = ''; go(location.hash); } } })),
      field('Model', txt('aiModel', { ph: 'claude-sonnet-5-5' }), 'Varsayılan claude-sonnet-5-5. Anthropic\'in sunduğu başka bir model adı yazabilirsiniz.'),
      h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: async () => { const r = await aiAsk({ key: S().aiKey, model: S().aiModel, system: 'Kısa yanıt ver.', messages: [{ role: 'user', content: 'Merhaba, tek kelime ile cevap ver.' }] }); toast(r.ok ? 'Bağlantı başarılı.' : r.error, r.ok ? 'ok' : 'err'); } }, 'Bağlantıyı dene'), s.aiKey ? h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Kayıtlı anahtar silinsin mi?', { danger: true, okText: 'Sil' })) { set('aiKey', '', false); go(location.hash); } } }, 'Anahtarı sil') : null)),
    h('div', { class: 'card' }, h('b', null, 'Gizlilik'), h('p', { class: 'lead', style: { margin: '4px 0 0' } }, 'Asistana sorduğunuzda soru ve özet satış rakamları (ürün adı, adet, ciro, saat dağılımı) Anthropic\'e gönderilir. Müşteri adı, telefon, adres ve cari bilgileri gönderilmez. Anahtar yedek dosyanıza da girer; yedeği başkasıyla paylaşmayın.'))];
}

// ---------------- Asistan ekranı ----------------
let chat = []; let busy = false;
function insights() {
  const d = getData(); const s = S();
  const today = computeReport(d.tickets, rangeFor('bugun')); const week = computeReport(d.tickets, rangeFor('hafta'));
  const prods = Object.entries(week.byProduct).sort((a, b) => b[1].rev - a[1].rev);
  const sold = new Set(Object.keys(week.byProduct));
  const slow = d.items.filter((i) => i.active !== false && !sold.has(i.name)).map((i) => i.name);
  const peak = week.byHour.reduce((m, v, i) => (v > m[1] ? [i, v] : m), [0, 0]);
  const avgDay = week.total / 7;
  const low = d.items.filter((i) => i.stock != null && i.stock <= 5).map((i) => `${i.name} (${i.stock})`);
  const old = d.tickets.filter((t) => t.status === 'open' && Date.now() - t.openedAt > (s.alertMin || 60) * 60000).length;
  return { today, week, prods, slow, peak, avgDay, low, old };
}
function context() {
  const d = getData(); const I = insights();
  return `İşletme: ${S().business}. Tarih: ${dateText()}.\nBugün: ${I.today.count} hesap, ciro ${(I.today.total / 100).toFixed(0)} TL.\nSon 7 gün: ${I.week.count} hesap, ciro ${(I.week.total / 100).toFixed(0)} TL, günlük ortalama ${(I.avgDay / 100).toFixed(0)} TL.\nEn çok satan (7 gün): ${I.prods.slice(0, 12).map(([n, v]) => `${n} x${v.qty} (${(v.rev / 100).toFixed(0)} TL)`).join('; ') || 'veri yok'}.\n7 günde hiç satılmayan: ${I.slow.slice(0, 25).join(', ') || 'yok'}.\nSaat bazlı ciro (7 gün, TL): ${I.week.byHour.map((v, i) => `${i}:${(v / 100).toFixed(0)}`).filter((x) => !x.endsWith(':0')).join(' ')}.\nÖdeme yöntemleri: ${Object.entries(I.week.byMethod).map(([k, v]) => `${k} ${(v / 100).toFixed(0)}`).join(', ')}.\nMenü: ${d.items.filter((i) => i.active !== false).slice(0, 80).map((i) => `${i.name} ${(i.priceKurus / 100).toFixed(0)}TL`).join(', ')}.`;
}
export function renderAssistant() {
  const s = S(); const I = insights();
  const card = (t, b) => h('div', { class: 'card' }, h('b', null, t), h('div', { style: { marginTop: '6px' } }, b));
  const list = h('div', { class: 'chatlist' }, chat.map((m) => h('div', { class: 'msgb ' + m.role }, m.content)), busy ? h('div', { class: 'msgb assistant' }, 'Düşünüyor…') : null);
  const ta = h('textarea', { class: 'inp', rows: 2, placeholder: 'Sorunuzu yazın… (örn. Bu hafta neden akşam satışları düştü?)' });
  async function ask(q) {
    q = (q || '').trim(); if (!q || busy) return;
    if (!S().aiKey) { toast('Önce Ayarlar › Yapay Zeka bölümünde API anahtarı girin.', 'err'); return; }
    chat.push({ role: 'user', content: q }); busy = true; go(location.hash);
    const r = await aiAsk({ key: S().aiKey, model: S().aiModel, system: 'Sen bir kafe/restoran işletme danışmanısın. Türkçe, kısa, somut ve uygulanabilir yanıt ver. Sadece verilen rakamlara dayan; veri yoksa varsayım yaptığını söyle.\n\n' + context(), messages: chat.map((m) => ({ role: m.role, content: m.content })) });
    busy = false; chat.push({ role: 'assistant', content: r.ok ? r.text : 'Hata: ' + r.error }); logAct('Asistana soruldu', q.slice(0, 80)); go(location.hash);
    setTimeout(() => { const l = document.querySelector('.chatlist'); if (l) l.scrollTop = l.scrollHeight; }, 30);
  }
  const chips = ['Bugünü kısaca özetle', 'Hangi ürünleri öne çıkarmalıyım?', 'Satılmayan ürünler için ne yapmalıyım?', 'Haftalık satışı yorumla', 'Yoğun saatler için personel önerisi'];
  return h('div', { class: 'main' }, h('h2', { style: { margin: '0 0 4px' } }, 'Asistan'), h('p', { style: { color: 'var(--mut)', margin: '0 0 12px' } }, 'Satış verilerinizden otomatik içgörüler ve yapay zekâ ile soru-cevap.'),
    h('div', { class: 'stats' },
      h('div', { class: 'stat s2' }, h('small', null, 'Bugün'), h('b', null, tl(I.today.total))), h('div', { class: 'stat s1' }, h('small', null, 'Günlük ort. (7 gün)'), h('b', null, tl(Math.round(I.avgDay)))),
      h('div', { class: 'stat s3' }, h('small', null, 'En yoğun saat'), h('b', null, I.peak[1] ? `${String(I.peak[0]).padStart(2, '0')}:00` : '—')), h('div', { class: 'stat s5' }, h('small', null, 'Uzun açık hesap'), h('b', null, I.old))),
    h('div', { class: 'two' },
      card('Çok satanlar (7 gün)', I.prods.length ? h('ol', { style: { margin: 0, paddingLeft: '18px' } }, I.prods.slice(0, 6).map(([n, v]) => h('li', null, `${n} — ${v.qty} adet · ${tl(v.rev)}`))) : h('span', { class: 'hint' }, 'Henüz kapanmış satış yok.')),
      card('Dikkat', h('ul', { style: { margin: 0, paddingLeft: '18px' } },
        I.slow.length ? h('li', null, `7 gündür hiç satılmayan ${I.slow.length} ürün var: ${I.slow.slice(0, 5).join(', ')}${I.slow.length > 5 ? '…' : ''}`) : null,
        I.low.length ? h('li', null, 'Stok azaldı: ' + I.low.join(', ')) : null, I.old ? h('li', null, `${I.old} hesap uzun süredir açık.`) : null,
        I.today.total && I.avgDay ? h('li', null, I.today.total >= I.avgDay ? 'Bugün günlük ortalamanın üstünde.' : `Bugün ortalamanın %${Math.round(100 - (I.today.total / I.avgDay) * 100)} altında (gün bitmediyse normal).`) : null))),
    h('div', { class: 'card' }, h('b', null, 'Yapay zekâya sor'), !s.aiKey ? h('div', { class: 'hint' }, 'Soru-cevap için Ayarlar › Yapay Zeka bölümünden API anahtarınızı girin.') : null,
      h('div', { class: 'chs', style: { margin: '8px 0' } }, chips.map((c) => h('button', { class: 'ch', onclick: () => ask(c) }, c))), list,
      h('div', { class: 'tools', style: { marginTop: '8px' } }, ta, h('button', { class: 'btn primary', onclick: () => { const v = ta.value; ta.value = ''; ask(v); } }, 'Gönder'), chat.length ? h('button', { class: 'btn', onclick: () => { chat = []; go(location.hash); } }, 'Temizle') : null)));
}

export async function aiDescribe(name, cat) {
  const r = await aiAsk({ key: S().aiKey, model: S().aiModel, system: 'Kafe menüsü için tek cümlelik, iştah açıcı, abartısız Türkçe ürün açıklaması yaz. Yalnızca açıklamayı döndür, 120 karakteri geçme.', messages: [{ role: 'user', content: `${name}${cat ? ' (' + cat + ')' : ''}` }] });
  return r;
}
void tlShort; void lanStatus;

// ---------------- Club Bağlantısı (Bulut) ----------------
export function secBulut() {
  const s = S(); const c = s.cloud; const res = h('div');
  const pass = h('input', { class: 'inp', type: 'password', autocomplete: 'off', placeholder: 'Şifre (kaydedilmez)' });
  const inp = (key, ph) => h('input', { class: 'inp', value: c[key] || '', placeholder: ph || '', onchange: (e) => mutate((d) => { d.settings.cloud[key] = e.target.value.trim(); }, { silent: true }) });
  return [h('p', { class: 'lead' }, 'Hesaplar Müptela Club ile eşitlenir: kasa bilgisayarı ve telefonlar aynı açık hesapları görür, garson telefondan sipariş girer. Giriş Club personel hesabıyla yapılır (rol: müdür, kasiyer, garson).'),
    h('div', { class: 'card' }, h('b', null, 'Bağlantı bilgileri'),
      h('div', { class: 'two' }, field('Firebase Web API anahtarı', inp('apiKey', 'AIza…'), 'Firebase konsolu › Proje ayarları'), field('Proje kimliği', inp('projectId'))),
      field('Sunucu bölgesi', inp('region', 'us-central1'), 'Club fonksiyonları us-central1 bölgesinde.'),
      s.cloudSync ? h('div', null, h('div', { class: 'hint' }, cloudState.ok ? 'Bağlı ve eşitleniyor.' : (cloudState.error || 'Bağlantı bekleniyor…')),
        h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: async () => { try { const r = await syncMenu(); toast(`Menü eşitlendi: ${r.cats} kategori, ${r.items} ürün, ${r.tables} masa.`); } catch (e) { toast(e.message, 'err'); } } }, 'Menüyü ve masaları Club\'tan eşitle'),
          h('button', { class: 'btn danger', onclick: async () => { if (await confirmBox('Club bağlantısı kapatılsın mı? Hesaplar yine bu bilgisayarda kalır.', { okText: 'Kapat' })) { cloudLogout(); set('cloudSync', false, false); go(location.hash); } } }, 'Bağlantıyı kapat')))
      : h('div', null, field('Club personel e-postası', inp('email')), field('Şifre', pass),
        h('div', { class: 'tools' }, h('button', { class: 'btn primary', onclick: async () => { res.textContent = 'Bağlanılıyor…'; const r = await cloudLogin(S().cloud.email, pass.value); pass.value = ''; if (!r.ok) { res.textContent = ''; toast(r.error, 'err'); return; } set('cloudSync', true, false); toast('Bağlandı: ' + r.staff.name); go(location.hash); } }, 'Bağlan ve eşitlemeyi aç')), res)),
    h('div', { class: 'card' }, h('b', null, 'Nasıl çalışır?'), h('ul', { style: { margin: '6px 0 0', paddingLeft: '18px' } }, h('li', null, 'Menü ve masalar Club\'tan gelir (Club tek kaynak). Fiyat/ürün değişikliğini Club\'ta yaparsınız.'), h('li', null, 'Hesaplar her 3 saniyede eşitlenir. İnternet kesilirse program çalışmaya devam eder, bağlantı gelince gönderir.'), h('li', null, 'Garson ödeme alamaz, indirim yapamaz, mutfağa gitmiş ürünü silemez; bunlar kasiyer/müdür yetkisidir. Kurallar sunucuda da denetlenir.')))];
}

// Kurye bağlantıları (telefonda açılır; QR ile)
export function secKurye() {
  const cs = couriers();
  const https = lanState.running ? lanState.ips.map((ip) => `https://${ip}:${(lanState.port || 8787) + 1}/courier.html?k=`) : [];
  return [h('p', { class: 'lead' }, 'Kurye rolündeki her çalışan için bir telefon bağlantısı vardır. Kurye telefonunda açınca kendisine atanan siparişler gelir, yeni siparişte telefon ses/titreşim verir, konum paylaşabilir. Yerel ağ (Wi-Fi) gerekir; QR Menü ayarlarından "Yerel ağ sunucusunu aç" açık olmalı.'),
    !lanState.running ? h('div', { class: 'card hint' }, 'Yerel ağ sunucusu kapalı. Ayarlar › QR Menü bölümünden açın.') : null,
    h('div', { class: 'card' }, h('b', null, 'Otomatik kurye ataması'),
      row('Yeni paket siparişlerini otomatik kuryeye ata', 'Trendyol, dış ve elle girilen paket siparişlerinde kurye hazır seçili gelir; kuryenin telefonuna hemen düşer.', S().autoCourier !== false, (v) => { set('autoCourier', v, false); }),
      h('label', { class: 'field' }, h('span', null, 'Varsayılan kurye'), sel([['', cs.length === 1 ? `Otomatik (${cs[0].name})` : 'Otomatik (tek kurye varsa o)'], ...cs.map((c) => [c.id, c.name])], S().defaultCourier || '', (v) => { set('defaultCourier', v, false); }))),
    !cs.length ? h('div', { class: 'card hint' }, 'Kurye rolünde çalışan yok. Personel ekranından rol olarak "Kurye" seçerek ekleyin.') : null,
    h('div', { class: 'card' }, h('b', null, 'Konum için telefon ayarı (bir kez)'), h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Telefonlar kendi imzalı (https) sertifikayı güvenli saymadığı için konum iznini reddeder. Android Chrome\'da çözüm: adres çubuğuna chrome://flags/#unsafely-treat-insecure-origin-as-secure yazın → kutuya POS bağlantısının başını (örn. http://192.168.1.20:8787) yazın → Enabled → Relaunch. Sonra kurye sayfasını http:// adresiyle açıp "Konumumu paylaş"a basın. Sipariş sesi/titreşimi için sayfada önce "Yeni sipariş sesi" satırındaki Aç\'a dokunun ve sayfayı açık tutun. Konumun her yerden (internetten) çalışması Club bağlantısıyla yapılacak.')),
    S().cloudSync ? h('div', { class: 'card' }, h('b', null, 'Club kurye hesabı eşleştirme'), h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Her kuryeyi Club uygulamasındaki "Kurye" rollü hesabıyla eşleyin: atanan sipariş telefonuna bildirimle düşer, durum ve konum buraya gelir.'),
      h('button', { class: 'btn', onclick: async (e) => { e.target.textContent = 'Yükleniyor…'; try { await loadClubCouriers(); } catch (er) { toast('Club kuryeleri okunamadı: ' + er.message, 'err'); } mutate(() => {}); } }, 'Club kuryelerini getir'),
      ...cs.map((c) => h('label', { class: 'field' }, h('span', null, c.name), sel([['', 'Eşleşmedi (yerel telefon sayfası)'], ...clubCourierList().map((k) => [k.uid, k.name + (k.username ? ' (' + k.username + ')' : '')]), ...(c.cloudUid && !clubCourierList().some((k) => k.uid === c.cloudUid) ? [[c.cloudUid, 'Eşleşmiş hesap']] : [])], c.cloudUid || '', (v) => mutate((d) => { d.staff.find((q) => q.id === c.id).cloudUid = v; }))))) : null,
    ...cs.map((c) => { const tok = courierToken(c.id); return h('div', { class: 'card' }, h('b', null, '🛵 ' + c.name),
      ...(lanState.running ? lanState.ips.map((ip) => h('div', { class: 'hint', style: { textAlign: 'left', wordBreak: 'break-all' } }, `http://${ip}:${lanState.port || 8787}/courier.html?k=${tok}`)) : []),
      ...https.map((u) => h('div', { class: 'hint', style: { textAlign: 'left', wordBreak: 'break-all' } }, u + tok)),
      https[0] ? h('div', { html: qrSvg(https[0] + tok), style: { width: '180px', marginTop: '8px' } }) : null,
      h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Konum paylaşımı için https adresini kullanın; tarayıcı bir kez "güvenli değil" uyarısı verir, "Yine de devam et" deyin (kendi imzalı sertifika).'),
      h('button', { class: 'btn sm danger', onclick: () => { mutate((d) => { delete d.staff.find((k) => k.id === c.id).courierToken; }, { silent: true }); publishNow(); toast('Bağlantı yenilendi; eski bağlantı çalışmaz.'); } }, 'Bağlantıyı yenile')); })];
}

// ---------------- Trendyol (Uber Eats Trendyol Go – Yemek) ----------------
export function secTrendyol() {
  const box = h('div');
  const draw = (c) => {
    const f = { supplierId: c.supplierId, storeId: c.storeId, executor: c.executor, apiKey: '', apiSecret: '', env: c.env, autoAccept: c.autoAccept, prepMin: c.prepMin };
    const I = (k, ph, type = 'text') => h('input', { class: 'inp', type, value: f[k], placeholder: ph, autocomplete: 'off', oninput: (e) => { f[k] = e.target.value; } });
    const L = (t, el, hint) => h('label', { class: 'field' }, h('span', null, t), el, hint ? h('small', { class: 'hint' }, hint) : null);
    const stat = c.status && c.status.lastAt ? (c.status.ok ? '✅ Son sorgu başarılı' : '❌ ' + c.status.error) : '';
    box.replaceChildren(
      h('p', { class: 'lead' }, 'Trendyol Yemek siparişleri 15 saniyede bir çekilir, Paket Servis hesabı olarak açılır ve mutfağa gider. Anahtarlar yalnızca bu bilgisayarda şifreli saklanır; veri dosyasına ve yedeğe yazılmaz.'),
      h('div', { class: 'card' },
        h('div', { class: 'two' }, L('Satıcı ID (Cari ID)', I('supplierId', 'örn. 6688350')), L('Restoran / Şube ID (isteğe bağlı)', I('storeId', 'boşsa tüm şubeler'))),
        h('div', { class: 'two' }, L('API Key', I('apiKey', c.hasKey ? '•••••• (kayıtlı — değiştirmek için yazın)' : 'Satıcı panelinden', 'password')), L('API Secret', I('apiSecret', c.hasSecret ? '•••••• (kayıtlı — değiştirmek için yazın)' : 'Satıcı panelinden', 'password'))),
        h('div', { class: 'two' }, L('İşlemi yapan e-posta', I('executor', 'ornek@firma.com'), 'Trendyol işlem kayıtlarında görünür.'), L('Ortam', sel([['prod', 'Canlı'], ['stage', 'Test (IP yetkisi gerekir)']], f.env, (v) => { f.env = v; }))),
        h('div', { class: 'two' }, row('Siparişi otomatik kabul et', 'Kapalıysa siparişi hesap ekranından kabul edersiniz.', f.autoAccept, (v) => { f.autoAccept = v; }), L('Hazırlık süresi (dk)', I('prepMin', '20', 'number'))),
        h('div', { class: 'hint' }, stat),
        h('div', { class: 'tools' },
          h('button', { class: 'btn primary', onclick: async () => { const r = await tgoSet({ ...f, enabled: c.enabled }); await tgoBulutaYaz(f, c.enabled); toast('Kaydedildi (buluta da yedeklendi).'); draw(r); } }, 'Kaydet'),
          h('button', { class: 'btn', onclick: async () => { await tgoSet({ ...f, enabled: c.enabled }); toast('Deneniyor…'); const r = await tgoTest(); toast(r.ok ? `Bağlantı başarılı (${r.total ?? 0} paket).` : 'Bağlantı hatası: ' + r.error, r.ok ? undefined : 'err'); draw(await tgoGet()); } }, 'Bağlantıyı dene'))),
      h('div', { class: 'card' }, h('b', null, 'Deneme siparişi'), h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Trendyol\'a bağlanmadan POS tarafını dener: Paket Servis\'te hesap açılır, mutfak fişi basılır, ses çalar. Hazır/yolda/teslim/iptal adımları Trendyol\'a GİTMEZ.'), h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: async () => { const m = await import('./tgo.js'); const id = m.demoOrder(); toast('Deneme siparişi açıldı (Paket Servis).'); if (id) go('#/tables'); } }, '🧪 Deneme siparişi oluştur'))),
      h('div', { class: 'card' }, h('b', null, 'Mağaza durumu (Trendyol\'da)'), h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Kapatınca müşteriler Trendyol\'dan sipariş veremez. Kullanmak için yukarıdaki "Restoran / Şube ID" dolu olmalı; ID\'yi bilmiyorsan "Şubeleri listele"ye bas.'),
        h('div', { class: 'tools' },
          h('button', { class: 'btn primary', onclick: async () => { await tgoSet({ ...f, enabled: c.enabled }); const r = await tgoStore({ action: 'status', open: true }); toast(r.ok ? 'Mağaza AÇILDI.' : 'Açılamadı: ' + r.error, r.ok ? undefined : 'err'); } }, 'Mağazayı AÇ'),
          h('button', { class: 'btn danger', onclick: async () => { if (!(await confirmBox('Mağaza Trendyol\'da kapatılsın mı? Yeni sipariş gelmez.', { danger: true, okText: 'Kapat' }))) return; await tgoSet({ ...f, enabled: c.enabled }); const r = await tgoStore({ action: 'status', open: false }); toast(r.ok ? 'Mağaza KAPATILDI.' : 'Kapatılamadı: ' + r.error, r.ok ? undefined : 'err'); } }, 'Mağazayı KAPAT'),
          h('button', { class: 'btn', onclick: async () => { await tgoSet({ ...f, enabled: c.enabled }); const r = await tgoStore({ action: 'list' }); if (!r.ok) return toast('Liste alınamadı: ' + r.error, 'err'); const arr = Array.isArray(r.stores) ? r.stores : (r.stores && (r.stores.stores || r.stores.content || r.stores.data)) || []; await confirmBox(arr.length ? arr.map((x) => (x.id || x.storeId || '?') + ' · ' + (x.name || x.storeName || '')).join('\n') : JSON.stringify(r.stores).slice(0, 600), { okText: 'Tamam' }); } }, 'Şubeleri listele'))),
      row('Trendyol siparişlerini al', 'Açıkken yeni siparişler POS\'a otomatik düşer.', c.enabled, async (v) => { const r = await tgoSet({ ...f, enabled: v }); await tgoBulutaYaz(f, v); draw(r); }),
      h('div', { class: 'card' }, h('b', null, 'Bulutta çalıştır (kasa kapalıyken de)'),
        h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Açılınca siparişleri kasa değil bulut (sunucu) çeker: her dakika Trendyol\'u kontrol eder, siparişi otomatik kabul eder ve kasa kapalı olsa bile kasiyer, kurye vb. herkese bildirim gönderir. Kasa açılınca biriken tüm siparişleri sırayla yazıcıya basar. Önce "Bulut bağlantısını dene"ye basın; Trendyol sunucuyu reddederse (IP kısıtı) açılmaz ve kasa eskisi gibi çeker. Bilgileri girip Kaydet\'e bastıktan sonra deneyin.'),
        h('div', { class: 'tools' },
          h('button', { class: 'btn', onclick: async () => { toast('Bulut deneniyor…'); try { const r = await cloudFn('tgoBulut', { op: 'test' }); toast(r.ok ? 'Bulut Trendyol\'a bağlanabiliyor ✓' : 'Bulut bağlanamadı: ' + r.error, r.ok ? undefined : 'err'); } catch (e) { toast(e.message || 'Hata', 'err'); } } }, 'Bulut bağlantısını dene'),
          h('button', { class: 'btn primary', onclick: async () => { try { const r = await cloudFn('tgoBulut', { op: 'ac' }); toast(r.ok ? 'Bulut çekme AÇILDI. Kasa kapalıyken de siparişler alınır.' : 'Açılamadı: ' + r.error, r.ok ? undefined : 'err'); } catch (e) { toast(e.message || 'Hata', 'err'); } } }, 'Bulutta çalıştır'),
          h('button', { class: 'btn danger', onclick: async () => { try { await cloudFn('tgoBulut', { op: 'kapat' }); toast('Bulut çekme kapatıldı; kasa çekecek.'); } catch (e) { toast(e.message || 'Hata', 'err'); } } }, 'Buluttan vazgeç'),
          h('button', { class: 'btn', onclick: async () => { try { const r = await cloudFn('tgoBulut', { op: 'durum' }); toast(`Bulut: ${r.aktif ? 'AÇIK' : 'kapalı'}${r.son ? (r.son.ok ? ' · son tur başarılı' : ' · son hata: ' + r.son.error) + ' · ' + new Date(r.son.at).toLocaleTimeString('tr-TR') : ''}`); } catch (e) { toast(e.message || 'Hata', 'err'); } } }, 'Durum'))),
      h('div', { class: 'card' }, h('b', null, 'Nasıl çalışır?'), h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Yeni sipariş → Paket Servis\'te "Trendyol #kod" hesabı açılır, mutfağa gider. Hesaptaki Teslimat/Kurye penceresinden "Hazırlandı", kurye "Yola çıktım / Teslim ettim" ve "İptal et" Trendyol\'a bildirilir. Online ödenen siparişler "Trendyol Online" olarak raporlanır; kapıda ödemeyi kurye tahsil eder. Trendyol kendi kuryesiyle taşıyorsa (Model 2) yola çıktı/teslim bildirilmez.')));
  };
  if (!isNative) return [h('p', { class: 'lead' }, 'Trendyol entegrasyonu yalnızca Windows uygulamasında çalışır.')];
  tgoGet().then((c) => c && draw(c));
  return [box];
}
