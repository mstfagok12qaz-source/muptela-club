// Ortak arayüz parçaları: pencere (modal), bildirim, onay, ikonlar.
import { h } from './util.js';

const svg = (d, extra = '') => `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
export const ICONS = {
  menu: svg('<path d="M4 6h16M4 12h16M4 18h16"/>'), search: svg('<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 4-6 8-6s8 2 8 6"/>'), dots: svg('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'),
  back: svg('<path d="M19 12H5M12 19l-7-7 7-7"/>'), card: svg('<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20"/>'),
  print: svg('<path d="M6 9V3h12v6M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="7"/>'),
  edit: svg('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'), trash: svg('<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>'),
  star: svg('<path d="M12 2l3 7 7 .6-5.3 4.7 1.6 7.2L12 17.8 5.7 21.5l1.6-7.2L2 9.6 9 9z" fill="currentColor"/>'), plus: svg('<path d="M12 5v14M5 12h14"/>'),
  minus: svg('<path d="M5 12h14"/>'), x: svg('<path d="M6 6l12 12M18 6L6 18"/>'), check: svg('<path d="M5 13l4 4L19 7"/>'),
  up: svg('<path d="M12 19V5M5 12l7-7 7 7"/>'), down: svg('<path d="M12 5v14M19 12l-7 7-7-7"/>'), gear: svg('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
  user2: svg('<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6M17 11l2 2 4-4"/>'), pack: svg('<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V4h8v3"/>'),
  eye: svg('<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>'), move: svg('<path d="M5 12h14M13 6l6 6-6 6"/>'),
  more: svg('<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>'),
};
export const icon = (name, cls = 'ic') => h('span', { class: cls, html: ICONS[name] || '' });

// ---- Bildirim ----
export function toast(msg, kind = 'ok') {
  let box = document.getElementById('toasts');
  if (!box) { box = h('div', { id: 'toasts' }); document.body.append(box); }
  const t = h('div', { class: 'toast ' + kind }, msg);
  box.append(t);
  setTimeout(() => t.classList.add('out'), kind === 'err' ? 5200 : 2400);
  setTimeout(() => t.remove(), kind === 'err' ? 5700 : 2900);
}

// ---- Pencere ----
// openModal({title, body, footer, wide, onClose}) -> { close, el }
export function openModal({ title, body, footer, wide = false, onClose } = {}) {
  const bg = h('div', { class: 'modal-bg' });
  const close = () => { bg.remove(); document.removeEventListener('keydown', esc); if (onClose) onClose(); };
  const esc = (e) => { if (e.key === 'Escape' && bg === [...document.querySelectorAll('.modal-bg')].pop()) close(); };
  const card = h('div', { class: 'modal' + (wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' },
    h('div', { class: 'modal-head' }, h('h3', null, title || ''), h('button', { class: 'icon-btn', onclick: close, 'aria-label': 'Kapat' }, icon('x'))),
    h('div', { class: 'modal-body' }, body),
    footer ? h('div', { class: 'modal-foot' }, footer) : null);
  bg.append(card);
  bg.addEventListener('mousedown', (e) => { if (e.target === bg) close(); });
  document.addEventListener('keydown', esc);
  document.body.append(bg);
  return { close, el: card };
}

export function confirmBox(message, { okText = 'Evet', cancelText = 'Vazgeç', danger = false, title = 'Emin misiniz?' } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const fin = (v) => { if (!done) { done = true; m.close(); resolve(v); } };
    const m = openModal({
      title, body: h('p', { class: 'confirm-msg' }, message),
      footer: [h('button', { class: 'btn ghost', onclick: () => fin(false) }, cancelText), h('button', { class: 'btn ' + (danger ? 'danger' : 'primary'), onclick: () => fin(true) }, okText)],
      onClose: () => { if (!done) { done = true; resolve(false); } },
    });
  });
}

// Metin / sayı girişi penceresi
export function promptBox({ title, label, value = '', placeholder = '', okText = 'Tamam', inputmode = 'text', multiline = false }) {
  return new Promise((resolve) => {
    let done = false;
    const inp = multiline ? h('textarea', { rows: 3, placeholder }, value) : h('input', { type: 'text', value, placeholder, inputmode });
    const fin = (v) => { if (!done) { done = true; m.close(); resolve(v); } };
    const m = openModal({
      title, body: h('label', { class: 'fld' }, label || '', inp),
      footer: [h('button', { class: 'btn ghost', onclick: () => fin(null) }, 'Vazgeç'), h('button', { class: 'btn primary', onclick: () => fin(inp.value) }, okText)],
      onClose: () => { if (!done) { done = true; resolve(null); } },
    });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !multiline) fin(inp.value); });
    setTimeout(() => { inp.focus(); inp.select && inp.select(); }, 30);
  });
}

export function field(label, input, hint) {
  return h('label', { class: 'fld' }, h('span', { class: 'fld-l' }, label), input, hint ? h('small', null, hint) : null);
}
export const toggle = (checked, onchange) => { const i = h('input', { type: 'checkbox', checked: !!checked }); i.addEventListener('change', () => onchange(i.checked)); return h('label', { class: 'switch' }, i, h('span', { class: 'slider' })); };
