// Builds data/reels.json from hand-picked reels + the embed check results (creator, like count, inline play)
// + durations probed from the embed's <video>. Viral status rule:
//   verified  = like count read from the official embed >= 250,000, OR an article states >= 1M views
//               and the embed's creator matches the article's subject.
//   otherwise = unverified (with whatever evidence exists, stated plainly).
// Usage: node scripts/assemble-reels.mjs <file.json> ...   (arrays = embed-check results, objects = durations)
import { readFileSync, writeFileSync } from 'node:fs';
// A check file whose name contains 'us-' was run on 2026-12-14; the earlier ones on 2026-12-08.
const files = process.argv.slice(2);
const inputs = files.map(f => JSON.parse(readFileSync(f)));
const checks = Object.fromEntries(inputs.flatMap((x, i) => Array.isArray(x) ? x.map(r => ({ ...r, checked: files[i].includes('us-') ? '2026-12-14' : '2026-12-08' })) : []).filter(r => r.shortcode).map(r => [r.shortcode, r]));
const dur = Object.assign({}, ...inputs.filter(x => !Array.isArray(x)), { DXU2SDjAVYe: 22, DJaEEIxzigV: 12, DIuB6XvtKgi: 26, "C5yki1xOOt-": 10, DLvMXQFRmCs: 25 });

