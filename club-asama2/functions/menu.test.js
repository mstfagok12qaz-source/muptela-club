const assert = require('assert'); const { cleanCat, cleanItem } = require('./menu'); let n = 0; const ok = (m, f) => { f(); n++; console.log('✓', m); };
ok('kategori resmi data:image kabul, başka şema reddedilir', () => { assert.ok(cleanCat({ name: 'A', imageUrl: 'data:image/jpeg;base64,AAAA' }).imageUrl); assert.equal(cleanCat({ name: 'A', imageUrl: 'javascript:alert(1)' }).imageUrl, ''); assert.equal(cleanCat({ name: 'A', imageUrl: 'data:text/html;base64,AAAA' }).imageUrl, ''); });
ok('ad zorunlu', () => assert.throws(() => cleanCat({ name: ' ' })));
ok('ürün temizlenir', () => { const i = cleanItem({ name: 'Çay', categoryId: 'c/1', priceKurus: '4000', options: [{ name: 'Şeker' }] }); assert.equal(i.categoryId, 'c1'); assert.equal(i.priceKurus, 4000); assert.equal(i.options.length, 1); });
ok('çok büyük resim reddedilir', () => assert.equal(cleanItem({ name: 'x', categoryId: 'c', imageUrl: 'data:image/png;base64,' + 'A'.repeat(210000) }).imageUrl, ''));
console.log(n + ' test geçti');
