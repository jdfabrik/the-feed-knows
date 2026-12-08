// Generates data/sample-session.json: a scripted, made-up viewer used for the no-tracking demo.
// Persona: into food and animals, likes tutorials, swipes past most sports, tires a little near the end.
import { readFileSync, writeFileSync } from 'node:fs';
const reels = JSON.parse(readFileSync(new URL('../data/reels.json', import.meta.url)));
const taste = { food: 0.9, animals: 0.85, satisfying: 0.6, travel: 0.5, comedy: 0.45, tech: 0.35, music: 0.3, fitness: 0.2, sports: 0.08 };
let seed = 42; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
let t = Date.UTC(2026, 11, 1, 20, 0, 0);
const ev = [{ t, type: 'session_start', n: reels.length }];
let prev = null;
reels.forEach((reel, i) => {
  const p = Math.max(0, Math.min(1, taste[reel.topic] + (reel.format === 'tutorial' ? 0.1 : 0) - i * 0.004 + (r() - 0.5) * 0.2));
  const len = reel.length_s * 1000;
  const gap = prev ? 0 : 0;
  ev.push({ t, type: 'nav', from: prev, to: reel.id, method: 'scroll', gap_ms: prev ? ev.at(-1).t - (ev.findLast(e => e.type === 'nav')?.t ?? t) : 0 });
  ev.push({ t, type: 'exposure_start', reel: reel.id });
  t += 900; ev.push({ t, type: 'embed_ready', reel: reel.id });
  let dwell, play = false, after = 0;
  if (p < 0.25) dwell = 600 + r() * 700;
  else if (p < 0.5) dwell = 2500 + r() * 4000;
  else { play = true; after = len * Math.min(1, p + r() * 0.2); dwell = after + 1500; }
  if (play) ev.push({ t: t + 800, type: 'play_intent', reel: reel.id });
  if (p > 0.75 && r() > 0.3) ev.push({ t: t + dwell * 0.8, type: 'like', reel: reel.id });
  if (p > 0.85 && r() > 0.5) ev.push({ t: t + dwell * 0.9, type: 'save', reel: reel.id });
  if (reel.topic === 'animals' && p > 0.8 && r() > 0.6) ev.push({ t: t + dwell * 0.95, type: 'share', reel: reel.id });
  if (reel.topic === 'sports' && r() > 0.6) ev.push({ t: t + dwell * 0.95, type: 'not_interested', reel: reel.id });
  t += dwell;
  ev.push({ t, type: 'exposure_end', reel: reel.id, dwell_ms: Math.round(dwell), raw_ms: Math.round(dwell + 900), play, dwell_after_play_ms: Math.round(after), embed: 'ready' });
  prev = reel.id;
});
// fix nav gaps to be time between successive navs
let last = null; for (const e of ev) if (e.type === 'nav') { e.gap_ms = last ? e.t - last : 0; last = e.t; }
ev.sort((a, b) => a.t - b.t);
writeFileSync(new URL('../data/sample-session.json', import.meta.url), JSON.stringify({
  label: 'SAMPLE DATA',
  note: 'Persona: likes food and animals, prefers tutorials, swipes past most sports.',
  events: ev,
}, null, 1));
console.log('sample events:', ev.length);
