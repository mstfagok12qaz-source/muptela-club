const assert = require('assert'); const { cleanCat, cleanItem } = require('../../functions/menu'); let n = 0; const ok = (m, f) => { f(); n++; console.log('✓', m); };
ok('kategori resmi data:image kabul, başka şema reddedilir', () => { assert.ok(cleanCat({ name: 'A', imageUrl: 'data:image/jpeg;base64,AAAA' }).imageUrl); assert.equal(cleanCat({ name: 'A', imageUrl: 'javascript:alert(1)' }).imageUrl, ''); assert.equal(cleanCat({ name: 'A', imageUrl: 'data:text/html;base64,AAAA' }).imageUrl, ''); });
ok('ad zorunlu', () => assert.throws(() => cleanCat({ name: ' ' })));
ok('ürün temizlenir', () => { const i = cleanItem({ name: 'Çay', categoryId: 'c/1', priceKurus: '4000', options: [{ name: 'Şeker' }] }); assert.equal(i.categoryId, 'c1'); assert.equal(i.priceKurus, 4000); assert.equal(i.options.length, 1); });
ok('çok büyük resim reddedilir', () => assert.equal(cleanItem({ name: 'x', categoryId: 'c', imageUrl: 'data:image/png;base64,' + 'A'.repeat(210000) }).imageUrl, ''));
(async () => {
  const store = { 'menuItems/a': { name: 'Çay' } }; const logs = [];
  const db = { doc: (p) => ({ get: async () => ({ exists: p in store, data: () => store[p] }), delete: async () => { delete store[p]; }, set: async () => {} }), collection: () => ({ add: async (x) => logs.push(x) }) };
  const m = require('../../functions/menu')({ db, onCall: (f) => f, HttpsError: Error, FieldValue: { serverTimestamp: () => 0 }, staffOf: async (u) => ({ role: u === 'm' ? 'manager' : 'cashier', name: 'x' }), bad: (e) => new Error(e) });
  const r = await m.menuYaz({ auth: { uid: 'm' }, data: { kind: 'item', id: 'a', remove: true } });
  assert.ok(r.removed && !('menuItems/a' in store) && logs[0].action === 'menu_sil'); n++; console.log('✓ POS silmesi Club ürününü siler');
  await assert.rejects(() => m.menuYaz({ auth: { uid: 'k' }, data: { kind: 'item', id: 'a', remove: true } })); n++; console.log('✓ kasiyer silemez');
  console.log(n + ' test geçti');
})();
