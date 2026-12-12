// Personel, roller, yetkiler ve PIN ile giriş.
import { h, uid } from './util.js';
import { S, getData, mutate } from './store.js';
import { promptBox, openModal, toast } from './ui.js';
import { PRESETS, hasCoarse, GROUPS, normalizePerms } from './perms.js';

export const PERMS = GROUPS.flatMap((g) => g.items.map((i) => [i[0], i[1]]));
export const ROLES = PRESETS;

let session = null;
let cloudStaff = null;
export const setCloudStaff = (s) => { cloudStaff = s; };
export const currentStaff = () => cloudStaff || (session ? (getData().staff || []).find((s) => s.id === session && s.active !== false) || null : null);
export const loginRequired = () => !!S().requireLogin || !!S().cloudSync;
export const isLoggedIn = () => !loginRequired() || !!currentStaff();
export function can(p) {
  if (!loginRequired()) return true;
  const s = currentStaff();
  return !!(s && hasCoarse(s.perms, p));
}
// İnce yetki (görünürlük, yeni sipariş vb.) için kesin kontrol
export function can2(key) {
  if (!loginRequired()) return true;
  const s = currentStaff();
  return !!(s && normalizePerms(s.perms).includes(key));
}
export const staffName = () => { const s = currentStaff(); return s ? s.name : S().staffName; };
const LS = 'pos_last_staff';
const lsGet = () => { try { return localStorage.getItem(LS); } catch { return null; } };
const lsSet = (v) => { try { if (v) localStorage.setItem(LS, v); else localStorage.removeItem(LS); } catch { /* yok say */ } };
// Bu cihazda son giriş yapan hesabı hatırla (ortak cihaz hesaplarında hatırlanmaz). Çıkış yapınca silinir.
function begin(id) { session = id; const s = (getData().staff || []).find((k) => k.id === id); lsSet(s && s.shared ? null : id); }
export const logout = () => { session = null; lsSet(null); };
export const startSession = (id) => { begin(id); };
export function restoreSession() {
  if (session || S().cloudSync) return false;
  const id = lsGet(); const s = id && (getData().staff || []).find((k) => k.id === id);
  if (!s || s.active === false || s.shared || !shiftOk(s)) return false;
  session = id; return true;
}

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
    if ((await hashPin(pin, s.id)) === s.pinHash) { if (!shiftOk(s)) return { ok: false, shift: true }; begin(s.id); fails = 0; return { ok: true, staff: s }; }
  }
  fails++; if (fails >= 5) { lockUntil = Date.now() + 30000; fails = 0; }
  return { ok: false };
}
export async function tryPassLogin(username, password) {
  if (Date.now() < lockUntil) return { ok: false, wait: Math.ceil((lockUntil - Date.now()) / 1000) };
  const u = String(username || '').trim().toLocaleLowerCase('tr');
  for (const s of getData().staff || []) {
    if (s.active === false || !s.passHash || !(s.username || s.email)) continue;
    if ([s.username, s.email].some((x) => x && String(x).toLocaleLowerCase('tr') === u) && (await hashPin(password, s.id)) === s.passHash) { if (!shiftOk(s)) return { ok: false, shift: true }; begin(s.id); fails = 0; return { ok: true, staff: s }; }
  }
  fails++; if (fails >= 5) { lockUntil = Date.now() + 30000; fails = 0; }
  return { ok: false };
}
// Mesai: gün/saat tanımlıysa dışında giriş yapılamaz (personel yönetimi yetkisi olanlar hariç)
export function shiftOk(s) {
  if ((s.perms || []).includes('calisan_duzenle')) return true;
  const now = new Date(); if (s.days && s.days.length && !s.days.includes(now.getDay())) return false;
  if (s.shiftStart && s.shiftEnd) { const m = now.getHours() * 60 + now.getMinutes(); const [a, b] = [s.shiftStart, s.shiftEnd].map((t) => { const [h, mm] = t.split(':').map(Number); return h * 60 + mm; }); return a <= b ? (m >= a && m <= b) : (m >= a || m <= b); }
  return true;
}
export const usernameTaken = (name, exceptId) => (getData().staff || []).some((s) => s.id !== exceptId && s.username && s.username.toLocaleLowerCase('tr') === String(name).trim().toLocaleLowerCase('tr'));
export const hasCredential = (s) => !!(s.pinHash || ((s.username || s.email) && s.passHash));
export function recoveryLogin(code) {
  const rc = S().recoveryCode;
  if (!rc || String(code).trim() !== rc) return false;
  const m = (getData().staff || []).find((s) => s.role === 'yonetici' && s.active !== false);
  if (!m) return false;
  begin(m.id); return true;
}
export const newRecoveryCode = () => String(Math.floor(10000000 + Math.random() * 90000000));
export async function pinTaken(pin, exceptId) {
  for (const s of getData().staff || []) if (s.id !== exceptId && s.pinHash && (await hashPin(pin, s.id)) === s.pinHash) return true;
  return false;
}

