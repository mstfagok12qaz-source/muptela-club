// Çalışma saatleri (Gel-Al ve Paket servis). Sunucudaki kontrolle aynı mantık (functions/index.js openState).
export const DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
export const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
export const CHANNELS = [['gelal', 'Gel-Al'], ['paket', 'Paket servis']];

export const defaultChannel = () => ({
  tempClosed: false,
  days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((d) => [String(d), { closed: false, open: '09:00', close: '23:00' }])),
});

export function istNow(d = new Date()) {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d);
  const g = (t) => p.find((x) => x.type === t).value;
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[g('weekday')];
  const hh = g('hour') === '24' ? '00' : g('hour');
  return { day: `${g('year')}-${g('month')}-${g('day')}`, wd, min: parseInt(hh, 10) * 60 + parseInt(g('minute'), 10) };
}
const toMin = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? Number(m[1]) * 60 + Number(m[2]) : null; };
const win = (d) => {
  if (!d || d.closed) return null;
  const o = toMin(d.open); const c = toMin(d.close);
  return o === null || c === null ? null : { o, c };
};

export function openState(hours, channel, now = istNow()) {
  const ch = hours && hours[channel];
  if (!ch) return { open: false, reason: 'ayar' };
  if (ch.tempClosed) return { open: false, reason: 'gecici' };
  if ((hours.closedDates || []).includes(now.day)) return { open: false, reason: 'kapaligun' };
  const days = ch.days || {};
  const t = win(days[String(now.wd)]);
  if (t && (t.c > t.o ? (now.min >= t.o && now.min < t.c) : now.min >= t.o)) return { open: true };
  const y = win(days[String((now.wd + 6) % 7)]);
  if (y && y.c <= y.o && now.min < y.c) return { open: true };
  return { open: false, reason: 'saat' };
}

// Bir sonraki açılış: "Bugün 14:00" / "Yarın 09:00" / "Cuma 09:00"
export function nextOpenText(hours, channel, now = istNow()) {
  const ch = hours && hours[channel];
  if (!ch) return '';
  const base = new Date(now.day + 'T12:00:00Z');
  for (let i = 0; i < 8; i += 1) {
    const dt = new Date(base.getTime() + i * 86400000);
    const key = dt.toISOString().slice(0, 10);
    if ((hours.closedDates || []).includes(key)) continue;
    const wd = dt.getUTCDay();
    const w = win((ch.days || {})[String(wd)]);
    if (!w) continue;
    if (i === 0 && now.min >= w.o) continue;
    const hh = `${String(Math.floor(w.o / 60)).padStart(2, '0')}:${String(w.o % 60).padStart(2, '0')}`;
    return `${i === 0 ? 'Bugün' : i === 1 ? 'Yarın' : DAYS[wd]} ${hh}`;
  }
  return '';
}

export const closedText = (hours, channel) => {
  const s = openState(hours, channel);
  if (s.open) return '';
  if (s.reason === 'ayar') return 'Çalışma saatleri henüz ayarlanmadı.';
  if (s.reason === 'gecici') return 'Şu an geçici olarak sipariş alınmıyor.';
  const n = nextOpenText(hours, channel);
  return s.reason === 'kapaligun' ? 'Bugün sipariş alınmıyor.' + (n ? ` Sonraki açılış: ${n}` : '') : 'Şu an sipariş alınmıyor.' + (n ? ` Açılış: ${n}` : '');
};
