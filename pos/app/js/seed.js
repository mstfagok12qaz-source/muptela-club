// İlk açılışta gelen örnek (deneme) veri. Ayarlardan silinip kendi menünüzle değiştirilebilir.
import { uid, codeOf } from './util.js';

export const GRADIENTS = [
  ['#43e97b', '#38f9d7'], ['#fa709a', '#fee140'], ['#f6d365', '#fda085'], ['#a18cd1', '#fbc2eb'],
  ['#4facfe', '#00f2fe'], ['#ff9a9e', '#fecfef'], ['#667eea', '#764ba2'], ['#2af598', '#009efd'],
  ['#c3cfe2', '#f5f7fa'], ['#0ba360', '#3cba92'], ['#f093fb', '#f5576c'], ['#30cfd0', '#330867'],
];

export const PAY_KINDS = [
  { id: 'nakit', label: 'Nakit' }, { id: 'kart', label: 'Kredi / Banka Kartı' }, { id: 'yemek', label: 'Yemek Kartı' },
  { id: 'havale', label: 'Havale / EFT' }, { id: 'cari', label: 'Cari (veresiye)' }, { id: 'ikram', label: 'İkram (ücretsiz)' }, { id: 'diger', label: 'Diğer' },
];

export const DEFAULT_RECEIPT = `<div class="c b big">{{business}}</div>
{{#if header}}<div class="c small">{{header}}</div>{{/if}}
{{#if address}}<div class="c small">{{address}}</div>{{/if}}
{{#if phone}}<div class="c small">Tel: {{phone}}</div>{{/if}}
{{#if taxNo}}<div class="c small">Vergi No: {{taxNo}}</div>{{/if}}
<hr>
<div class="row"><span>Tarih</span><span>{{date}} {{time}}</span></div>
<div class="row"><span>Hesap</span><span>#{{ticketNo}} · {{tableName}}</span></div>
{{#if staff}}<div class="row"><span>Garson</span><span>{{staff}}</span></div>{{/if}}
<hr>
{{#each lines}}
<div class="row"><span>{{qty}} x {{name}}</span><span>{{total}}</span></div>
{{#if options}}<div class="small ind">{{options}}</div>{{/if}}
{{#if note}}<div class="small ind">Not: {{note}}</div>{{/if}}
{{/each}}
<hr>
{{#if discount}}<div class="row"><span>İndirim</span><span>-{{discount}}</span></div>{{/if}}
<div class="row b big"><span>TOPLAM</span><span>{{total}}</span></div>
{{#if totalUsd}}<div class="row small"><span>Dolar karşılığı</span><span>{{totalUsd}}</span></div>{{/if}}
{{#if totalEur}}<div class="row small"><span>Euro karşılığı</span><span>{{totalEur}}</span></div>{{/if}}
{{#each payments}}<div class="row small"><span>{{name}}</span><span>{{amount}}</span></div>{{/each}}
{{#if change}}<div class="row small"><span>Para üstü</span><span>{{change}}</span></div>{{/if}}
{{#if remaining}}<div class="row b"><span>KALAN</span><span>{{remaining}}</span></div>{{/if}}
<hr>
<div class="c small">{{footer}}</div>`;

export const DEFAULT_KITCHEN = `<div class="c b big">{{station}}</div>
<hr>
<div class="row b"><span>{{tableName}}</span><span>#{{ticketNo}}</span></div>
<div class="row small"><span>{{date}} {{time}}</span><span>{{staff}}</span></div>
<hr>
{{#each lines}}
<div class="b big">{{qty}} x {{name}}</div>
{{#if options}}<div class="ind">{{options}}</div>{{/if}}
{{#if note}}<div class="ind">NOT: {{note}}</div>{{/if}}
{{/each}}
{{#if note}}<hr><div class="b">SİPARİŞ NOTU: {{note}}</div>{{/if}}`;

