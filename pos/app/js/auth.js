// Personel, roller, yetkiler ve PIN ile giriş.
import { h, uid } from './util.js';
import { S, getData, mutate } from './store.js';
import { promptBox } from './ui.js';

export const PERMS = [
  ['odeme', 'Ödeme alma'], ['indirim', 'İndirim yapma'], ['iptal', 'Hesap / ürün silme (iptal)'], ['tasima', 'Masa taşıma'],
  ['raporlar', 'Cari, kapanan hesaplar, gün sonu'], ['ayarlar', 'Ayarlar (menü, yazıcı, ödeme yöntemleri…)'], ['personel', 'Personel yönetimi'],
];
export const ROLES = {
  yonetici: { label: 'Yönetici', perms: PERMS.map((p) => p[0]) },
  kasiyer: { label: 'Kasiyer', perms: ['odeme', 'indirim', 'tasima', 'raporlar'] },
  garson: { label: 'Garson', perms: ['tasima'] },
};

let session = null;
export const currentStaff = () => (session ? (getData().staff || []).find((s) => s.id === session && s.active !== false) || null : null);
export const loginRequired = () => !!S().requireLogin;
export const isLoggedIn = () => !loginRequired() || !!currentStaff();
export function can(p) {
  if (!loginRequired()) return true;
  const s = currentStaff();
  return !!(s && (s.perms || []).includes(p));
}
export const staffName = () => { const s = currentStaff(); return s ? s.name : S().staffName; };
export const logout = () => { session = null; };
export const startSession = (id) => { session = id; };

async function sha(text) {
  try {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch { let x = 5381; for (const c of text) x = ((x * 33) ^ c.charCodeAt(0)) >>> 0; return 'x' + x.toString(16); }
}
export const hashPin = (pin, id) => sha(`muptela-pos|${id}|${pin}`);

let fails = 0, lockUntil = 0;
export async function tryLogin(pin) {
  if (Date.now() < lockUntil) return { ok: false, wait: Math.ceil((lockUntil - Date.now()) / 1000) };
  for (const s of getData().staff || []) {
    if (s.active === false || !s.pinHash) continue;
    if ((await hashPin(pin, s.id)) === s.pinHash) { session = s.id; fails = 0; return { ok: true, staff: s }; }
  }
  fails++; if (fails >= 5) { lockUntil = Date.now() + 30000; fails = 0; }
  return { ok: false };
}
export function recoveryLogin(code) {
  const rc = S().recoveryCode;
  if (!rc || String(code).trim() !== rc) return false;
  const m = (getData().staff || []).find((s) => s.role === 'yonetici' && s.active !== false);
  if (!m) return false;
  session = m.id; return true;
}
export const newRecoveryCode = () => String(Math.floor(10000000 + Math.random() * 90000000));
export async function pinTaken(pin, exceptId) {
  for (const s of getData().staff || []) if (s.id !== exceptId && s.pinHash && (await hashPin(pin, s.id)) === s.pinHash) return true;
  return false;
}

// ---- Giriş ekranı ----
export function renderLogin(onDone) {
  let pin = '';
  const dots = h('div', { class: 'pin-dots' });
  const msg = h('div', { class: 'pin-msg' });
  const draw = () => dots.replaceChildren(...[0, 1, 2, 3].map((i) => h('span', { class: i < pin.length ? 'on' : '' })));
  async function press(k) {
    if (k === 'del') pin = pin.slice(0, -1);
    else if (pin.length < 4) pin += k;
    draw();
    if (pin.length === 4) {
      const r = await tryLogin(pin);
      if (r.ok) { onDone(); return; }
      pin = ''; draw();
      msg.textContent = r.wait ? `Çok fazla hatalı deneme. ${r.wait} sn bekleyin.` : 'PIN hatalı.';
    } else msg.textContent = '';
  }
  const key = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
  document.addEventListener('keydown', key);
  const stop = () => document.removeEventListener('keydown', key);
  draw();
  const pad = h('div', { class: 'pin-pad' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h('button', { onclick: () => press(String(n)) }, n)), h('span'), h('button', { onclick: () => press('0') }, 0), h('button', { onclick: () => press('del') }, '⌫'));
  const rec = h('button', { class: 'btn ghost sm', style: { marginTop: '14px' }, onclick: async () => {
    const code = await promptBox({ title: 'Kurtarma kodu', label: 'Giriş zorunluluğunu açarken size gösterilen 8 haneli kod', inputmode: 'numeric' });
    if (code && recoveryLogin(code)) { stop(); onDone(); } else if (code) msg.textContent = 'Kurtarma kodu hatalı.';
  } }, 'PIN\'imi unuttum');
  const el = h('div', { class: 'login' }, h('div', { class: 'login-card' }, h('img', { src: 'assets/logo.png', alt: '', style: { width: '64px', height: '64px', borderRadius: '14px' } }), h('h2', null, 'Müptela POS'), h('div', { class: 'lead' }, 'PIN kodunuzu girin'), dots, msg, pad, rec));
  el._stop = stop;
  return el;
}
void uid; void mutate;
