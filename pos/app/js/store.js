// Uygulama verisi (tek kaynak) ve kayıt. Her değişiklik mutate() ile yapılır, otomatik kaydedilir.
import { loadData, saveData } from './native.js';
import { seedData } from './seed.js';
import { uid } from './util.js';
import * as PERMS_MOD from './perms.js';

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
  d.settings ||= {}; d.categories ||= []; d.items ||= []; d.tables ||= []; d.tickets ||= []; d.payMethods ||= []; d.printers ||= []; d.cari ||= []; d.cash ||= []; d.finance ||= []; d.logs ||= []; d.tasks ||= []; d.campaigns ||= []; d.optionTemplates ||= []; d.history ||= []; d.counters ||= { ticket: 0 };
  if (!d.staff || !d.staff.length) d.staff = [{ id: uid(), name: 'Yönetici', username: 'yonetici', role: 'yonetici', pinHash: '', passHash: '', active: true, perms: PERMS_MOD.ALL_KEYS }];
  const def = seedData().settings;
  const { normalizePerms } = PERMS_MOD; d.staff.forEach((s) => { s.perms = normalizePerms(s.perms); s.days ||= [1, 2, 3, 4, 5, 6, 0]; s.shiftStart ||= ''; s.shiftEnd ||= ''; s.shared ||= false; });
  d.settings.cloud = { ...def.cloud, ...(d.settings.cloud || {}) }; d.cloudMeta ||= {};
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

// Ücret adisyonda kalır. Eski Club adisyonlarındaki kimliksiz paket satırını da tanı.
export const isKitchenLine = (t, l) => l.itemId !== '_servis' &&
  !(!l.itemId && t.kind === 'paket' && (t.club || t.staff === 'Club') && l.name === 'Paket servis ücreti');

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
export const payNoRev = (p) => (p && p.noRevenue != null ? !!p.noRevenue : !!(p && p.kind === 'ikram')); // gelir değil (ikram, indirim benzeri)
export const sortedMethods = (all = false) => data.payMethods.filter((m) => all || m.active !== false).sort((a, b) => (a.order || 0) - (b.order || 0));

// İşlem günlüğü (Loglar ekranı)
export function logAct(action, detail = '') {
  if (!data) return;
  const id = uid();
  data.logs.push({ id, at: Date.now(), staff: (staffNameFn && staffNameFn()) || data.settings.staffName || '', action, detail });
  if (data.logs.length > 20000) data.logs.splice(0, data.logs.length - 20000);
  clearTimeout(timer); timer = setTimeout(flush, 250);
  return id;
}
