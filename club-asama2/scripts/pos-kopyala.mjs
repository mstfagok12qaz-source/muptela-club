// POS'u Club'ın içine koyar: pos/app -> dist/pos (yayından hemen önce; public klasörüne DOKUNMAZ).
// Kullanım:  node club-asama2/scripts/pos-kopyala.mjs test      (.env.test okunur)
const mode = process.argv[2];
import fs from 'node:fs'; import path from 'node:path';
if (!mode) { console.error('Kullanım: node pos-kopyala.mjs <mod>   (ör. test)'); process.exit(1); }
const file = mode === 'prod' ? '.env' : `.env.${mode}`; // prod: telefon uygulaması derlemesi (Codemagic'te .env oluşturulur)
if (!fs.existsSync(file)) { console.error(`${file} yok. docs/TEST-PROJESI.md 5. adımı yapın (test projesinin anahtarları).`); process.exit(1); }
const strip = (v) => v.trim().replace(/^["']|["']$/g, '');
const env = Object.fromEntries(fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.trim().startsWith('#')).map((l) => { const i = l.indexOf('='); return [l.slice(0, i).trim(), strip(l.slice(i + 1))]; }));
const key = env.VITE_FIREBASE_API_KEY; const pid = env.VITE_FIREBASE_PROJECT_ID;
if (!key || !pid) { console.error(`${file} içinde VITE_FIREBASE_API_KEY ve VITE_FIREBASE_PROJECT_ID gerekli.`); process.exit(1); }
if (mode === 'test' && pid === 'muptela-clup') { console.error('DURDU: .env.test canlı projeyi (muptela-clup) gösteriyor. Test projesinin değerlerini yazın.'); process.exit(1); }
const src = path.resolve('pos/app'); const dst = path.resolve('dist/pos');
if (!fs.existsSync(path.resolve('dist'))) { console.error('dist yok: önce vite build çalışmalı.'); process.exit(1); }
fs.rmSync(dst, { recursive: true, force: true }); fs.cpSync(src, dst, { recursive: true });
fs.writeFileSync(path.join(dst, 'cloud-config.json'), JSON.stringify({ apiKey: key, projectId: pid, region: 'us-central1', forceCloud: true }, null, 1));
console.log(`POS kopyalandı: dist/pos  (proje: ${pid})`);
