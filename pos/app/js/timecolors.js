// Masa zaman renkleri: son siparişten beri geçen dakikaya göre masa kartı rengi (ayarlardan seçilir).
import { S } from './store.js';
export const PALETTE = ['#f44336', '#e91e63', '#9c27b0', '#673ab7', '#3f51b5', '#2196f3', '#03a9f4', '#00bcd4', '#009688', '#4caf50', '#8bc34a', '#cddc39', '#ffeb3b', '#ffc107', '#ff9800', '#ff5722', '#795548', '#607d8b'];
export const DEFAULT_STEPS = (s = S()) => [{ min: 0, color: '#2fae6a' }, { min: Math.max(1, +s.warnMin || 30), color: '#f0a031' }, { min: Math.max(2, +s.alertMin || 60), color: '#d9503f' }];
export function timeSteps(s = S()) {
  const l = Array.isArray(s.timeColors) && s.timeColors.length ? s.timeColors : DEFAULT_STEPS(s);
  return l.map((x) => ({ min: Math.max(0, Math.round(+x.min) || 0), color: /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : '#2fae6a' })).sort((a, b) => a.min - b.min);
}
export function timeColor(mins, s = S()) {
  let c = timeSteps(s)[0].color; for (const st of timeSteps(s)) if (mins >= st.min) c = st.color; return c;
}
const shade = (hex, k) => '#' + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, '0')).join('');
export const timeBg = (mins, s = S()) => { const c = timeColor(mins, s); return `linear-gradient(145deg,${c},${shade(c, 0.78)})`; };
