// Club yönetim ekranları POS içinde (aynı oturumla, ikinci giriş yok). Club "gömülü mod" (?embed=sekme) ile yalnızca içeriği verir.
import { h } from './util.js';
import { S } from './store.js';

export const CLUB_TABS = {
  sipay: 'Gel-Al / Paket Ayarı', // müşteri takibi, QR tarama, sadakat Club'ta kalır; siparişle ilgili ayar POS'ta
};
const base = () => {
  if (location.pathname.indexOf('/pos') === 0) return location.origin; // Club ile aynı adreste (tek oturum)
  const c = (S().settings && S().settings.cloud) || {}; return c.projectId ? `https://${c.projectId}.web.app` : '';
};
export function renderClubEmbed(tab) {
  const t = 'sipay'; const b = base();
  if (!b) return h('div', { class: 'content' }, h('p', null, 'Club bağlantısı yapılmamış.'));
  return h('div', { class: 'club-embed', style: { height: 'calc(100vh - 64px)', width: '100%' } },
    h('iframe', { src: `${b}/?embed=${t}&v=${Date.now()}`, title: CLUB_TABS[t], style: { border: '0', width: '100%', height: '100%', background: 'transparent' } }));
}
