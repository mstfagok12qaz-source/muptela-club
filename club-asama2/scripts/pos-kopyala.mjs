// POS'u Club'ın içine koyar: pos/app  ->  public/pos  (Club yayınlanınca https://<proje>.web.app/pos/ açılır)
// Çalıştır (Club klasöründe):  node club-asama2/scripts/pos-kopyala.mjs      sonra:  npm run test-yayinla
import fs from 'node:fs'; import path from 'node:path';
const env = Object.fromEntries((fs.existsSync('.env') ? fs.readFileSync('.env', 'utf8') : '').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; }));
if (!env.VITE_FIREBASE_API_KEY || !env.VITE_FIREBASE_PROJECT_ID) { console.error('.env içinde VITE_FIREBASE_API_KEY ve VITE_FIREBASE_PROJECT_ID gerekli.'); process.exit(1); }
const src = path.resolve('pos/app'); const dst = path.resolve('public/pos');
fs.rmSync(dst, { recursive: true, force: true }); fs.cpSync(src, dst, { recursive: true });
fs.writeFileSync(path.join(dst, 'cloud-config.json'), JSON.stringify({ apiKey: env.VITE_FIREBASE_API_KEY, projectId: env.VITE_FIREBASE_PROJECT_ID, region: 'us-central1', forceCloud: true }, null, 1));
console.log('POS kopyalandı: public/pos  (proje: ' + env.VITE_FIREBASE_PROJECT_ID + ')');
