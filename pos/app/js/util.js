// Küçük yardımcılar: DOM kurucu, para biçimi, tarih/saat.
export const $ = (s, r = document) => r.querySelector(s);

export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat(3)) {
    if (kid == null || kid === false) continue;
    el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16);

// kuruş -> "1.250,50 ₺"
export const tl = (k) => (Number(k || 0) / 100).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' ₺';
export const tlShort = (k) => { const v = Number(k || 0) / 100; return (Number.isInteger(v) ? v.toLocaleString('tr-TR') : v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })) + ' ₺'; };

// "12,50" / "12.5" / "1.250,50" -> kuruş ; geçersizse NaN
export function parseTL(s) {
  let t = String(s ?? '').trim().replace(/[\s₺]/g, '');
  if (!t) return NaN;
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = Number(t);
  return Number.isFinite(n) ? Math.round(n * 100) : NaN;
}

export function agoText(ms, now = Date.now()) {
  const m = Math.max(0, Math.floor((now - ms) / 60000));
  if (m < 1) return '0 dakika önce';
  if (m < 1440) return `${m} dakika önce`;
  return `${Math.floor(m / 1440)} gün önce`;
}

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (ms = Date.now()) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const timeText = (ms = Date.now()) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const dateText = (ms = Date.now()) => { const d = new Date(ms); return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`; };

export const trUp = (s) => String(s || '').toLocaleUpperCase('tr');
export const codeOf = (name) => trUp(String(name || '').replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2)) || '??';
export const norm = (s) => String(s || '').toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');
export const clone = (o) => JSON.parse(JSON.stringify(o));

// Ürün/kategori resmi: seçilen dosyayı küçültüp data URL'ye çevirir (kayıt dosyası şişmesin)
export function fileToSmallDataUrl(file, max = 360) {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onerror = () => reject(new Error('Dosya okunamadı.'));
    fr.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Resim açılamadı.'));
      img.onload = () => {
        const r = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * r)); c.height = Math.max(1, Math.round(img.height * r));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.82));
      };
      img.src = fr.result;
    };
    fr.readAsDataURL(file);
  });
}

// Hazır data URL / adres -> küçük JPEG data URL
export function dataUrlToSmall(src, max = 420) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onerror = () => reject(new Error('Resim açılamadı.'));
    img.onload = () => {
      const r = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * r)); c.height = Math.max(1, Math.round(img.height * r));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.src = src;
  });
}
