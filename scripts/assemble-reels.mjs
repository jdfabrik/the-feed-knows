// Builds data/reels.json from hand-picked reels + the embed check results (creator, like count, inline play)
// + durations probed from the embed's <video>. Viral status rule:
//   verified  = like count read from the official embed >= 250,000, OR an article states >= 1M views
//               and the embed's creator matches the article's subject.
//   otherwise = unverified (with whatever evidence exists, stated plainly).
// Usage: node scripts/assemble-reels.mjs <embed-check.json> <fitness-check.json> <durations.json>
import { readFileSync, writeFileSync } from 'node:fs';
const [, , a, b, d] = process.argv;
const checks = Object.fromEntries([...JSON.parse(readFileSync(a)), ...JSON.parse(readFileSync(b))].filter(r => r.shortcode).map(r => [r.shortcode, r]));
const dur = { ...JSON.parse(readFileSync(d)), DTpaUhbCNGb: 21, DXU2SDjAVYe: 22, DJaEEIxzigV: 12, DIuB6XvtKgi: 26, "C5yki1xOOt-": 10, DLvMXQFRmCs: 25 };
const CHECKED = '2026-12-08';

// [shortcode, topic, title, subtopic, format, tone, articleViews(M) | null, articleMatchesCreator]
const PICKS = [
  ['Da_i0YiCbtp', 'sports', 'IShowSpeed meets BTS', 'creator x celebrity', 'pov', 'hype', 300, true],
  ['CH_UwUMgDvF', 'sports', 'Marshawn Lynch mic’d up with Richard Sherman', 'NFL', 'reaction', 'funny', 14, true],
  ['DRn2bv9EtEM', 'sports', 'Soldiers play cricket with snowballs', 'cricket', 'montage', 'funny', 2, true],
  ['DRh6vEXiMdB', 'sports', 'David Beckham is back in India', 'football', 'montage', 'hype', null, true],
  ['DbCO4XJTRPg', 'sports', 'How to become Haaland’s friend', 'football', 'skit', 'funny', null, true],
  ['CaXfPfiATd_', 'comedy', 'Khaby Lame: not all kids are funny', 'silent comedy', 'reaction', 'funny', 273, true],
  ['Cz9k_NLy5fK', 'comedy', 'Dog steals the dress', 'pet chaos', 'skit', 'funny', 310, true],
  ['C2QAZH8oPET', 'comedy', 'Mobile home office', 'office humor', 'skit', 'funny', 300, true],
  ['CxiqZSayZje', 'comedy', '“I am so sorry”', 'couple skit', 'skit', 'funny', 255, true],
  ['DPgcxFQDLaM', 'comedy', 'Dhawan & Chahal Bollywood bit', 'athlete skit', 'skit', 'funny', null, true],
  ['DUlmpOeDOge', 'food', 'Mini croques monsieur perdus', 'snack recipe', 'tutorial', 'calm', null, true],
  ['DT3F5ZNiIST', 'food', 'Three-ingredient speculoos tiramisu', 'dessert recipe', 'tutorial', 'calm', 8.2, true],
  ['DTf2-6njDT0', 'food', 'Star-shaped tartiflette tart', 'savory bake', 'tutorial', 'calm', 10.7, true],
  ['DTpaUhbCNGb', 'food', 'Cheddar rubbed in coffee grounds', 'food hack', 'talking head', 'informative', 7.7, true],
  ['DJaEEIxzigV', 'food', 'Cupcakes baked in bell peppers', 'food hack', 'tutorial', 'funny', 4, true],
  ['CTSfkydKRVi', 'animals', 'Hippo swimming underwater', 'wildlife', 'montage', 'awe', 42.1, true],
  ['DO1u2NKCaPN', 'animals', 'One cat on a mission at the shelter', 'shelter pets', 'pov', 'calm', 1.2, true],
  ['C6bQAK9uAVD', 'animals', 'Patient old dogs, Peach and Kiwi', 'dogs', 'montage', 'calm', 11.2, true],
  ['ChVsuUHpCyq', 'animals', 'Zoo hippos crush pumpkins', 'zoo animals', 'montage', 'funny', null, true],
  ['DOIpDLtjQLO', 'tech', 'Fake iPhone 17 Pro with a flip-out screen (VFX)', 'gadget concepts', 'montage', 'awe', 130, true],
  ['De2uFiTN5h5', 'tech', 'Foldable phone used as a tiny laptop', 'gadgets', 'pov', 'informative', null, true],
  ['DUZsmz6jPiv', 'tech', 'Humanoid robots train with Shaolin monks', 'robots', 'montage', 'awe', null, true],
  ['DejKP3Li7Wi', 'tech', 'Foldable phone rivalry, in one clip', 'gadgets', 'skit', 'informative', null, true],
  ['DLY-5hexMks', 'travel', 'Delayed landing becomes a Ladakh air tour', 'mountains', 'pov', 'awe', null, true],
  ['DKqjE_yyQ_-', 'travel', 'Hotel campaign: it matters where you stay', 'hotels', 'performance', 'calm', null, true],
  ['DJxvk9ayoAe', 'travel', 'A cricket ground hidden in the forest', 'hidden spots', 'montage', 'awe', 37.6, true],
  ['DET1HKeSzH_', 'travel', 'A Ladakh kid teases a tourist', 'people & places', 'pov', 'funny', 20, true],
  ['C5yki1xOOt-', 'fitness', 'Running a 2:56 Boston Marathon', 'running', 'talking head', 'hype', 10, true],
  ['DLvMXQFRmCs', 'fitness', '855 lb squat triple', 'strength', 'performance', 'hype', null, true],
  ['DXU2SDjAVYe', 'fitness', 'Runner celebrates too early', 'running', 'reaction', 'funny', null, true],
  ['DIuB6XvtKgi', 'fitness', 'How to “win” the Boston Marathon start', 'running', 'pov', 'funny', null, true],
  ['Daxsx7lIkhA', 'music', 'Dancing to the trending track', 'dance trend', 'performance', 'hype', null, true],
  ['CuKQBo6IuAW', 'music', 'A cappella with voices as instruments', 'a cappella', 'performance', 'awe', null, true],
  ['CaEZ2OQLafB', 'music', 'Grooving to a news-channel theme', 'dance trend', 'performance', 'funny', 2, true],
  ['DRlyWYHgUIG', 'music', 'The track that started a trend', 'viral tracks', 'performance', 'hype', 40, true],
  ['CelNPW9JWBQ', 'satisfying', 'Schoolboy’s pebble magic trick', 'magic', 'performance', 'awe', 80.7, true],
  ['C32gIJUPA_S', 'satisfying', 'Just one more grape', 'relatable', 'skit', 'funny', 96, true],
  ['C-OWh1CtiKw', 'satisfying', 'Making exactly one popcorn', 'suspense', 'asmr', 'calm', 87, true],
  ['DK8c4cGhXnr', 'satisfying', 'Street performer’s air walk', 'stunts', 'performance', 'awe', null, true],
  ['DG4fpeXRb57', 'satisfying', 'Magician reads your mind', 'magic', 'talking head', 'awe', null, false],
];

