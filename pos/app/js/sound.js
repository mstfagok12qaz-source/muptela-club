// Basit sesli uyarılar (WebAudio)
import { S } from './store.js';
let ctx = null;
function tone(freq, start, dur, vol = 0.15) {
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.frequency.value = freq; o.type = 'sine'; g.gain.value = vol;
  o.connect(g); g.connect(ctx.destination);
  o.start(ctx.currentTime + start); g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur); o.stop(ctx.currentTime + start + dur + 0.02);
}
export function playSound(kind) {
  try {
    const mode = S().sound; if (mode === 'yok') return;
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (kind === 'odeme') { tone(880, 0, 0.12); tone(1320, 0.13, 0.2); }
    else if (mode === 'zil') { tone(1046, 0, 0.25); tone(784, 0.28, 0.25); tone(1046, 0.56, 0.35); }
    else { tone(988, 0, 0.15); tone(988, 0.2, 0.15); }
  } catch { /* ses yok say */ }
}
