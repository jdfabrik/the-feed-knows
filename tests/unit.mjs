// Unit checks for scoring with a fixed event log. Run: node tests/unit.mjs
import assert from 'node:assert/strict';
import { buildProfile, reelScore } from '../js/profile.js';
import { reelFeatures } from '../js/features.js';

const reels = [
  { id: 'a1', topic: 'food', subtopic: 'street food', format: 'tutorial', tone: 'informative', length_s: 20, title: 'A1' },
  { id: 'a2', topic: 'food', subtopic: 'baking', format: 'tutorial', tone: 'calm', length_s: 20, title: 'A2' },
  { id: 'b1', topic: 'sports', subtopic: 'football', format: 'montage', tone: 'hype', length_s: 20, title: 'B1' },
  { id: 'b2', topic: 'sports', subtopic: 'basketball', format: 'montage', tone: 'hype', length_s: 20, title: 'B2' },
  { id: 'c1', topic: 'tech', subtopic: 'gadgets', format: 'talking head', tone: 'informative', length_s: 20, title: 'C1' },
];
let t = 0;
const view = (id, dwell, { play = false, after = 0, ready = true } = {}) => [
  { t: t++, type: 'exposure_start', reel: id },
  { t: t++, type: ready ? 'embed_ready' : 'embed_failed', reel: id },
  ...(play ? [{ t: t++, type: 'play_intent', reel: id }] : []),
  { t: t++, type: 'exposure_end', reel: id, dwell_ms: dwell, raw_ms: dwell, play, dwell_after_play_ms: after },
];
const events = [
  ...view('a1', 21000, { play: true, after: 20000 }), { t: t++, type: 'like', reel: 'a1' },
  ...view('b1', 800),
  ...view('a2', 15000, { play: true, after: 14000 }), { t: t++, type: 'save', reel: 'a2' },
  ...view('b2', 900),
  ...view('c1', 30000, { ready: false }),  // long dwell on a broken embed must not count
];

const f = reelFeatures(events, reels);
assert.equal(f.c1.usable, false, 'failed embed is not usable');
assert.equal(reelScore(f.c1), null, 'failed embed has no score');
assert.equal(f.b1.fast_skip, true, 'sub-1.5s view is a fast skip');
assert.ok(reelScore(f.b1).points < 0, 'fast skip scores negative');
assert.equal(reelScore(f.a1).points, 25 + 10 + 20, 'like + play + full completion = 55');

const P = buildProfile(events, reels);
assert.equal(P.top3[0], 'food', 'food ranks first');
assert.ok(P.dims.topic.find(x => x.key === 'tech').n === 0, 'tech has no counted reels');
assert.equal(P.session.failed, 1);
assert.ok(P.lockedAt >= 1 && P.lockedAt <= 5, 'lockedAt within session');
assert.ok(P.influence.length >= 2 && P.influence[0].moved > 0, 'influence computed for explicit actions');
for (const k of ['age', 'gender', 'location', 'politics', 'religion', 'health']) assert.ok(!JSON.stringify(P.description).toLowerCase().includes(k), `no ${k} inference`);

// Undo like/save → food drops
const undone = buildProfile(events, reels, { a1: { liked: false }, a2: { saved: false } });
const foodBefore = P.dims.topic.find(x => x.key === 'food').shrunk;
const foodAfter = undone.dims.topic.find(x => x.key === 'food').shrunk;
assert.ok(foodAfter < foodBefore, 'undoing like and save lowers food score');

// Dwell without a play tap counts half
const g = reelFeatures([...view('a1', 20000)], reels);
assert.equal(reelScore(g.a1).points, 10, 'full-length dwell, no tap = 10 (half weight)');

// Next-feed preview has 8 slots each side
assert.equal(P.nextFeed.on.length, 8); assert.equal(P.nextFeed.off.length, 8);
console.log('unit: all checks passed');
