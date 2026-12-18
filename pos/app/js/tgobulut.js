// Trendyol Go – bulut köprüsü (kasa tarafı). Bulut (Cloud Function) siparişleri kasa kapalıyken bile çeker, otomatik kabul eder ve
// herkese bildirim gönderir. Kasa açıkken burada o siparişler sırayla (eskiden yeniye) POS'a alınır ve yazıcıya basılır.
import { isNative, tgoGet, tgoSet } from './native.js';
import { cloudOn, cloudQuery, cloudCommit, cloudFn, cloudStaffInfo } from './cloud.js';
import { S } from './store.js';
import { toast } from './ui.js';
import { playSound } from './sound.js';

let busy = false; let modeAt = 0; let bulut = false;
const ROLES = ['owner', 'admin', 'manager', 'cashier'];

// Bulut çekme sağlıklı mı? (açık + son tur 5 dk içinde başarılı) — değilse kasadaki yerel çekme devreye girer.
async function syncMode() {
  if (Date.now() - modeAt < 60000) return; modeAt = Date.now();
  const c = await cloudFn('tgoAyarGetir', {}).catch(() => null); if (!c || !c.exists) { bulut = false; } else {
    const taze = c.bulutOk === true && c.bulutAt && Date.now() - c.bulutAt < 5 * 60000;
    bulut = !!(c.bulutAktif && c.enabled && taze);
  }
  const cur = await tgoGet().catch(() => null); if (cur && !!cur.bulut !== bulut) await tgoSet({ bulut }).catch(() => {});
}

export async function tgoBulutTick() {
  if (!isNative || busy || !cloudOn()) return; const me = cloudStaffInfo(); if (!me || !ROLES.includes(me.role)) return; busy = true;
  try {
    await syncMode();
    const tgo = await import('./tgo.js'); let n = 0;
    // İptaller
    const ip = await cloudQuery('tgoOrders', [['cancelHandled', 'EQUAL', false]]).catch(() => []);
    for (const d of ip) { try { await tgo.handleCancel(d.pkg, true); } catch { /* yok say */ } await cloudCommit([{ type: 'update', path: 'tgoOrders/' + d.id, data: { cancelHandled: true } }]).catch(() => {}); }
    // Yeni siparişler: eskiden yeniye, sırayla yazıcıya
    const list = (await cloudQuery('tgoOrders', [['handled', 'EQUAL', false]]).catch(() => [])).sort((a, b) => String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
    for (const d of list) {
      if (!d.pkg) continue;
      const fresh = await cloudQuery('tgoOrders', [['handled', 'EQUAL', false]]).then((l) => l.some((x) => x.id === d.id)).catch(() => true); // başka kasa aldıysa atla (çift fiş olmasın)
      if (!fresh) continue;
      const id = tgo.ingest(d.pkg, !!d.accepted, d.acceptError || '', { fromCloud: true });
      if (id) n++;
      // Önce "alındı" işaretle (başka kasa tekrar almasın), sonra yazıcıya gönder
      await cloudCommit([{ type: 'update', path: 'tgoOrders/' + d.id, data: { handled: true, handledBy: me.name || me.uid }, time: ['handledAt'] }]).catch(() => {});
      if (id && S().autoKitchen !== false) { try { await (await import('./print.js')).sendKitchen(id); } catch { /* yazıcı hatası: kalan satırlar yeniden denenir */ } }
    }
    if (n) { try { playSound('zil'); } catch { /* yok say */ } toast(n === 1 ? 'Yeni Trendyol siparişi geldi (Paket Servis).' : `${n} Trendyol siparişi alındı ve yazıcıya gönderildi.`); }
  } catch { /* sonraki turda yeniden */ } finally { busy = false; }
}
