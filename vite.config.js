import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';

// Sürüm bilgisi: her derlemede benzersiz "build" kimliği üretilir ve dist/version.json'a yazılır.
// Web kullanıcıları bu dosyayı yoklar; kimlik değişmişse sayfa sert yenilenir.
// App Store sürümü için en düşük izinli sürüm public/app-config.json içinde (minNative) tutulur.
const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
let pos = '0';
try { pos = JSON.parse(fs.readFileSync(new URL('./pos/package.json', import.meta.url), 'utf8')).version; } catch { /* pos yoksa */ }
const BUILD = Date.now().toString(36);
const versionFile = () => ({
  name: 'surum-dosyasi',
  closeBundle() {
    let cfg = {};
    try { cfg = JSON.parse(fs.readFileSync(new URL('./public/app-config.json', import.meta.url), 'utf8')); } catch { /* varsayılan */ }
    fs.mkdirSync('dist', { recursive: true });
    fs.writeFileSync('dist/version.json', JSON.stringify({ build: BUILD, app: pkg.version, pos, minNative: cfg.minNative || '0.0.0', minPos: cfg.minPos || '0.0.0', iosUrl: cfg.iosUrl || '' }));
  },
});
export default defineConfig({
  plugins: [react(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD), __APP_VER__: JSON.stringify(pkg.version) },
});
