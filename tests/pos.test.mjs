// npm test · Her senaryoda yeni kasa, bellekteki veriler ve sanal yazıcılar kullanılır.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import pos from '../functions/pos.js';
import { randomUUID } from 'node:crypto';

const noop = () => {};
async function setup() {
  const prints = [], requests = [];
  const context = vm.createContext({
    console, setTimeout, clearTimeout, window: { addEventListener: noop },
    crypto: { randomUUID },
    localStorage: { getItem: () => null }, sessionStorage: { getItem: () => null },
    fetch: async (url, { body }) => {
      if (url.startsWith('https://example.invalid/secure?')) return { ok: true, json: async () => ({ id_token: 'test' }) };
      assert.equal(url, 'https://example.invalid/fn/posKaydet');
      const { data } = JSON.parse(body);
      requests.push(data);
      return { ok: true, json: async () => ({ result: { ticket: { ...data.ticket, rev: requests.length } } }) };
    },
  });
  const mocks = {
    native: {
      loadData: async () => null, saveData: async () => ({ ok: true }), isNative: true, printRaw: noop,
      printHtml: async ({ deviceName, html }) => {
        prints.push({ deviceName, text: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') });
        return { ok: true };
      },
    },
    ui: { toast: noop, openModal: noop, promptBox: noop, icon: noop, confirmBox: noop },
    auth: { currentStaff: () => null, can: () => true, can2: () => true, staffName: () => 'Test', setCloudStaff: noop },
    main: { go: noop }, sound: { playSound: noop }, notif: { notify: noop }, lan: { emit: noop, ticketPayload: noop },
    reasons: { askReason: noop, recordCancel: noop, cancelReason: noop }, bildirim: { emit: noop },
    tgo: { isTgo: () => false, tgoNotifyStatus: noop, tgoCancel: noop, TGO_REASONS: [] },
  };
  const modules = new Map();
  function link(spec) {
    const name = spec.replace(/^\.\//, '').replace(/\.js$/, '');
    if (modules.has(name)) return modules.get(name);
    const mock = mocks[name];
    let mod;
    if (mock) {
      mod = new vm.SyntheticModule(Object.keys(mock), function () {
        for (const [key, value] of Object.entries(mock)) this.setExport(key, value);
      }, { context, identifier: name });
    } else {
      let code = readFileSync(new URL('../pos/app/js/' + name + '.js', import.meta.url), 'utf8');
      // Sadece test kopyasında, periyodik senkronizasyonu başlatmadan tek gönderim yap.
      if (name === 'cloud') code += '\nexport { pushDirty };';
      if (name === 'ticket') code += '\nexport { addLine };';
      mod = new vm.SourceTextModule(code, { context, identifier: name, importModuleDynamically: load });
    }
    modules.set(name, mod);
    return mod;
  }
  async function load(spec) {
    const mod = link(spec);
    if (mod.status === 'unlinked') await mod.link(link);
    if (mod.status === 'linked') await mod.evaluate();
    return mod;
  }
  const lib = async (name) => (await load(name)).namespace;
  const db = await lib('store');
  const d = await db.initStore();
  d.tickets = []; d.cari = [];
  Object.assign(d.settings, { autoKitchen: false, autoReceipt: false, cloudSync: false, dayHist: [] });
  d.settings.cloud = { projectId: 'test', testBase: 'https://example.invalid', refreshToken: 'test' };
  const newTicket = () => {
    const t = db.ticketById(db.newTicket({ kind: 'hizli', name: 'Test' }));
    t.lines = [10000, 20000].map((priceKurus, i) => ({ lid: t.id + '-' + i, name: 'Ürün ' + i, qty: 1, priceKurus, sentQty: 0 }));
    return t;
  };
  return { db, d, lib, newTicket, prints, requests, ...await lib('ledger') };
}

const cari = { kind: 'cari', methodId: 'c', methodName: 'Cari', amountKurus: 10000 };
test('Aynı tutarlı iki borçtan yalnız seçilen geri alınır. Tekrar geri alma bakiyeyi değiştirmez.', async () => {
  const { db, d, newTicket, postPayment, reversePayment, isCollection } = await setup();
  const t = newTicket();
  assert.equal(postPayment(t.id, cari, 'İpek'), null);
  assert.equal(db.ticketRemaining(t), 20000);
  const first = t.payments[0].id;
  assert.equal(postPayment(t.id, cari, 'ipek'), null);
  assert.equal(d.cari.length, 1);
  const entries = d.cari[0].entries;
  assert.equal(reversePayment(t.id, first), null);
  assert.equal(entries[2].reversalOf, entries[0].id);
  assert.ok(reversePayment(t.id, first));
  assert.equal(entries.length, 3);
  assert.equal(entries.reduce((a, e) => a + e.amountKurus, 0), 10000);
  assert.equal(entries.some(isCollection), false);
  assert.equal(reversePayment(t.id, t.payments[0].id), null);
  assert.equal(db.ticketRemaining(t), 30000);
  assert.equal(entries.reduce((a, e) => a + e.amountKurus, 0), 0);
});

test('Eşleşmeyen eski borca dokunulmaz. Nakit geri alındığında cari hareket oluşmaz.', async () => {
  const { d, newTicket, postPayment, reversePayment } = await setup();
  const t = newTicket();
  t.payments.push({ ...cari, id: 'eski' });
  d.cari.push({ name: 'Eski', entries: [{ ticketNo: t.no, amountKurus: 10000 }] });
  assert.ok(reversePayment(t.id, 'eski'));
  assert.equal(postPayment(t.id, { kind: 'nakit', amountKurus: 5000 }), null);
  assert.equal(reversePayment(t.id, t.payments[1].id), null);
  assert.equal(t.payments.length, 1);
  assert.equal(t.payments[0].id, 'eski');
  assert.equal(d.cari[0].entries.length, 1);
});

test('Seçili satırın borcu iki kez yazılmaz. Geçersiz ödeme yeni cari hesap açmaz.', async () => {
  const { d, newTicket, postPayment, reversePayment } = await setup();
  const t = newTicket(), selected = { ...cari, lids: [t.lines[0].lid] };
  assert.equal(postPayment(t.id, selected, 'Test'), null);
  assert.equal(d.cari[0].entries[0].lines.length, 1);
  assert.ok(postPayment(t.id, selected, 'Test'));
  assert.ok(postPayment(t.id, { ...cari, amountKurus: 21000 }, 'Fazla'));
  assert.equal(reversePayment(t.id, t.payments[0].id), null);
  t.lines[0].qty++;
  assert.ok(postPayment(t.id, selected, 'Eski tutar'));
  t.status = 'closed';
  assert.ok(postPayment(t.id, cari, 'Kapalı'));
  assert.equal(d.cari.length, 1);
  assert.equal(t.lines.length, 2);
});

test('Gün sonunda cari satış havaleye eklenmez. Yalnız gerçek tahsilat hesaba girer.', async () => {
  const { d, newTicket, lib, postPayment } = await setup();
  const { systemOf } = await lib('gunsonu');
  const t = newTicket();
  const now = new Date(2026, 11, 1, 12).getTime();
  assert.equal(postPayment(t.id, { ...cari, amountKurus: 30000 }, 'Test'), null);
  t.status = 'closed'; t.closedAt = now;
  assert.equal(systemOf(now).havale, 0);
  d.cari[0].entries.push({ amountKurus: -5000, kind: 'havale', at: now }, { amountKurus: -10000, kind: 'nakit', at: now, reversalOf: 'a' });
  assert.equal(systemOf(now).havale, 5000);
  assert.equal(systemOf(now).sistemNakit, 0);
});

test('Buluta gönderim sırasında geri alınan ödeme geç gelen yanıtla tekrar görünmez.', async () => {
  const { newTicket, lib, postPayment, reversePayment, requests } = await setup();
  const { pushDirty } = await lib('cloud');
  const t = newTicket();
  assert.equal(postPayment(t.id, cari, 'Test'), null);
  const id = t.payments[0].id;
  const sending = pushDirty();
  assert.equal(reversePayment(t.id, id), null);
  await sending;
  assert.equal(requests[0].ticket.payments[0].id, id);
  assert.equal(t.payments.length, 0);
  await pushDirty();
  assert.deepEqual(requests[1].removedPayments, [id]);
  assert.equal(requests[1].ticket.payments.length, 0);
  await pushDirty();
  assert.equal(requests.length, 2);
});

async function order(channel = 'paket') {
  const app = await setup();
  const { db, d, lib } = app;
  d.settings.defaultKitchenPrinterId = 'mutfak';
  d.printers = ['kasa', 'mutfak'].map((id) => ({ id, deviceName: id, active: true }));
  d.categories = [{ id: 'icecek', printerId: 'kasa' }, { id: 'yemek', printerId: 'mutfak' }];
  d.items = [{ id: 'cay', categoryId: 'icecek', stock: 10 }, { id: 'tavuk', categoryId: 'yemek', stock: 8 }];
  const club = await lib('clubsip');
  const fee = channel === 'paket' ? 5000 : 0;
  const demo = {
    id: 'demo', channel, status: 'yeni', noText: 'A1', open: true,
    items: [{ id: 'cay', name: 'Çay', qty: 1, priceKurus: 4000 }, { id: 'tavuk', name: 'Tavuk', qty: 1, priceKurus: 20000 }],
    totalKurus: 24000 + fee, deliveryFeeKurus: fee,
  };
  const run = () => club.clubOrdersRound({ query: async () => [demo], call: async () => {} });
  await run();
  demo.status = 'onaylandi';
  await run();
  return { ...app, t: db.ticketById(club.ticketIdOf(demo.id)), print: await lib('print') };
}

test('Paket satırları iki kasada aynı kimliği alır. Tekrarlı onay ve kapatma satışı ve stoku çoğaltmaz.', async () => {
  const { db, d, t, lib, postPayment } = await order();
  const other = await order();
  assert.equal(d.tickets.length, 1);
  assert.deepEqual(Array.from(t.lines, (l) => l.lid), Array.from(other.t.lines, (l) => l.lid));
  assert.equal(new Set(t.lines.map((l) => l.lid)).size, 3);
  const first = pos.mergeTicket(null, pos.cleanTicket(t), { role: 'cashier' });
  const merged = pos.mergeTicket(first, pos.cleanTicket(other.t), { role: 'cashier' });
  assert.equal(merged.lines.length, 3);
  assert.equal(db.ticketTotal(merged), 29000);
  assert.equal(db.ticketTotal(t), 29000);
  assert.equal(postPayment(t.id, { kind: 'nakit', amountKurus: 29000 }), null);
  const { closeTicket } = await lib('payment');
  closeTicket(t.id);
  closeTicket(t.id);
  assert.deepEqual(d.items.map((it) => it.stock), [9, 7]);
});

test('Ücret müşteri fişinde kalır. Çay kasaya, yemek mutfağa gider. Yeniden basımda da ücret hazırlığa girmez.', async () => {
  const { print, prints, t, lib } = await order();
  const kitchen = await lib('kitchen');
  assert.equal(kitchen.pendingCount(), 2);
  assert.equal(print.receiptVars(t).lines[2].name, 'Paket servis ücreti');
  assert.equal((await print.sendKitchen(t.id)).ok, true);
  await print.sendKitchen(t.id);
  assert.equal(prints.length, 2);
  await print.printKitchenNew(t, { all: true });
  assert.equal(prints.length, 4);
  for (const p of prints) {
    assert.doesNotMatch(p.text, /Paket servis ücreti/);
    assert.match(p.text, p.deviceName === 'kasa' ? /Çay/ : /Tavuk/);
    assert.doesNotMatch(p.text, p.deviceName === 'kasa' ? /Tavuk/ : /Çay/);
  }
});

test('Eski Club paket ücreti uzaktan yazdırılmaz ve teslimatı bekletmez.', async () => {
  const { d, print, prints, t, lib } = await order();
  const fee = t.lines[2];
  fee.itemId = ''; fee.doneQty = fee.deliveredQty = 0;
  t.lines[0].doneQty = t.lines[1].doneQty = 1;
  t.lines[0].sentQty = t.lines[1].sentQty = 1;
  d.prnInit = 1; d.prn = {}; d.settings.printRemote = true;
  assert.equal((await lib('kitchen')).pendingCount(), 0);
  assert.equal((await lib('delivery')).pkStatus(t), 'yola');
  await print.printRemote();
  await print.printRemote();
  assert.equal(prints.length, 2);
  for (const p of prints) assert.doesNotMatch(p.text, /Paket servis ücreti/);
});

test('Gel-al siparişinde servis ücreti yoktur. Yazdırma sürerken eklenen adet bir sonraki fişe kalır.', async () => {
  const { db, print, prints, t } = await order('gelal');
  assert.equal(db.ticketTotal(t), 24000);
  assert.equal(t.lines.length, 2);
  const first = print.sendKitchen(t.id);
  t.lines[0].qty++;
  assert.ok((await print.sendKitchen(t.id)).busy);
  await first;
  assert.equal(t.lines[0].sentQty, 1);
  await print.sendKitchen(t.id);
  assert.equal(prints.length, 3);
  assert.equal(prints[2].deviceName, 'kasa');
  assert.match(prints[2].text, /1 x Çay/);
  assert.equal(t.lines[0].sentQty, 2);
});

test('Adisyonlar birleşirken indirim ve ödeme korunur. Cari geri alma yeni adisyondan yapılabilir.', async () => {
  const { db, d, lib, newTicket, postPayment, reversePayment } = await setup();
  const { mergeTickets } = await lib('ledger');
  const a = newTicket(), b = newTicket();
  a.discountKurus = 1000;
  assert.equal(postPayment(a.id, cari, 'Test'), null);
  assert.equal(mergeTickets(a.id, b.id, 'Test'), null);
  assert.equal(db.ticketRemaining(b), 49000);
  assert.equal(d.tickets.length, 1);
  assert.equal(reversePayment(b.id, b.payments[0].id), null);
  assert.equal(db.ticketRemaining(b), 59000);
  assert.equal(d.cari[0].entries.reduce((v, e) => v + e.amountKurus, 0), 0);
  assert.equal(d.cari[0].entries[0].ticketId, a.id);
  assert.ok(mergeTickets(a.id, b.id, 'Test'));
});

test('Ödenen üründen tekrar istendiğinde yeni ürün açık satırda kalır. Farklı porsiyonlar birleşmez.', async () => {
  const { db, newTicket, lib, postPayment } = await setup();
  const { addLine } = await lib('ticket');
  const t = newTicket();
  const item = { id: 'urun', name: t.lines[0].name, priceKurus: 10000 };
  t.lines[0].itemId = item.id;
  assert.equal(postPayment(t.id, { ...cari, lids: [t.lines[0].lid] }, 'Test'), null);
  addLine(t.id, item, {});
  assert.equal(t.lines[0].qty, 1);
  assert.equal(t.lines.length, 3);
  assert.equal(db.ticketRemaining(t), 30000);
  addLine(t.id, item, {});
  assert.equal(t.lines[2].qty, 2);
  addLine(t.id, { ...item, name: item.name + ' (Yarım)', priceKurus: 5000 }, {});
  assert.equal(t.lines.length, 4);
  assert.equal(db.ticketRemaining(t), 45000);
});
