// Kapanan Masalar: tarih/ödeme yöntemi/masa/kullanıcı filtreli sorgu + ayrı "İptaller" sekmesi (iptal açıklamalarıyla).
import { h, tl, dateText, timeText } from './util.js';
import { getData, mutate, logAct, ticketTotal } from './store.js';
import { toast, confirmBox } from './ui.js';
import { saveTextFile } from './native.js';
import { askPrint } from './printask.js';
import { can, can2 } from './auth.js';
import { go } from './main.js';
import { cancelReason, recordDelete, realCancels, allDeletes } from './reasons.js';

const pad = (n) => String(n).padStart(2, '0');
const toLocal = (ms) => { const d = new Date(ms); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
import { bizDay, bizDayOfLabel, shiftLabel } from './bizday.js';
const f = { from: 0, to: 0, method: '', table: '', closer: '', opener: '', sort: 'kapanis' };
let tab = 'kapanan'; let selId = null;
export const sigOf = (t) => JSON.stringify([(t.lines || []).map((l) => [l.lid, l.qty, l.priceKurus]), (t.payments || []).length, t.discountKurus || 0]);
const paidOf = (t) => t.payments.reduce((a, p) => a + p.amountKurus, 0);
const methodsOf = (t) => [...new Set(t.payments.map((p) => p.methodName.split(' – ')[0]))];
const csv = (rows) => '﻿' + rows.map((r) => r.map((x) => `"${String(x == null ? '' : x).replace(/"/g, '""')}"`).join(';')).join('\n');

function closedList() {
  const d = getData();
  let l = d.tickets.filter((t) => t.status === 'closed' && (t.closedAt || t.openedAt) >= f.from && (t.closedAt || t.openedAt) < f.to);
  if (f.method) l = l.filter((t) => t.payments.some((p) => p.methodName.split(' – ')[0] === f.method));
  if (f.table) l = l.filter((t) => t.name === f.table);
  if (f.closer) l = l.filter((t) => (t.closedBy || '') === f.closer);
  if (f.opener) l = l.filter((t) => (t.staff || '') === f.opener);
  const key = { kapanis: (t) => t.closedAt || 0, acilis: (t) => t.openedAt || 0, tutar: (t) => paidOf(t) }[f.sort];
  return l.sort((a, b) => key(b) - key(a));
}
export function showCancels(from, to, which = 'iptal') { f.from = from; f.to = to; f.closer = ''; f.table = ''; tab = which; go('#/settings/kapanan'); }
function deleteList() {
  return allDeletes(getData()).filter((c) => c.at >= f.from && c.at < f.to && (!f.closer || c.staff === f.closer) && (!f.table || c.ticketName === f.table)).sort((a, b) => b.at - a.at);
}
function cancelList() {
  return realCancels(getData()).filter((c) => c.at >= f.from && c.at < f.to && (!f.closer || c.staff === f.closer) && (!f.table || c.ticketName === f.table)).sort((a, b) => b.at - a.at);
}

export function renderClosed() {
  if (!f.from) { const b0 = bizDay(Date.now()); f.from = b0.start; f.to = b0.end; }
  const d = getData(); const out = h('div'); const sel = (opts, cur, on, ph) => h('select', { class: 'inp', onchange: (e) => on(e.target.value) }, h('option', { value: '' }, ph), ...opts.map((o) => h('option', { value: o, selected: o === cur }, o)));
  const names = [...new Set([...d.tickets.map((t) => t.staff), ...d.tickets.map((t) => t.closedBy), ...(d.cancels || []).map((c) => c.staff)].filter(Boolean))];
  const tables = [...new Set(d.tickets.filter((t) => t.status === 'closed').map((t) => t.name))].sort();
  const methods = [...new Set(d.tickets.flatMap((t) => t.payments.map((p) => p.methodName.split(' – ')[0])))].sort();
  const dt = (key) => h('input', { class: 'inp', type: 'datetime-local', value: toLocal(f[key]), onchange: (e) => { const v = new Date(e.target.value).getTime(); if (Number.isFinite(v)) f[key] = v; } });
  const L = (t, el) => h('label', { class: 'field' }, h('span', null, t), el);
  const shift = (days) => { const cur = bizDay(f.from); const L = shiftLabel(cur.label, days); const n = bizDayOfLabel(L); f.from = n.start; f.to = n.end; draw(); form(); };
  const formBox = h('div', { class: 'card' });
  function form() {
    formBox.replaceChildren(h('div', { class: 'two' }, L('Başlangıç', dt('from')), L('Bitiş', dt('to'))),
      h('div', { class: 'two' }, L('Ödeme Yöntemi', sel(methods, f.method, (v) => { f.method = v; }, 'Tümü')), L('Masa Adı', sel(tables, f.table, (v) => { f.table = v; }, 'Tümü'))),
      h('div', { class: 'two' }, L('Hesabı Kapatan Kullanıcı', sel(names, f.closer, (v) => { f.closer = v; }, 'Tümü')), L('Hesabı Açan Kullanıcı', sel(names, f.opener, (v) => { f.opener = v; }, 'Tümü'))),
      L('Sıralama', h('select', { class: 'inp', onchange: (e) => { f.sort = e.target.value; } }, [['kapanis', 'Kapanış tarihine göre'], ['acilis', 'Açılış tarihine göre'], ['tutar', 'Tutara göre']].map(([v, t]) => h('option', { value: v, selected: f.sort === v }, t)))),
      h('div', { class: 'tools' }, h('button', { class: 'btn', onclick: () => shift(-1) }, '‹ Önceki Gün'), h('button', { class: 'btn primary', style: { flex: 1 }, onclick: draw }, '🔍 Ara'), h('button', { class: 'btn', onclick: () => shift(1) }, 'Sonraki Gün ›')));
  }
  const tabs = h('div', { class: 'tabs' });
  function draw() {
    tabs.replaceChildren(...[['kapanan', 'Kapanan Hesaplar'], ['iptal', 'İptaller'], ...(can('ust') ? [['silinen', 'Silinenler']] : [])].map(([k, t]) => h('button', { class: 'tab' + (tab === k ? ' on' : ''), onclick: () => { tab = k; draw(); } }, t + (k === 'iptal' ? ` (${cancelList().length})` : k === 'silinen' ? ` (${deleteList().length})` : ` (${closedList().length})`))));
    if (tab === 'silinen' && !can('ust')) tab = 'kapanan';
    out.replaceChildren(tab === 'kapanan' ? closedView() : tab === 'silinen' ? cancelView(deleteList(), true) : cancelView(cancelList(), false));
  }
  function closedView() {
    const l = closedList(); const tot = l.reduce((a, t) => a + paidOf(t), 0);
    const byM = new Map(); l.forEach((t) => t.payments.forEach((p) => { const m = p.methodName.split(' – ')[0]; byM.set(m, (byM.get(m) || 0) + p.amountKurus); }));
    const left = h('div', null,
      h('div', { class: 'card' }, h('div', { class: 'kv big' }, h('span', null, `Rapor · ${l.length} hesap`), h('span', null, tl(tot))), ...[...byM].map(([m, v]) => h('div', { class: 'kv' }, h('span', null, m), h('span', null, tl(v))))),
      l.length ? l.slice(0, 300).map((t) => h('div', { class: 'card cl-card' + (selId === t.id ? ' sel' : ''), onclick: () => { selId = t.id; draw(); } },
        h('div', { style: { display: 'flex', justifyContent: 'space-between' } }, h('b', null, `(${t.no}) ${t.name}`), h('b', { style: { color: 'var(--or2,#C8841B)' } }, tl(paidOf(t)))),
        h('div', { class: 'hint' }, `Açılış: ${dateText(t.openedAt)} ${timeText(t.openedAt)}${t.staff ? ' · ' + t.staff : ''}`),
        h('div', { class: 'hint' }, `Kapanış: ${dateText(t.closedAt || t.openedAt)} ${timeText(t.closedAt || t.openedAt)}${t.closedBy ? ' · ' + t.closedBy : ''}`),
        h('div', { class: 'tools' }, ...t.payments.map((p) => h('span', { class: 'tag' }, `${p.methodName.split(' – ')[0]} (${tl(p.amountKurus)})`)))))
        : h('div', { class: 'hint' }, 'Bu aralıkta kapanan hesap yok.'),
      h('button', { class: 'btn', style: { width: '100%' }, onclick: () => saveTextFile('kapanan-hesaplar.csv', csv([['No', 'Hesap', 'Açılış', 'Kapanış', 'Açan', 'Kapatan', 'Ödeme', 'Tutar (₺)'], ...l.map((t) => [t.no, t.name, dateText(t.openedAt) + ' ' + timeText(t.openedAt), dateText(t.closedAt) + ' ' + timeText(t.closedAt), t.staff || '', t.closedBy || '', methodsOf(t).join(', '), (paidOf(t) / 100).toFixed(2)])])) }, '⬇ İndir (CSV)'));
    const sel = selId && getData().tickets.find((t) => t.id === selId && t.status === 'closed');
    return h('div', { class: 'cl-grid' }, left, sel ? detail(sel) : h('div', { class: 'card hint cl-empty' }, 'Detayını görmek için soldaki bir hesaba dokunun.'));
  }
  function detail(t) {
    const d = getData(); const imgOf = (id) => { const it = d.items.find((i) => i.id === id); return it && it.image; };
    const lineTot = (x) => x.qty * (x.priceKurus + (x.extraKurus || 0));
    const box = (ic, lab, val) => h('div', { class: 'cl-box' }, h('small', null, ic + ' ' + lab), h('div', null, val));
    return h('div', { class: 'card cl-detail' },
      h('div', { class: 'cl-dh' }, h('b', null, `🕒 Hesap Dökümü (${t.no})`), h('span', { class: 'tag' }, String(t.id).slice(0, 36))),
      h('h2', { style: { margin: '10px 0' } }, t.name),
      h('div', { class: 'cl-boxes' }, box('📍', 'MASA', t.name), box('🕒', 'AÇILIŞ - KAPANIŞ', `${dateText(t.openedAt)} ${timeText(t.openedAt)} - ${dateText(t.closedAt || t.openedAt)} ${timeText(t.closedAt || t.openedAt)}`), box('👤', 'KAPATAN', t.closedBy || t.staff || '—')),
      (t.moves && t.moves.length) ? h('div', { class: 'cl-box', style: { margin: '8px 0' } }, h('small', null, '↪ MASA TAŞIMA'), ...t.moves.map((v) => h('div', null, `${v.from} → ${v.to} · ${timeText(v.at)}${v.by ? ' · ' + v.by : ''}`))) : null,
      h('small', { class: 'cl-sec' }, 'SİPARİŞLER VE ÖDEMELER'),
      h('div', { class: 'cl-tbl' },
        h('div', { class: 'cl-th' }, h('span', null, 'SİPARİŞLER'), h('span', null, 'FİYAT')),
        ...t.lines.map((x) => h('div', { class: 'cl-row' }, imgOf(x.itemId) ? h('img', { src: imgOf(x.itemId), alt: '' }) : null,
          h('div', { style: { flex: 1 } }, h('div', null, `${x.qty}x ${x.name}`), (x.options || []).length ? h('small', null, x.options.map((o) => o.choice || o.name).filter(Boolean).join(', ')) : null, x.note ? h('small', { style: { display: 'block' } }, x.note) : null), h('b', null, tl(lineTot(x))))),
        t.discountKurus ? h('div', { class: 'cl-row' }, h('div', { style: { flex: 1 } }, 'İndirim'), h('b', null, '−' + tl(t.discountKurus))) : null,
        h('div', { class: 'cl-th' }, h('span', null, 'ÖDEMELER'), h('span', null, 'FİYAT')),
        ...t.payments.map((p) => h('div', { class: 'cl-row' }, h('div', { style: { flex: 1 } }, h('div', null, p.methodName), h('small', null, `${p.at ? dateText(p.at) + ' ' + timeText(p.at) : ''}${p.reason ? ' · ' + p.reason : ''}`)), h('b', null, tl(p.amountKurus)))),
        h('div', { class: 'cl-total' }, h('span', null, 'Toplam:'), h('b', null, tl(paidOf(t))))),
      h('div', { class: 'tools', style: { marginTop: '12px' } },
        h('button', { class: 'btn', style: { background: '#2b3544', color: '#fff' }, onclick: () => askPrint(t) }, '🖨 Yazdır'),
        can2('kapanan_sil') ? h('button', { class: 'btn danger', onclick: () => delTicket(t) }, '🗑 Sil') : null,
        can2('kapanan_duzenle') ? h('button', { class: 'btn primary', style: { flex: 1 }, onclick: () => reopen(t) }, '↻ Geri Aç') : null));
  }
  function reopen(t) {
    // Soru sormaz. Geri açılan hesabın adına (1), (2)… eklenir (açık/kapalı tüm hesaplar sayılır); Üst Düzey Yönetici'ye bildirim fiyat değişince gider.
    const x = getData(); const base = t.name.replace(/\s*\(\d+\)$/, '');
    const re = new RegExp('^' + base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\((\\d+)\\)$');
    let n = 0; x.tickets.forEach((k) => { const m = re.exec(k.name); if (m) n = Math.max(n, +m[1]); }); n++;
    const newName = `${base} (${n})`; const oldName = t.name;
    mutate((z) => { const k = z.tickets.find((q) => q.id === t.id); k.reopenBackup = { payments: JSON.parse(JSON.stringify(k.payments || [])), name: oldName, closedAt: k.closedAt, closedBy: k.closedBy }; delete k.reopenTouched; k.status = 'open'; k.payments = []; k.name = newName; k.reopenSnap = ticketTotal(k); k.reopenedFrom = oldName; k.reopenedAt = Date.now(); delete k.closedAt; delete k.closedBy; k.reopenSig = sigOf(k); });
    logAct('Kapanan hesap geri açıldı', `${oldName} → ${newName}`);
    selId = null; toast(`"${newName}" geri açıldı. 10 saniye içinde işlem yapmazsanız eski haliyle kapanır.`); go('#/tables');
  }
  async function delTicket(t) {
    if (!(await confirmBox('Bu hesap tamamen silinsin mi? Geri alınamaz.', { danger: true, okText: 'Sil' }))) return;
    const reason = await cancelReason('Kapanan hesap (silme)'); if (reason === null) return;
    recordDelete({ ticket: t, amountKurus: ticketTotal(t), reason });
    mutate((z) => { if (z.cloudMeta && z.cloudMeta[t.id]) z.cloudMeta[t.id].cancelReason = reason; z.tickets = z.tickets.filter((q) => q.id !== t.id); });
    selId = null; draw();
  }
  function cancelView(l, del) {
    const tot = l.reduce((a, c) => a + (c.amountKurus || 0), 0);
    return h('div', null,
      h('div', { class: 'card' }, h('div', { class: 'kv big' }, h('span', null, `${del ? 'Silinenler' : 'İptaller'} · ${l.length} kayıt`), h('span', { style: { color: '#B3382C' } }, tl(tot)))),
      l.length ? l.slice(0, 300).map((c) => h('div', { class: 'card' },
        h('div', { style: { display: 'flex', justifyContent: 'space-between' } }, h('b', null, `${c.ticketNo ? '(' + c.ticketNo + ') ' : ''}${c.ticketName || '—'}`), h('b', { style: { color: '#B3382C' } }, c.amountKurus ? tl(c.amountKurus) : '')),
        h('div', null, del ? 'Kapanan hesap silindi' : c.what), h('div', { class: 'hint' }, `${dateText(c.at)} ${timeText(c.at)} · ${c.staff || '—'}`),
        (c.snap && c.snap.lines && c.snap.lines.length) ? h('div', { class: 'hint', style: { textAlign: 'left' } }, 'Hesapta: ' + c.snap.lines.map((x) => `${x.qty}× ${x.name}`).join(', ') + ` · hesap tutarı ${tl(c.snap.total)}` + (c.snap.paid ? ` · ödenen ${tl(c.snap.paid)}` : '') + (c.snap.opener ? ` · açan ${c.snap.opener}` : '')) : null,
        c.reason ? h('div', { class: 'tag' }, 'Sebep: ' + c.reason) : h('div', { class: 'hint' }, 'Sebep girilmemiş')))
        : h('div', { class: 'hint' }, del ? 'Bu aralıkta silinen hesap yok.' : 'Bu aralıkta iptal yok. (İptal açıklaması Ayarlar › Genel › iptal açıklaması ayarına göre yazılır.)'),
      h('button', { class: 'btn', style: { width: '100%' }, onclick: () => saveTextFile(del ? 'silinenler.csv' : 'iptaller.csv', csv([['Tarih', 'Kullanıcı', 'Hesap', 'İşlem', 'Tutar (₺)', 'Sebep'], ...l.map((c) => [dateText(c.at) + ' ' + timeText(c.at), c.staff, c.ticketName, del ? 'Silindi' : c.what, ((c.amountKurus || 0) / 100).toFixed(2), c.reason || ''])])) }, '⬇ İndir (CSV)'));
  }
  form(); draw();
  return [h('p', { class: 'lead' }, 'Kapanan hesapları tarih, ödeme yöntemi, masa ve kullanıcıya göre sorgulayın. İptaller ayrı sekmededir.'), formBox, tabs, out];
}
