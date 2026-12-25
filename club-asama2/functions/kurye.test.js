// Çalıştır: node kurye.test.js
const assert = require('assert');
const { cleanAssign, nextStatus, cleanPos } = require('../../functions/kurye');
let n = 0; const ok = (m, f) => { f(); n++; console.log('✓', m); };
const th = (f, re) => { try { f(); } catch (e) { assert.match(e.message, re); return; } assert.fail('hata bekleniyordu'); };
ok('atama temizlenir', () => { const c = cleanAssign({ ticketId: 't/1', courierUid: 'u1', name: 'Ali', lines: ['2x Çay'], totalKurus: '5000', dueKurus: 5000 }); assert.equal(c.ticketId, 't1'); assert.equal(c.dueKurus, 5000); assert.equal(c.lat, null); });
ok('kurye yoksa hata', () => th(() => cleanAssign({ ticketId: 'a' }), /Kurye/));
ok('akış atandi→yolda→teslim', () => { assert.equal(nextStatus('atandi', 'yolda', 0, '').status, 'yolda'); assert.equal(nextStatus('yolda', 'teslim', 0, '').pay, ''); });
ok('atlama ve geri dönüş yasak', () => { th(() => nextStatus('atandi', 'teslim', 0, ''), /geçersiz/); th(() => nextStatus('teslim', 'yolda', 0, ''), /geçersiz/); });
ok('tahsilat varsa ödeme türü şart', () => { th(() => nextStatus('yolda', 'teslim', 5000, ''), /Ödeme/); assert.equal(nextStatus('yolda', 'teslim', 5000, 'pos').pay, 'pos'); th(() => nextStatus('yolda', 'teslim', 5000, 'kart'), /Ödeme/); });
ok('konum doğrulama', () => { assert.equal(cleanPos({ lat: 36.27, lng: 36.57 }).lat, 36.27); th(() => cleanPos({ lat: 99, lng: 1 }), /geçersiz/); th(() => cleanPos({ lat: 0, lng: 0 }), /geçersiz/); });
console.log(n + ' test geçti');