// ---- Giriş ekranı ----
export function renderLogin(onDone) {
  let mode = 'sifre'; let pin = '';
  const el = h('div', { class: 'login' });
  const msg = h('div', { class: 'pin-msg' });
  const fail = (r) => { msg.textContent = r.shift ? 'Mesai gün/saatiniz dışında giriş yapamazsınız.' : r.wait ? `Çok fazla hatalı deneme. ${r.wait} sn bekleyin.` : 'Bilgiler hatalı.'; };
  const rec = h('button', { class: 'btn ghost sm', style: { marginTop: '12px' }, onclick: async () => {
    const code = await promptBox({ title: 'Kurtarma kodu', label: 'Giriş zorunluluğunu açarken size gösterilen 8 haneli kod', inputmode: 'numeric' });
    if (code && recoveryLogin(code)) { cleanup(); onDone(); } else if (code) msg.textContent = 'Kurtarma kodu hatalı.';
  } }, 'Şifremi / PIN\'imi unuttum');
  let keyH = null;
  const cleanup = () => { if (keyH) document.removeEventListener('keydown', keyH); };
  function draw() {
    cleanup(); msg.textContent = '';
    const tabs = h('div', { class: 'tabs', style: { padding: 0, justifyContent: 'center', marginBottom: '14px' } },
      h('button', { class: 'tab' + (mode === 'sifre' ? ' on' : ''), style: { borderRadius: '10px' }, onclick: () => { mode = 'sifre'; draw(); } }, 'Kullanıcı adı'),
      h('button', { class: 'tab' + (mode === 'pin' ? ' on' : ''), style: { borderRadius: '10px' }, onclick: () => { mode = 'pin'; pin = ''; draw(); } }, 'PIN'));
    let body;
    if (mode === 'sifre') {
      const u = h('input', { class: 'inp', placeholder: 'Kullanıcı adı veya e-posta', autocomplete: 'username', autocapitalize: 'none' });
      const p = h('input', { class: 'inp', type: 'password', placeholder: 'Şifre', autocomplete: 'current-password' });
      const eye = h('button', { type: 'button', class: 'pw-eye', title: 'Şifreyi göster', onclick: () => { p.type = p.type === 'password' ? 'text' : 'password'; } }, '\u{1F441}');
      const go = async () => { const r = await tryPassLogin(u.value, p.value); if (r.ok) { cleanup(); onDone(); } else { fail(r); p.value = ''; } };
      [u, p].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); }));
      body = h('div', { style: { textAlign: 'left' } }, h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Kullanıcı adı veya e-posta'), u), h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, 'Şifre'), h('span', { class: 'pw-wrap' }, p, eye)), h('button', { class: 'btn primary', style: { width: '100%', padding: '13px' }, onclick: go }, 'Giriş Yap'));
      setTimeout(() => u.focus(), 30);
    } else {
      const dots = h('div', { class: 'pin-dots' });
      const dd = () => dots.replaceChildren(...[0, 1, 2, 3].map((i) => h('span', { class: i < pin.length ? 'on' : '' })));
      const press = async (k) => { if (k === 'del') pin = pin.slice(0, -1); else if (pin.length < 4) pin += k; dd(); if (pin.length === 4) { const r = await tryLogin(pin); if (r.ok) { cleanup(); onDone(); return; } pin = ''; dd(); fail(r); } else msg.textContent = ''; };
      keyH = (e) => { if (/^\d$/.test(e.key)) press(e.key); else if (e.key === 'Backspace') press('del'); };
      document.addEventListener('keydown', keyH); dd();
      body = h('div', null, dots, h('div', { class: 'pin-pad' }, [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => h('button', { onclick: () => press(String(n)) }, n)), h('span'), h('button', { onclick: () => press('0') }, 0), h('button', { onclick: () => press('del') }, '\u232B')));
    }
    el.replaceChildren(h('div', { class: 'login-card' }, h('img', { src: 'assets/logo.png', alt: '', style: { width: '64px', height: '64px', borderRadius: '14px' } }), h('h2', null, 'Giriş Yap'), h('div', { class: 'lead' }, 'Müptela POS'), tabs, body, msg, rec));
  }
  draw();
  return el;
}
void uid; void mutate;