// [shortcode, topic, title, subtopic, format, tone, articleViews(M) | null, articleMatchesCreator]
const PICKS = [
  ['Da_i0YiCbtp', 'sports', 'IShowSpeed meets BTS', 'creator x celebrity', 'pov', 'hype', 300, true],
  ['CH_UwUMgDvF', 'sports', 'Marshawn Lynch mic’d up with Richard Sherman', 'NFL', 'reaction', 'funny', 14, true],
  ['DRbbcTJjoC3', 'sports', 'Three kids, one bottle-flip trick shot', 'trick shots', 'performance', 'hype', null, true],
  ['C9GAp84SPWW', 'sports', 'Pogo-stick stunt, “same old”', 'extreme sports', 'performance', 'hype', null, true],
  ['DbCO4XJTRPg', 'sports', 'How to become Haaland’s friend', 'football', 'skit', 'funny', null, true],
  ['CaXfPfiATd_', 'comedy', 'Khaby Lame: not all kids are funny', 'silent comedy', 'reaction', 'funny', 273, true],
  ['Cz9k_NLy5fK', 'comedy', 'Dog steals the dress', 'pet chaos', 'skit', 'funny', 310, true],
  ['C2QAZH8oPET', 'comedy', 'Mobile home office', 'office humor', 'skit', 'funny', 300, true],
  ['DeQCVZMxttd', 'comedy', 'Druski: what child stars grow up into', 'sketch comedy', 'skit', 'funny', null, true],
  ['DT3TSsygVtu', 'food', 'A baker’s kids narrate his croissant day', 'baking', 'tutorial', 'funny', null, true],
  ['DUa-RahDHkj', 'food', 'Kids narrate a Seahawks croissant', 'baking', 'tutorial', 'hype', null, true],
  ['C8xmKKWP7o1', 'food', 'Spaghetti dinner dumped on the table', 'family dinners', 'pov', 'funny', null, true],
  ['DJaEEIxzigV', 'food', 'Cupcakes baked in bell peppers', 'food hack', 'tutorial', 'funny', 4, true],
  ['CTSfkydKRVi', 'animals', 'Hippo swimming underwater', 'wildlife', 'montage', 'awe', 42.1, true],
  ['DO1u2NKCaPN', 'animals', 'One cat on a mission at the shelter', 'shelter pets', 'pov', 'calm', 1.2, true],
  ['C6bQAK9uAVD', 'animals', 'Patient old dogs, Peach and Kiwi', 'dogs', 'montage', 'calm', 11.2, true],
  ['ChVsuUHpCyq', 'animals', 'Zoo hippos crush pumpkins', 'zoo animals', 'montage', 'funny', null, true],
  ['DVbEJY_jIiL', 'animals', 'A cat with no apologies', 'cats', 'montage', 'funny', null, true],
  ['DOIpDLtjQLO', 'tech', 'Fake iPhone 17 Pro with a flip-out screen (VFX)', 'gadget concepts', 'montage', 'awe', 130, true],
  ['De2uFiTN5h5', 'tech', 'Foldable phone used as a tiny laptop', 'gadgets', 'pov', 'informative', null, true],
  ['DJf0_RmSd-T', 'tech', 'A tiny clip-on camera follows a toddler', 'cameras', 'pov', 'awe', null, true],
  ['CvkWer_gHCf', 'tech', 'An AI-generated sunset', 'AI video', 'montage', 'calm', null, true],
  ['DejKP3Li7Wi', 'tech', 'Foldable phone rivalry, in one clip', 'gadgets', 'skit', 'informative', null, true],
  ['DPRYeiGEb8x', 'travel', 'A Hawaii family trip cut like reality TV', 'family trips', 'montage', 'funny', null, true],
  ['DQzVcPAAWkm', 'travel', 'Delta pilot’s cabin speech calms the plane', 'flying', 'pov', 'calm', null, true],
  ['DP6bmChDQFy', 'travel', 'Intern keeps her sheet mask on through turbulence', 'flying', 'pov', 'funny', 11.1, true],
  ['CzlrL-ZLAXI', 'travel', 'Mom flies solo with the kids, dad across the aisle', 'flying', 'pov', 'funny', 15, true],
  ['C5yki1xOOt-', 'fitness', 'Running a 2:56 Boston Marathon', 'running', 'talking head', 'hype', 10, true],
  ['DLvMXQFRmCs', 'fitness', '855 lb squat triple', 'strength', 'performance', 'hype', null, true],
  ['DXU2SDjAVYe', 'fitness', 'Runner celebrates too early', 'running', 'reaction', 'funny', null, true],
  ['DIuB6XvtKgi', 'fitness', 'How to “win” the Boston Marathon start', 'running', 'pov', 'funny', null, true],
  ['DgfZBTOxG4o', 'music', 'Dad joins a subway “La Bamba” on Thanksgiving', 'sing-along', 'performance', 'hype', 120, true],
  ['DRatqhojDwk', 'music', 'A 4-year-old sings “Pretty Little Baby” with a park pianist', 'piano duets', 'performance', 'calm', null, true],
  ['C_qU9qyo9_M', 'music', 'A 3-year-old sings the Titanic song with a pianist', 'piano duets', 'performance', 'awe', null, true],
  ['C1LhizGIjyO', 'music', 'A 9-year-old plays “Carol of the Bells” on violin', 'violin', 'performance', 'awe', null, true],
  ['DUNGKnBCSdC', 'satisfying', 'Las Vegas fun house: watch for the trap door', 'illusions', 'pov', 'awe', null, true],
  ['DUJEsU3iE5C', 'satisfying', 'The fastest way to tie a tie', 'how-to', 'tutorial', 'informative', null, true],
  ['C7W8C_ZROG2', 'satisfying', 'The party trick nobody can beat', 'party tricks', 'performance', 'funny', 31.2, true],
  ['C-OWh1CtiKw', 'satisfying', 'Making exactly one popcorn', 'suspense', 'asmr', 'calm', 87, true],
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
  if (likes) notes.push(`${fmt(likes)} likes shown on the official embed (checked ${c.checked})`);
  if (views && match) notes.push(`article reports ~${views >= 1 ? views + 'M' : views * 1000 + 'K'} views`);
  if (views && !match) notes.push('linked article describes a different clip; not used');
  if (!match && c.evidence_url) notes.push('original article did not match this post, so it is not cited');
  const verified = (likes && likes >= 250000) || (views && views >= 1 && match);
  return {
    id: 'r' + String(i + 1).padStart(2, '0'), shortcode: code, kind: c.kind, creator, title, topic, subtopic, format, tone,
    length_s: dur[code] || 30, length_known: !!dur[code], plays_inline: inline,
    source_url: `https://www.instagram.com/${c.kind}/${code}/`,
    viral: { status: verified ? 'verified' : 'unverified', evidence_url: match ? c.evidence_url : null,
      evidence_note: notes.join('; ') || 'No independent evidence found', likes_at_check: likes, checked: c.checked },
  };
});
writeFileSync(new URL('../data/reels.json', import.meta.url), JSON.stringify(reels, null, 1));
const count = k => reels.filter(r => r.topic === k).length;
console.log(reels.length, 'reels;', order.map(k => `${k}:${count(k)}`).join(' '));
console.log('verified:', reels.filter(r => r.viral.status === 'verified').length, '· inline:', reels.filter(r => r.plays_inline).length, '· unknown length:', reels.filter(r => !r.length_known).map(r => r.shortcode).join(','));
