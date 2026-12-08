// profile.js — pure scoring and inference. Content interests only: never demographics or sensitive traits.
import { reelFeatures, sessionFeatures } from './features.js';

export const TOPICS = [
  { key: 'sports', label: 'Sports', color: '#ff6b3d' },
  { key: 'comedy', label: 'Comedy', color: '#ffc53d' },
  { key: 'food', label: 'Food', color: '#e85d75' },
  { key: 'animals', label: 'Animals', color: '#7bd389' },
  { key: 'tech', label: 'Tech', color: '#4dabf7' },
  { key: 'travel', label: 'Travel', color: '#38d9c9' },
  { key: 'fitness', label: 'Fitness', color: '#b197fc' },
  { key: 'music', label: 'Music', color: '#f783ac' },
  { key: 'satisfying', label: 'Satisfying & surprising', color: '#ffd8a8' },
];
export const topicLabel = k => TOPICS.find(t => t.key === k)?.label || k;

// Demo weights, in points. Plain-English versions are shown in the UI.
export const WEIGHTS = {
  like: 25, save: 30, share: 30, play: 10, completion: 20, dwell_only: 10,
  revisit: 15, caption: 5, creator: 8, source: 3, fast_skip: -15, not_interested: -40,
};
export const WEIGHT_TEXT = [
  ['Save', '+30', 'Saving is the strongest "I want this again" signal.'],
  ['Share', '+30', 'Sending something to someone else is a strong endorsement.'],
  ['Like', '+25', 'Explicit, but cheap to give.'],
  ['Opened the video', '+10', 'Tapped into the player, or opened the reel on Instagram.'],
  ['Watched after opening', 'up to +20', 'Estimated: time on screen after the tap, or time away on Instagram, divided by the clip length.'],
  ['On screen without a tap', 'up to +10', 'Half weight: a long look can mean curiosity, confusion, or that you looked away.'],
  ['Came back to it', '+15', 'Scrolling back to a reel you already passed.'],
  ['Opened caption / creator / source', '+5 / +8 / +3', 'Small curiosity signals.'],
  ['Fast skip (under 1.5s)', '−15', 'Swiped away before it could register.'],
  ['Not interested', '−40', 'The clearest negative signal you can give.'],
];

export function reelScore(x) {
  if (!x || !x.usable) return null;
  const parts = [];
  const add = (label, pts) => { if (pts) parts.push({ label, pts: Math.round(pts * 10) / 10 }); };
  if (x.liked) add('liked', WEIGHTS.like);
  if (x.saved) add('saved', WEIGHTS.save);
  if (x.shared) add('shared', WEIGHTS.share);
  if (x.play) { add('opened the video', WEIGHTS.play); add(`watched ~${Math.round(x.completion * 100)}% (est.)`, x.completion * WEIGHTS.completion); }
  else add(`on screen ${(x.dwell_ms / 1000).toFixed(1)}s (no tap, half weight)`, Math.min(1, x.dwell_ratio) * WEIGHTS.dwell_only);
  if (x.revisits > 0) add('came back to it', WEIGHTS.revisit);
  if (x.caption) add('opened caption', WEIGHTS.caption);
  if (x.creator) add('checked creator', WEIGHTS.creator);
  if (x.source) add('opened source', WEIGHTS.source);
  if (x.fast_skip) add('fast skip', WEIGHTS.fast_skip);
  if (x.not_interested) add('not interested', WEIGHTS.not_interested);
  const points = Math.max(-50, Math.min(100, parts.reduce((s, p) => s + p.pts, 0)));
  return { points, parts };
}

function rng(seed) { // mulberry32 — deterministic bootstrap so results are reproducible
  return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
}
function bootstrap(vals, prior, k, iters = 400) {
  if (!vals.length) return [prior, prior];
  const r = rng(vals.length * 7919 + Math.round(vals[0] * 13)), out = [];
  for (let i = 0; i < iters; i++) {
    let s = 0; for (let j = 0; j < vals.length; j++) s += vals[(r() * vals.length) | 0];
    out.push((s + k * prior) / (vals.length + k));
  }
  out.sort((a, b) => a - b);
  return [out[Math.floor(iters * 0.1)], out[Math.floor(iters * 0.9)]];
}

