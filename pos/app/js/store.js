// Uygulama verisi (tek kaynak) ve kayıt. Her değişiklik mutate() ile yapılır, otomatik kaydedilir.
import { loadData, saveData } from './native.js';
import { seedData } from './seed.js';
import { uid } from './util.js';

let data = null;
let staffNameFn = null;
export const setStaffNameFn = (f) => { staffNameFn = f; };
const subs = new Set();
let timer = null;
let saveError = '';

export const getData = () => data;
export const S = () => data.settings;
export const lastSaveError = () => saveError;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };

export async function initStore() {
  data = await loadData();
  if (!data || !data.settings) { data = seedData(); await saveData(data); }
  migrate();
  return data;
}

function migrate() {
  const d = data;
  d.settings ||= {}; d.categories ||= []; d.items ||= []; d.tables ||= []; d.tickets ||= []; d.payMethods ||= []; d.printers ||= []; d.cari ||= []; d.history ||= []; d.counters ||= { ticket: 0 };
  if (!d.staff || !d.staff.length) d.staff = [{ id: uid(), name: 'Yönetici', role: 'yonetici', pinHash: '', active: true, perms: ['odeme', 'indirim', 'iptal', 'tasima', 'raporlar', 'ayarlar', 'personel'] }];
  const def = seedData().settings;
  for (const [k, v] of Object.entries(def)) if (d.settings[k] === undefined) d.settings[k] = v;
}

export function mutate(fn, { silent = false } = {}) {
  fn(data);
  clearTimeout(timer);
  timer = setTimeout(flush, 250);
  if (!silent) subs.forEach((f) => f());
}

export async function flush() {
  clearTimeout(timer);
  const r = await saveData(data);
  saveError = r && r.ok === false ? (r.error || 'Kaydedilemedi') : '';
  return r;
}
window.addEventListener('beforeunload', () => { clearTimeout(timer); saveData(data); });

export async function replaceAll(newData) {
  data = newData; migrate();
  await flush();
  subs.forEach((f) => f());
}

// ---- Hesap (adisyon) işlemleri ----
export const openTickets = () => data.tickets.filter((t) => t.status === 'open');
export const ticketById = (id) => data.tickets.find((t) => t.id === id);
export const itemById = (id) => data.items.find((i) => i.id === id);
export const catById = (id) => data.categories.find((c) => c.id === id);
export const methodById = (id) => data.payMethods.find((m) => m.id === id);
export const printerById = (id) => data.printers.find((p) => p.id === id);

export const lineTotal = (l) => l.qty * (l.priceKurus + (l.extraKurus || 0));
export const ticketSub = (t) => t.lines.reduce((a, l) => a + lineTotal(l), 0);
export const ticketTotal = (t) => Math.max(0, ticketSub(t) - (t.discountKurus || 0));
export const ticketPaid = (t) => t.payments.reduce((a, p) => a + p.amountKurus, 0);
export const ticketRemaining = (t) => Math.max(0, ticketTotal(t) - ticketPaid(t));

export function newTicket({ tableId = null, name = '', kind = 'masa' }) {
  let id = '';
  mutate((d) => {
    d.counters.ticket = (d.counters.ticket || 0) + 1;
    id = uid();
    d.tickets.push({ id, no: d.counters.ticket, tableId, name, kind, staff: (staffNameFn && staffNameFn()) || d.settings.staffName || 'Kasa', openedAt: Date.now(), lines: [], payments: [], discountKurus: 0, note: '', status: 'open' });
  }, { silent: true });
  return id;
}

export const sortedCats = () => data.categories.filter((c) => c.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
export const sortedMethods = (all = false) => data.payMethods.filter((m) => all || m.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));
