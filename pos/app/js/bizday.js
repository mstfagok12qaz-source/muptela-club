// İşletme günü: "Gün sonu saati" ayarına göre gün sınırları. Ayar değişince YENİ saat ertesi takvim gününden itibaren geçerlidir;
// geçmiş günler eski saatle hesaplanmaya devam eder (eski raporlar etkilenmez).
import { S, mutate } from './store.js';
const DAY = 86400000;
const key = (ms) => { const d = new Date(ms); return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate(); };
const mid = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (m, n) => { const d = new Date(m); d.setDate(d.getDate() + n); d.setHours(0, 0, 0, 0); return d.getTime(); };
export const hourFor = (m) => { let h = 0; const k = key(m); let hist = []; try { hist = S().dayHist || []; } catch (e) { /* veri henüz yüklenmedi */ } for (const e of hist) if (e.key <= k) h = e.hour; return h; };
const startOfLabel = (m) => m + hourFor(m) * 3600000;
// ms anının ait olduğu işletme günü: { label (takvim günü 00:00), start, end }
export function bizDay(ms) {
  let l = mid(ms); if (startOfLabel(l) > ms) l = addDays(l, -1);
  return { label: l, start: startOfLabel(l), end: startOfLabel(addDays(l, 1)) };
}
export const bizDayOfLabel = (labelMs) => { const l = mid(labelMs); return { label: l, start: startOfLabel(l), end: startOfLabel(addDays(l, 1)) }; };
export const shiftLabel = (labelMs, n) => addDays(labelMs, n);
export const currentHour = () => hourFor(Date.now());
export const hourText = (h) => String(h).padStart(2, '0') + ':00';
// Yeni saati ertesi takvim gününden itibaren geçerli kıl
export function setDayEnd(hour) {
  const eff = key(addDays(Date.now(), 1)); const cur = hourFor(addDays(Date.now(), 1));
  if (cur === hour) return false;
  mutate((d) => { const hst = (d.settings.dayHist ||= []).filter((e) => e.key !== eff); hst.push({ key: eff, hour, setAt: Date.now() }); hst.sort((a, b) => a.key - b.key); d.settings.dayHist = hst; });
  return true;
}
export const pendingChange = () => { const k = key(addDays(Date.now(), 1)); return (S().dayHist || []).find((e) => e.key === k && e.hour !== hourFor(Date.now())) || null; };
