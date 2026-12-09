// POS kurulum paketine Club bağlantısını gömer: pos/app/cloud-config.json yazar (herkese açık web anahtarı; gizli bilgi yok).
// Kullanım:  node club-asama2/scripts/pos-ayar.mjs test     (.env.test)   |   node club-asama2/scripts/pos-ayar.mjs canli   (.env, canlı)
import fs from 'node:fs'; import path from 'node:path';
const mode = process.argv[2]; const file = mode === 'test' ? '.env.test' : mode === 'canli' ? '.env' : '';
if (!file) { console.error('Kullanım: node pos-ayar.mjs test|canli'); process.exit(1); }
if (!fs.existsSync(file)) { console.error(`${file} yok.`); process.exit(1); }
const strip = (v) => v.trim().replace(/^["']|["']$/g, '');
const env = Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.trim().startsWith('#')).map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), strip(l.slice(i + 1))]; }));
const key = env.VITE_FIREBASE_API_KEY; const pid = env.VITE_FIREBASE_PROJECT_ID;
if (!key || !pid) { console.error(`${file} içinde VITE_FIREBASE_API_KEY ve VITE_FIREBASE_PROJECT_ID gerekli.`); process.exit(1); }
if (mode === 'test' && pid === 'muptela-clup') { console.error('DURDU: .env.test canlı projeyi gösteriyor.'); process.exit(1); }
if (mode === 'canli' && pid !== 'muptela-clup') { console.error(`DURDU: .env canlı proje (muptela-clup) değil: ${pid}`); process.exit(1); }
fs.writeFileSync(path.resolve('pos/app/cloud-config.json'), JSON.stringify({ apiKey: key, projectId: pid, region: 'us-central1', forceCloud: true }, null, 1));
console.log(`POS bağlantısı yazıldı: pos/app/cloud-config.json  (proje: ${pid}). Şimdi git add/commit/push yapın.`);
