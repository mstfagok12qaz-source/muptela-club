// Müptela Club - yerel ağdaki termal yazıcıları bulur (port 9100).
// Kullanım: kasa bilgisayarında bu dosyanın olduğu klasörde terminal açın ve:  node yazici-bul.js
const net = require('net');
const os = require('os');

function bulAgler() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const i of list || []) {
      if (i.family === 'IPv4' && !i.internal) out.push(i.address.split('.').slice(0, 3).join('.'));
    }
  }
  return [...new Set(out)];
}

function dene(ip, port = 9100, ms = 600) {
  return new Promise((res) => {
    const s = new net.Socket();
    let bitti = false;
    const son = (v) => { if (!bitti) { bitti = true; s.destroy(); res(v); } };
    s.setTimeout(ms);
    s.once('connect', () => son(true));
    s.once('timeout', () => son(false));
    s.once('error', () => son(false));
    s.connect(port, ip);
  });
}

(async () => {
  const aglar = bulAgler();
  if (!aglar.length) { console.log('Ağ bağlantısı bulunamadı.'); return; }
  console.log('Taranan ağlar: ' + aglar.map((a) => a + '.1-254').join(', '));
  const bulunan = [];
  for (const ag of aglar) {
    const ipler = Array.from({ length: 254 }, (_, i) => `${ag}.${i + 1}`);
    for (let i = 0; i < ipler.length; i += 40) {
      const grup = ipler.slice(i, i + 40);
      const sonuc = await Promise.all(grup.map((ip) => dene(ip)));
      sonuc.forEach((ok, k) => { if (ok) bulunan.push(grup[k]); });
    }
  }
  console.log('\n9100 portu açık cihazlar (yazıcı adayları):');
  if (!bulunan.length) console.log('  Bulunamadı. Yazıcılar açık ve aynı ağda mı? Güvenlik duvarı taramayı engelliyor olabilir.');
  bulunan.forEach((ip) => console.log('  ' + ip));
  console.log('\nBu IP adreslerini bana yazın (hangisi kasa, hangisi mutfak). Yazıcı menüsünden self-test çıktısı alırsanız IP orada da yazar.');
})();