const likesOf = t => { const m = (t || '').match(/([\d,]+) likes/); return m ? +m[1].replace(/,/g, '') : null; };
const fmt = n => n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : `${Math.round(n / 1e3)}K`;
// Interleave so the same topic never appears twice in a row.
const byTopic = {};
for (const p of PICKS) (byTopic[p[1]] ||= []).push(p);
const order = ['sports', 'food', 'comedy', 'animals', 'tech', 'satisfying', 'travel', 'music', 'fitness'];
const seq = [];
for (let round = 0; seq.length < PICKS.length; round++) for (const t of order) if (byTopic[t][round]) seq.push(byTopic[t][round]);

const reels = seq.map(([code, topic, title, subtopic, format, tone, views, match], i) => {
  const c = checks[code];
  if (!c || !c.ok) throw new Error(`${code} did not pass the embed check`);
  const creator = '@' + (c.user || '').replace(/Verified$/, '');
  const likes = likesOf(c.text);
  const inline = !/Watch on Instagram/.test(c.text || '');
  const notes = [];
  if (likes) notes.push(`${fmt(likes)} likes shown on the official embed (checked ${CHECKED})`);
  if (views && match) notes.push(`article reports ~${views >= 1 ? views + 'M' : views * 1000 + 'K'} views`);
  if (views && !match) notes.push('linked article describes a different clip; not used');
  if (!match && c.evidence_url) notes.push('original article did not match this post, so it is not cited');
  const verified = (likes && likes >= 250000) || (views && views >= 1 && match);
  return {
    id: 'r' + String(i + 1).padStart(2, '0'), shortcode: code, kind: c.kind, creator, title, topic, subtopic, format, tone,
    length_s: dur[code] || 30, length_known: !!dur[code], plays_inline: inline,
    source_url: `https://www.instagram.com/${c.kind}/${code}/`,
    viral: { status: verified ? 'verified' : 'unverified', evidence_url: match ? c.evidence_url : null,
      evidence_note: notes.join('; ') || 'No independent evidence found', likes_at_check: likes, checked: CHECKED },
  };
});
writeFileSync(new URL('../data/reels.json', import.meta.url), JSON.stringify(reels, null, 1));
const count = k => reels.filter(r => r.topic === k).length;
console.log(reels.length, 'reels;', order.map(k => `${k}:${count(k)}`).join(' '));
console.log('verified:', reels.filter(r => r.viral.status === 'verified').length, '· inline:', reels.filter(r => r.plays_inline).length, '· unknown length:', reels.filter(r => !r.length_known).map(r => r.shortcode).join(','));