// Hesap Ayarları (giriş yapan çalışanın kendi hesabı): ad, kullanıcı adı, şifre, PIN. E-posta kullanılmaz.
export function accountModal() {
  const me = currentStaff(); if (!me) return;
  const cloud = String(me.id).startsWith('cloud:');
  const body = h('div'); let m;
  const inp = (type, ph, v) => h('input', { class: 'inp', type, placeholder: ph || '', value: v || '', autocomplete: 'off' });
  const f = (l, el) => h('label', { class: 'field' }, h('span', null, l), el);
  const card = (t, ...k) => h('div', { class: 'card' }, h('b', null, t), ...k);
  if (cloud) {
    const emN = inp('email', 'yeni@mail.com'); const emP = inp('password', 'Mevcut şifre'); const nm = inp('text', '', me.name); const p1 = inp('password', 'Yeni şifre (en az 6 karakter)'); const p2 = inp('password', 'Yeni şifre tekrar');
    const doSave = async (patch, ok) => { try { const { cloudUpdateAccount } = await import('./cloud.js'); await cloudUpdateAccount(patch); toast(ok); } catch (e) { toast('Kaydedilemedi: ' + (e.message || e), 'err'); } };
    body.append(
      card('Hesap Bilgileri', f('Ad Soyad', nm), h('div', { class: 'hint' }, 'Kullanıcı adı ve yetkiler yöneticiniz tarafından değiştirilir.'), h('button', { class: 'btn primary', onclick: () => { if (!nm.value.trim()) { toast('Ad boş olamaz.', 'err'); return; } doSave({ name: nm.value.trim() }, 'Adınız güncellendi.'); } }, 'Kaydet')),
      card('E-posta Değiştir', h('div', { class: 'hint' }, 'Yeni adresinize bir doğrulama bağlantısı gönderilecek; onayladıktan sonra e-postanız değişecek.'), f('Yeni E-posta', emN), f('Mevcut Şifre', emP), h('button', { class: 'btn primary', onclick: async () => { const v = emN.value.trim().toLocaleLowerCase('tr'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { toast('Geçerli bir e-posta yazın.', 'err'); return; } if (!emP.value) { toast('Mevcut şifrenizi yazın.', 'err'); return; } try { const { cloudChangeEmail } = await import('./cloud.js'); await cloudChangeEmail(v, emP.value); emP.value = ''; toast('Doğrulama bağlantısı ' + v + ' adresine gönderildi.'); } catch (e) { toast(e.message || String(e), 'err'); } } }, 'Kaydet')),
      card('Şifre Değiştir', f('Yeni şifre', p1), f('Yeni şifre tekrar', p2), h('button', { class: 'btn primary', onclick: () => { if (p1.value.length < 6) { toast('Şifre en az 6 karakter olmalı.', 'err'); return; } if (p1.value !== p2.value) { toast('Şifreler aynı değil.', 'err'); return; } doSave({ password: p1.value }, 'Şifreniz değişti. Bir sonraki girişte yenisini kullanın.'); p1.value = ''; p2.value = ''; } }, 'Şifreyi değiştir')));
  } else {
    const nm = inp('text', '', me.name); const un = inp('text', 'kullanıcı adı', me.username || '');
    const cur1 = inp('password', 'Mevcut şifre'); const np = inp('password', 'Yeni şifre (en az 4 karakter)'); const np2 = inp('password', 'Yeni şifre tekrar');
    const cur2 = inp('password', 'Mevcut şifre'); const cur3 = inp('password', 'Mevcut şifre'); const em = inp('email', 'ornek@mail.com', me.email || ''); const pin = inp('password', 'Yeni 4 haneli PIN'); pin.inputMode = 'numeric'; pin.maxLength = 4;
    const check = async (v) => { if (!me.passHash) return true; if (!v) return false; return (await hashPin(v, me.id)) === me.passHash; };
    const save = (fn) => { mutate((d) => { fn(d.staff.find((s) => s.id === me.id)); }); };
    body.append(
      card('Hesap Bilgileri', f('Ad Soyad', nm), f('Kullanıcı adı', un), h('button', { class: 'btn primary', onclick: () => {
        const u = un.value.trim().toLocaleLowerCase('tr').replace(/\s/g, '');
        if (!nm.value.trim()) { toast('Ad boş olamaz.', 'err'); return; }
        if (u && (getData().staff || []).some((s) => s.id !== me.id && (s.username || '').toLocaleLowerCase('tr') === u)) { toast('Bu kullanıcı adı başka bir çalışanda var.', 'err'); return; }
        if (!u && me.passHash) { toast('Şifreniz varken kullanıcı adı boş olamaz.', 'err'); return; }
        save((s) => { s.name = nm.value.trim(); s.username = u; }); toast('Kaydedildi.');
      } }, 'Kaydet')),
      card('E-posta Değiştir', h('div', { class: 'hint' }, 'E-posta ile de giriş yapabilirsiniz (kullanıcı adı yine geçerli). Doğrulama maili gönderilmez; yetkiler e-postaya bağlı değildir.'), f('Yeni E-posta', em), me.passHash ? f('Mevcut Şifre', cur3) : null, h('button', { class: 'btn primary', onclick: async () => {
        if (!(await check(cur3.value))) { toast('Mevcut şifre yanlış.', 'err'); return; }
        const v = em.value.trim().toLocaleLowerCase('tr'); if (v && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) { toast('Geçerli bir e-posta yazın.', 'err'); return; }
        if (v && (getData().staff || []).some((s) => s.id !== me.id && ((s.email || '').toLocaleLowerCase('tr') === v || (s.username || '').toLocaleLowerCase('tr') === v))) { toast('Bu e-posta başka bir çalışanda var.', 'err'); return; }
        if (v && !me.passHash) { toast('E-posta ile girmek için önce şifre belirleyin.', 'err'); return; }
        save((s) => { s.email = v; }); cur3.value = ''; toast(v ? 'E-posta kaydedildi.' : 'E-posta kaldırıldı.');
      } }, 'Kaydet')),
      card('Şifre Değiştir', me.passHash ? f('Mevcut Şifre', cur1) : h('div', { class: 'hint' }, 'Henüz şifreniz yok; belirleyebilirsiniz (önce kullanıcı adı kaydedin).'), f('Yeni Şifre', np), f('Yeni Şifre Tekrar', np2), h('button', { class: 'btn primary', onclick: async () => {
        if (!(await check(cur1.value))) { toast('Mevcut şifre yanlış.', 'err'); return; }
        if (np.value.length < 4) { toast('Yeni şifre en az 4 karakter olmalı.', 'err'); return; }
        if (np.value !== np2.value) { toast('Yeni şifreler aynı değil.', 'err'); return; }
        if (!me.username && !getData().staff.find((s) => s.id === me.id).username) { toast('Önce kullanıcı adı kaydedin.', 'err'); return; }
        const hh = await hashPin(np.value, me.id); save((s) => { s.passHash = hh; }); cur1.value = np.value = np2.value = ''; toast('Şifre değiştirildi.');
      } }, 'Kaydet')),
      card('PIN Değiştir', me.passHash ? f('Mevcut Şifre', cur2) : null, f('Yeni PIN (4 hane)', pin), h('button', { class: 'btn primary', onclick: async () => {
        if (!(await check(cur2.value))) { toast('Mevcut şifre yanlış.', 'err'); return; }
        const v = pin.value.replace(/\D/g, ''); if (v.length !== 4) { toast('PIN 4 haneli olmalı.', 'err'); return; }
        if (await pinTaken(v, me.id)) { toast('Bu PIN başka bir çalışanda var.', 'err'); return; }
        const hh = await hashPin(v, me.id); save((s) => { s.pinHash = hh; }); pin.value = cur2.value = ''; toast('PIN değiştirildi.');
      } }, 'Kaydet')),
      h('div', { class: 'hint' }, 'E-posta kullanılmaz; giriş kullanıcı adı ve şifre (veya PIN) iledir.'));
  }
  m = openModal({ title: 'Hesap Ayarları', wide: true, body, footer: [h('button', { class: 'btn', onclick: () => m.close() }, 'Kapat')] });
}