export function seedData() {
  const now = Date.now();
  const cat = (name, g, order, printer) => ({ id: uid(), name, code: codeOf(name), c1: GRADIENTS[g][0], c2: GRADIENTS[g][1], image: '', order, active: true, printerId: printer || '' });
  const cats = [
    cat('Sıcak İçecekler', 0, 1), cat('Soğuk İçecekler', 1, 2), cat('Tatlılar', 2, 3), cat('Meşrubatlar', 3, 4),
    cat('Kuru Pastalar', 4, 5), cat('Yemek', 5, 6),
  ];
  const C = Object.fromEntries(cats.map((c) => [c.name, c.id]));
  const dolu = [{ name: 'Şeker', required: false, multiple: false, choices: [{ name: 'Sade', extraKurus: 0 }, { name: 'Az şekerli', extraKurus: 0 }, { name: 'Orta', extraKurus: 0 }, { name: 'Şekerli', extraKurus: 0 }] }];
  const mk = (cn, name, tlv, extra = {}) => ({ id: uid(), name, categoryId: C[cn], priceKurus: Math.round(tlv * 100), image: '', vat: 10, costKurus: 0, active: true, available: true, options: [], order: 0, ...extra });
  const items = [
    mk('Sıcak İçecekler', 'Çay', 40), mk('Sıcak İçecekler', 'Türk Kahvesi Fincan', 100, { options: dolu }), mk('Sıcak İçecekler', 'Türk Kahvesi Süvari', 120, { options: dolu }),
    mk('Sıcak İçecekler', 'Double Türk Kahvesi', 140, { options: dolu }), mk('Sıcak İçecekler', 'Dibek Kahvesi', 120), mk('Sıcak İçecekler', 'Menengiç Kahvesi', 120),
    mk('Sıcak İçecekler', 'Sıcak Çikolata', 160), mk('Sıcak İçecekler', 'Salep', 150), mk('Sıcak İçecekler', 'Nescafe', 120), mk('Sıcak İçecekler', 'Filtre Kahve', 130),
    mk('Sıcak İçecekler', 'Ada Çayı', 160), mk('Sıcak İçecekler', 'Kış Çayı', 160),
    mk('Soğuk İçecekler', 'Limonata', 140), mk('Soğuk İçecekler', 'Buzlu Kahve', 170), mk('Soğuk İçecekler', 'Ice Latte', 180), mk('Soğuk İçecekler', 'Çilekli Milkshake', 190),
    mk('Tatlılar', 'San Sebastian Cheesecake', 290), mk('Tatlılar', 'Kova Waffle', 270), mk('Tatlılar', 'Big Cup Waffle', 300), mk('Tatlılar', 'Tiramisu', 240), mk('Tatlılar', 'Profiterol', 230),
    mk('Meşrubatlar', 'Su', 30), mk('Meşrubatlar', 'Soda', 50), mk('Meşrubatlar', 'Kola', 80), mk('Meşrubatlar', 'Ayran', 60),
    mk('Kuru Pastalar', 'Kuru Pasta Porsiyon', 120), mk('Kuru Pastalar', 'Cookie', 90),
    mk('Yemek', 'Mushroom Et Burger Menü', 400), mk('Yemek', 'Tavuk Wrap', 260), mk('Yemek', 'Karışık Tost', 180),
  ];
  items.forEach((it, i) => { it.order = i + 1; });
  const tables = [];
  let n = 0;
  const addT = (area, name) => tables.push({ id: uid(), name, area, order: ++n, active: true });
  for (let i = 1; i <= 6; i++) addT('Salon', `Salon ${i}`);
  for (let i = 1; i <= 12; i++) addT('Çim Bahçe', `Çim Bahçe ${i}`);
  for (let i = 1; i <= 8; i++) addT('Ahşap Bahçe', `Ahşap Bahçe ${i}`);
  const T = (name) => tables.find((t) => t.name === name);
  const I = (name) => items.find((i) => i.name === name);
  const ln = (name, qty) => { const it = I(name); return { lid: uid(), itemId: it.id, name: it.name, qty, priceKurus: it.priceKurus, extraKurus: 0, note: '', options: [], sentQty: qty }; };
  let no = 0;
  const tk = (tbl, minAgo, lines, staff, paket) => ({ demo: true, id: uid(), no: ++no, tableId: tbl ? T(tbl).id : null, name: tbl || paket, kind: tbl ? 'masa' : 'paket', staff, openedAt: now - minAgo * 60000, lines, payments: [], discountKurus: 0, note: '', status: 'open' });
  const tickets = [
    tk('Çim Bahçe 1', 62, [ln('Türk Kahvesi Fincan', 1), ln('Çay', 2), ln('Su', 1)], 'Zeynep'),
    tk('Çim Bahçe 6', 41, [ln('Big Cup Waffle', 2), ln('Çay', 1)], 'Zeynep'),
    tk('Çim Bahçe 8', 3, [ln('Mushroom Et Burger Menü', 2), ln('Limonata', 2), ln('Su', 1)], 'Zeynep'),
    tk('Salon 2', 19, [ln('San Sebastian Cheesecake', 2), ln('Filtre Kahve', 2)], 'Mehmet'),
    tk(null, 32, [ln('Karışık Tost', 2), ln('Kola', 2)], 'Kasa', 'PAKET'),
  ];
  tickets.forEach((t) => { t.lines.forEach((l) => { l.sentQty = l.qty; }); });
  const pm = (name, kind, order) => ({ id: uid(), name, kind, active: true, order });
  return {
    version: 1,
    settings: {
      business: 'Müptela Consept Cafe', areas: ['Salon', 'Çim Bahçe', 'Ahşap Bahçe'], warnMin: 30, alertMin: 60, staffName: 'Kasa',
      autoKitchen: true, autoReceipt: true, askBeforePrint: false, kitchenShowPrice: false,
      receiptHeader: 'Reyhanlı / Hatay', receiptFooter: 'Afiyet olsun, yine bekleriz.', receiptWidthMm: 80,
      receiptTemplate: DEFAULT_RECEIPT, kitchenTemplate: DEFAULT_KITCHEN, receiptPrinterId: '', defaultKitchenPrinterId: '',
      requireLogin: false, recoveryCode: '',
      address: '', phone: '', taxNo: '', fx: { usd: 0, eur: 0 },
      sound: 'bip', darkMode: false, coloredTiles: true, animations: true, fontPct: 100, listView: false,
      confirmPopup: true, lineNoteMode: 'istege', cancelReasonMode: 'kapali', backAfterSend: false, askGuests: false, autoClose: true,
      lanEnabled: false, lanPort: 8787, menuShowPrices: true, menuShowUnavail: true, menuIntro: 'Hoş geldiniz! Siparişinizi garsonumuza iletebilirsiniz.', menuBaseUrl: '',
      displayEnabled: false, displayMonitor: 1, displayMsg: 'Hoş geldiniz', displayIdleSec: 6, displayFooter: 'Afiyet olsun',
      webhookUrl: '', webhookSecret: '', webhookOnClose: true, webhookOnSend: false, apiOrderEnabled: false, apiToken: '',
      aiEnabled: false, aiKey: '', aiModel: 'claude-sonnet-5-5',
      cloudSync: false,
      cloud: { apiKey: '', projectId: 'muptela-clup', email: '', region: 'us-central1', refreshToken: '', testBase: '' },
    },
    categories: cats, items, tables, tickets,
    payMethods: [pm('Nakit', 'nakit', 1), pm('Kredi Kartı', 'kart', 2), pm('Yemek Kartı', 'yemek', 3), pm('Havale', 'havale', 4), { ...pm('İkram', 'ikram', 5), reasonMode: 'istege' }, pm('Cari', 'cari', 6)],
    printers: [], cari: [], counters: { ticket: no }, history: [],
    cash: [], finance: [], logs: [], tasks: [], campaigns: [{ id: uid(), name: 'Yüzde 10 indirim', type: 'yuzde', value: 10, minKurus: 0, active: true }],
    optionTemplates: [{ id: uid(), name: 'Şeker', required: false, multiple: false, choices: [{ name: 'Sade', extraKurus: 0 }, { name: 'Az şekerli', extraKurus: 0 }, { name: 'Orta', extraKurus: 0 }, { name: 'Şekerli', extraKurus: 0 }] }, { id: uid(), name: 'Boy', required: true, multiple: false, choices: [{ name: 'Küçük', extraKurus: 0 }, { name: 'Orta', extraKurus: 1000 }, { name: 'Büyük', extraKurus: 2000 }] }],
  };
}