export function aggregate(feats, reels, scores, dim) {
  const K = 1; // shrink small samples toward the overall mean
  const usable = reels.filter(r => scores[r.id]);
  const all = usable.map(r => scores[r.id].points);
  const prior = all.length ? all.reduce((s, v) => s + v, 0) / all.length : 0;
  const groups = {};
  for (const r of reels) {
    const g = (groups[r[dim]] ||= { key: r[dim], reels: [], vals: [], shown: 0, failed: 0 });
    if (feats[r.id].seen) g.shown++;
    if (feats[r.id].failed) g.failed++;
    if (scores[r.id]) { g.reels.push(r); g.vals.push(scores[r.id].points); }
  }
  return Object.values(groups).map(g => {
    const n = g.vals.length, sum = g.vals.reduce((s, v) => s + v, 0);
    const mean = n ? sum / n : null;
    const shrunk = (sum + K * prior) / (n + K);
    const [lo, hi] = bootstrap(g.vals, prior, K);
    const explicitN = g.reels.filter(r => feats[r.id].explicit || feats[r.id].play).length;
    const width = hi - lo;
    const conf = n >= 3 && width <= 30 && explicitN >= 1 ? 'High' : n >= 2 && width <= 55 ? 'Medium' : 'Low';
    const evidence = g.reels.map(r => ({ reel: r, ...scores[r.id] }))
      .sort((a, b) => Math.abs(b.points) - Math.abs(a.points)).slice(0, 3);
    return { key: g.key, n, shown: g.shown, failed: g.failed, mean, shrunk, lo, hi, conf, explicitN,
      dwellOnly: n > 0 && explicitN === 0, evidence };
  }).sort((a, b) => b.shrunk - a.shrunk);
}

export function shares(items, temp = 15) { // softmax → "share of your profile"
  const m = Math.max(...items.map(i => i.shrunk));
  const ex = items.map(i => Math.exp((i.shrunk - m) / temp));
  const s = ex.reduce((a, b) => a + b, 0);
  return Object.fromEntries(items.map((i, j) => [i.key, ex[j] / s]));
}
const tvd = (p, q) => 0.5 * Object.keys(p).reduce((s, k) => s + Math.abs(p[k] - (q[k] || 0)), 0);

function core(events, reels, overrides) {
  const feats = reelFeatures(events, reels, overrides);
  const scores = Object.fromEntries(reels.map(r => [r.id, reelScore(feats[r.id])]));
  const topic = aggregate(feats, reels, scores, 'topic');
  return { feats, scores, topic, share: shares(topic) };
}

export function liveShare(events, reels) {
  const c = core(events, reels, {});
  return { share: c.share, topic: c.topic };
}

const ARCHETYPES = {
  tutorial: ['The Skill Collector', 'You stop for things you could learn or try.'],
  montage: ['The Highlight Chaser', 'You like peak moments, cut tight.'],
  skit: ['The Laugh Seeker', 'Setups and punchlines hold you.'],
  pov: ['The Immersive Viewer', 'You like seeing it through someone else’s eyes.'],
  'talking head': ['The Explainer Fan', 'A person telling you something interesting works on you.'],
  asmr: ['The Calm Scroller', 'Slow, tactile, satisfying clips keep you.'],
  performance: ['The Front-Row Fan', 'You watch people who are great at something do it live.'],
  reaction: ['The Moment Witness', 'Real, unscripted reactions grab you.'],
};

export function buildProfile(events, reels, overrides = {}) {
  const { feats, scores, topic, share } = core(events, reels, overrides);
  const session = sessionFeatures(events, reels, feats);
  const dims = {
    topic,
    subtopic: aggregate(feats, reels, scores, 'subtopic'),
    format: aggregate(feats, reels, scores, 'format'),
    tone: aggregate(feats, reels, scores, 'tone'),
  };
  const top3 = topic.filter(t => t.n > 0).slice(0, 3).map(t => t.key);

  // Convergence: replay the log one exposure at a time; when did the top 3 stop changing?
  const ends = events.map((e, i) => e.type === 'exposure_end' ? i : -1).filter(i => i >= 0);
  const timeline = [];
  for (let k = 1; k <= ends.length; k++) {
    const prefix = events.slice(0, ends[k - 1] + 1);
    const c = core(prefix, reels, overrides);
    timeline.push({ k, top3: c.topic.filter(t => t.n > 0).slice(0, 3).map(t => t.key), share: c.share });
  }
  const sameSet = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  let lockedAt = null;
  for (let i = timeline.length - 1; i >= 0; i--) { if (sameSet(timeline[i].top3, top3)) lockedAt = timeline[i].k; else break; }

  // Influence: drop one action at a time, measure how much of the profile moves.
  const influence = [];
  for (const r of reels) {
    const x = feats[r.id];
    if (!x.usable) continue;
    for (const [flag, label] of [['liked', 'like'], ['saved', 'save'], ['shared', 'share'], ['not_interested', 'not interested'], ['play', 'video open']]) {
      if (!x[flag]) continue;
      const ov = { ...overrides, [r.id]: { ...(overrides[r.id] || {}), [flag]: false } };
      const c = core(events, reels, ov);
      influence.push({ reel: r, action: label, flag, moved: tvd(share, c.share),
        newTop: c.topic[0]?.key, oldTop: topic[0]?.key });
    }
  }
  influence.sort((a, b) => b.moved - a.moved);

  const fmt = dims.format.find(f => f.n > 0);
  const archetype = ARCHETYPES[fmt?.key] || ['The Open Scroller', 'No single format pulled you in more than the rest.'];

  return { feats, scores, session, dims, share, top3, timeline, lockedAt, influence, archetype,
    description: describe(dims, session, share), nextFeed: nextFeed(dims, share, reels) };
}

function describe(dims, s, share) {
  const t = dims.topic.filter(x => x.n > 0);
  if (!t.length) return 'Not enough playable reels were watched to say anything yet.';
  const [a, b] = t;
  const low = [...t].reverse().find(x => x.mean !== null && x.mean < 5);
  const fmt = dims.format.find(x => x.n > 0), tone = dims.tone.find(x => x.n > 0);
  const sub = dims.subtopic.find(x => x.n > 0);
  const out = [];
  out.push(`Based on this session, you seem most drawn to ${topicLabel(a.key).toLowerCase()}` +
    (b ? ` and ${topicLabel(b.key).toLowerCase()}` : '') +
    ` — together about ${Math.round(((share[a.key] || 0) + (b ? share[b.key] || 0 : 0)) * 100)}% of the profile.`);
  if (fmt && tone) out.push(`Format-wise, ${fmt.key} clips with a ${tone.key} tone held your attention best; ${sub ? `"${sub.key}" was the single strongest niche.` : ''}`);
  if (low) out.push(`${topicLabel(low.key)} mostly got swiped past, so a feed tuned to you would show less of it.`);
  if (s.trend > 0.25) out.push('Your attention grew as the session went on — you warmed up.');
  else if (s.trend < -0.25) out.push('Your attention faded in the second half, which can mean fatigue as much as taste.');
  if (t[0].conf === 'Low') out.push('Confidence is low: these are guesses from very little evidence.');
  return out.join(' ');
}

function nextFeed(dims, share, reels) {
  // 8 slots. "On": draw by profile share, keep 1 exploration slot. "Off": rotate evenly through topics.
  const subsBy = {};
  for (const r of reels) (subsBy[r.topic] ||= new Set()).add(r.subtopic);
  const subRank = Object.fromEntries(dims.subtopic.map((s, i) => [s.key, i]));
  const pickSub = (topic, i) => [...(subsBy[topic] || [])].sort((a, b) => (subRank[a] ?? 99) - (subRank[b] ?? 99))[i % Math.max(1, subsBy[topic]?.size || 1)];
  const ranked = dims.topic.map(t => t.key);
  const alloc = {}; let left = 7;
  ranked.forEach(k => { alloc[k] = Math.floor((share[k] || 0) * 7); left -= alloc[k]; });
  for (let i = 0; left > 0; i = (i + 1) % ranked.length) { alloc[ranked[i]]++; left--; }
  const on = [];
  ranked.forEach(k => { for (let i = 0; i < alloc[k]; i++) on.push({ topic: k, sub: pickSub(k, i),
    why: `${Math.round((share[k] || 0) * 100)}% of your profile` }); });
  const explore = [...ranked].reverse().find(k => !alloc[k]) || ranked[ranked.length - 1];
  on.push({ topic: explore, sub: pickSub(explore, 0), why: 'exploration slot — testing if it was wrong about you', explore: true });
  const off = TOPICS.slice(0, 8).map((t, i) => ({ topic: t.key, sub: pickSub(t.key, i), why: 'same for everyone: even rotation' }));
  return { on, off };
}
