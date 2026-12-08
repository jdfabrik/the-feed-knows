// analysis.js — renders the reveal: profile, evidence, charts, counterfactuals, signal sources.
import { buildProfile, TOPICS, topicLabel, WEIGHT_TEXT, liveShare } from './profile.js';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const color = k => TOPICS.find(t => t.key === k)?.color || '#888';
const pct = x => `${Math.round(x * 100)}%`;
const secs = ms => ms >= 60000 ? `${(ms / 60000).toFixed(1)} min` : `${(ms / 1000).toFixed(1)}s`;

export function renderReveal(root, opts) {
  const { events, reels, signals, guess, isSample } = opts;
  let overrides = {};
  const openWhy = new Set();

  function draw() {
    const y = window.scrollY;
    const P = buildProfile(events, reels, overrides);
    const S = P.session;
    const ranked = P.dims.topic;
    const hasData = S.usable > 0;
    root.innerHTML = `
      ${isSample ? `<div class="sample-banner">SAMPLE DATA — this profile was generated from a scripted, made-up session, not from you. ${esc(opts.sampleNote || '')}</div>` : ''}
      <div class="hero">
        <div>
          <p class="archetype">${esc(P.archetype[0])}</p>
          <h1 id="reveal-title">What 40 swipes <em>said</em></h1>
          <p class="desc">${esc(P.description)} ${esc(P.archetype[1])}</p>
        </div>
        <div>${radar(ranked, P.share)}<p class="fine center">Attention fingerprint: each axis is a topic's share of the profile.</p></div>
      </div>

      <div class="stats">
        <div class="stat big"><b>${P.lockedAt ? `#${P.lockedAt}` : '—'}</b><span>swipe where your top 3 stopped changing${P.lockedAt ? ` (${Math.round((1 - P.lockedAt / Math.max(1, S.seen)) * 100)}% of the session to spare)` : ''}</span></div>
        <div class="stat"><b>${S.usable}/${reels.length}</b><span>reels counted${S.failed ? ` · ${S.failed} failed to load` : ''}</span></div>
        <div class="stat"><b>${secs(S.total_dwell_ms)}</b><span>attention it could measure</span></div>
        <div class="stat"><b>${pct(S.skip_rate)}</b><span>fast-skipped (&lt;1.5s)</span></div>
        <div class="stat"><b>${S.median_skip_decision_ms ? secs(S.median_skip_decision_ms) : '—'}</b><span>median time to decide to skip</span></div>
        <div class="stat"><b>${S.median_gap_ms ? secs(S.median_gap_ms) : '—'}</b><span>median time per reel</span></div>
        <div class="stat"><b>${S.plays}</b><span>videos opened</span></div>
        <div class="stat"><b>${S.likes} · ${S.saves} · ${S.shares}</b><span>likes · saves · shares</span></div>
      </div>

      ${guessPanel(guess, P.top3)}

      <div class="grid2">
        <div class="panel">
          <h3>Ranked interests</h3>
          <p class="sub">Share of profile, with confidence. Tap "Why?" for the clips and actions behind each one.</p>
          <ol class="rank">${ranked.map(t => rankRow(t, P, openWhy.has(t.key))).join('')}</ol>
        </div>
        <div class="panel">
          <h3>Deeper cuts</h3>
          <p class="sub">Same scoring, sliced by niche, format and tone.</p>
          ${miniList('Niches', P.dims.subtopic)}
          ${miniList('Formats', P.dims.format)}
          ${miniList('Tones', P.dims.tone)}
        </div>
      </div>

      <div class="grid2">
        <div class="panel"><h3>How fast it learned you</h3><p class="sub">The profile replayed one reel at a time. The dashed line is where your final top 3 locked in.</p>${convergence(P)}</div>
        <div class="panel"><h3>Interest by topic</h3><p class="sub">Mean points per reel (bars) with an 80% bootstrap interval (whiskers). Wide whiskers mean thin evidence.</p>${topicBars(ranked)}</div>
      </div>
      <div class="grid2">
        <div class="panel"><h3>Attention across the session</h3><p class="sub">Seconds counted on each reel, in viewing order. ${S.trend ? `Second half vs first: ${S.trend > 0 ? '+' : ''}${Math.round(S.trend * 100)}%.` : ''}</p>${attention(P, reels)}</div>
        <div class="panel"><h3>How long you gave each reel</h3><p class="sub">Time between swipes. A spike on the left is a fast thumb.</p>${histogram(S.gaps)}</div>
      </div>
      <div class="grid2">
        <div class="panel"><h3>Format × tone</h3><p class="sub">Mean points for each combination you saw. Brighter means more engaged.</p>${heatmap(P, reels)}</div>
        <div class="panel"><h3>All 40, at a glance</h3><p class="sub">Every reel in feed order, coloured by what happened.</p>${strip(P, reels)}</div>
      </div>

      <div class="grid2">
        <div class="panel">
          <h3>Your most influential actions</h3>
          <p class="sub">Each action removed one at a time, then the profile recalculated. "Moved" is how much of the topic mix shifted.</p>
          ${P.influence.length ? `<ol class="rank">${P.influence.slice(0, 6).map(x => `<li style="grid-template-columns:26px 1fr auto"><span><span class="name">${esc(x.action)}</span> on ${esc(x.reel.title)}<br><small class="fine">${esc(topicLabel(x.reel.topic))}${x.newTop !== x.oldTop ? ` · without it, #1 becomes ${esc(topicLabel(x.newTop))}` : ''}</small></span><span class="pct">${pct(x.moved)}</span></li>`).join('')}</ol>` : '<p class="fine">No explicit actions or player taps yet, so the profile rests on screen time alone.</p>'}
        </div>
        <div class="panel">
          <h3>What if I undo this like?</h3>
          <p class="sub">Untick any action and everything on this page recalculates.</p>
          ${undoList(P, reels, overrides)}
        </div>
      </div>

      <div class="panel">
        <h3>Your next feed: personalised vs not</h3>
        <p class="sub">8 slots. On the left, slots go out by your profile share, with one exploration slot kept back. On the right is what everyone gets with personalisation off.</p>
        <div class="feedcols">
          <div><b>Personalisation on</b><ol>${P.nextFeed.on.map(s => `<li class="${s.explore ? 'explore' : ''}"><span style="color:${color(s.topic)}">●</span> ${esc(topicLabel(s.topic))}: ${esc(s.sub)}<small>${esc(s.why)}</small></li>`).join('')}</ol></div>
          <div><b>Personalisation off</b><ol>${P.nextFeed.off.map(s => `<li><span style="color:${color(s.topic)}">●</span> ${esc(topicLabel(s.topic))}: ${esc(s.sub)}<small>${esc(s.why)}</small></li>`).join('')}</ol></div>
        </div>
      </div>

      ${!isSample && opts.sampleEvents ? compareSample(P, opts.sampleEvents, reels) : ''}

      <div class="panel wrong">
        <h3>Where it might be wrong</h3>
        <ul>${wrongList(P, reels).map(x => `<li>${x}</li>`).join('')}</ul>
      </div>

      <div class="panel">
        <h3>The signals: what Meta documents vs what this demo does</h3>
        <p class="sub">Meta publishes the kinds of signals and predictions behind Reels ranking, not their weights. Rows are tagged by where they come from.</p>
        <div class="scroll-x">${signalTable(signals)}</div>
        <p class="fine">Sources: ${signals.sources.map(s => `<a href="${esc(s.url)}" target="_blank" rel="noopener">[${esc(s.id)}] ${esc(s.title)}</a>${s.date ? ` (${esc(s.date)})` : ''}`).join(' · ')}</p>
      </div>

      <div class="grid2">
        <div class="panel">
          <h3>How this demo weighs things</h3>
          <table class="sig"><tbody>${WEIGHT_TEXT.map(([a, b, c]) => `<tr><td><b>${esc(a)}</b></td><td style="white-space:nowrap">${esc(b)}</td><td>${esc(c)}</td></tr>`).join('')}</tbody></table>
          <p class="fine">Each reel's points are capped between −50 and 100. Topic scores are shrunk toward your overall average, so a single reel can't dominate. These are demo weights, not Meta's.</p>
        </div>
        <div class="panel">
          <h3>What it deliberately didn't guess</h3>
          <p>Nothing about age, gender, location, ethnicity, religion, politics, health, sexuality, relationships or income. It isn't asked to, and a 40-reel session can't support those claims responsibly. This page only describes <b>content interests</b>.</p>
          <p class="fine">Real platforms also use signals this page can't see: who you follow, DMs and sends, search, comments, time of day, device and connection, your history over months, and what similar accounts watch.</p>
        </div>
      </div>

      <div class="actions-row">
        <button class="btn primary" data-a="restart">Run it again (tracked)</button>
        <button class="btn" data-a="download">Copy my session data (JSON)</button>
        <button class="btn ghost" data-a="reset">Reset — delete everything stored</button>
      </div>
      ${!hasData ? '<p class="fine">No playable reels were counted, so most of this page is empty. Check that reels loaded, or try the sample mode.</p>' : ''}
    `;
    window.scrollTo(0, y);
  }

  root.onclick = e => {
    const why = e.target.closest('button.why');
    if (why) { const k = why.dataset.k; openWhy.has(k) ? openWhy.delete(k) : openWhy.add(k); draw(); return; }
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'reset') opts.onReset();
    if (a === 'restart') opts.onRestart();
    if (a === 'download') {
      const btn = e.target.closest('[data-a]');
      const json = JSON.stringify({ note: isSample ? 'SAMPLE DATA' : 'Your local session', events }, null, 2);
      Promise.resolve().then(() => navigator.clipboard.writeText(json))
        .then(() => { btn.textContent = 'Copied to clipboard'; })
        .catch(() => { btn.textContent = 'Copy blocked by this browser'; });
    }
  };
  root.onchange = e => {
    const cb = e.target.closest('input[data-reel]'); if (!cb) return;
    const { reel, flag } = cb.dataset;
    overrides = { ...overrides, [reel]: { ...(overrides[reel] || {}) } };
    if (cb.checked) delete overrides[reel][flag]; else overrides[reel][flag] = false;
    draw();
  };
  draw();
}

function guessPanel(guess, top3) {
  if (!guess?.length) return '';
  const hits = guess.filter(g => top3.includes(g));
  const line = hits.length === 3 ? 'You know yourself. 3 of 3.' : hits.length === 0 ? 'Zero overlap. Either it misread you, or you watch differently than you think.' : `${hits.length} of 3 matched.`;
  return `<div class="guess-score"><b>You vs the model:</b> ${line} You guessed ${guess.map(topicLabel).join(', ')}. It says ${top3.map(topicLabel).join(', ') || 'nothing yet'}.</div>`;
}

function rankRow(t, P, open) {
  const share = P.share[t.key] || 0;
  const body = t.n === 0 ? `<span class="fine">${t.failed ? `${t.failed} reel(s) failed to load` : 'not seen'}</span>` : '';
  const why = open ? `<div class="whybox">${t.n === 0 ? 'No playable reels in this topic were counted, so its rank is just the overall average.' :
    `<b>${t.n} reel${t.n > 1 ? 's' : ''} counted, mean ${t.mean.toFixed(0)} pts${t.dwellOnly ? ', from screen time only (weak evidence)' : ''}.</b> Biggest drivers:
    <ul>${t.evidence.map(ev => `<li><a href="${esc(ev.reel.source_url)}" target="_blank" rel="noopener">${esc(ev.reel.title)}</a> (${esc(ev.reel.creator)}): <b>${ev.points.toFixed(0)} pts</b>, from ${ev.parts.map(p => `${esc(p.label)} ${p.pts > 0 ? '+' : ''}${p.pts}`).join(', ')}</li>`).join('')}</ul>`}</div>` : '';
  return `<li><span><span class="name" style="border-left:3px solid ${color(t.key)};padding-left:8px">${esc(topicLabel(t.key))}</span> ${body}</span>
    <span class="pct">${pct(share)}</span>
    <span style="display:flex;gap:6px;align-items:center"><span class="conf ${t.n ? t.conf : 'Low'}">${t.n ? t.conf : 'None'}</span><button class="why" data-k="${t.key}" aria-expanded="${open}">Why?</button></span>${why}</li>`;
}

function miniList(title, items) {
  const seen = items.filter(i => i.n > 0);
  if (!seen.length) return '';
  const top = seen.slice(0, 3), bottom = seen.length > 4 ? seen.slice(-1) : [];
  return `<p style="margin:10px 0 4px"><b>${title}</b></p>` +
    top.map(i => `<div class="fine" style="color:var(--ink2)">▲ ${esc(i.key)}: ${i.shrunk.toFixed(0)} pts <span class="conf ${i.conf}">${i.conf}</span> <small>(${i.n} reel${i.n > 1 ? "s" : ""})</small></div>`).join('') +
    bottom.map(i => `<div class="fine">▼ ${esc(i.key)}: ${i.shrunk.toFixed(0)} pts (least engaging)</div>`).join('');
}

// ---------- Charts (hand-rolled SVG) ----------
function radar(ranked, share) {
  const W = 260, c = W / 2, R = 96, n = TOPICS.length;
  const max = Math.max(0.2, ...TOPICS.map(t => share[t.key] || 0));
  const pt = (i, r) => [c + r * Math.sin(2 * Math.PI * i / n), c - r * Math.cos(2 * Math.PI * i / n)];
  const rings = [0.33, 0.66, 1].map(f => `<polygon points="${TOPICS.map((_, i) => pt(i, R * f).join(',')).join(' ')}" fill="none" class="axis" stroke-width="1"/>`).join('');
  const shape = TOPICS.map((t, i) => pt(i, R * ((share[t.key] || 0) / max)).join(',')).join(' ');
  const labels = TOPICS.map((t, i) => { const [x, y] = pt(i, R + 18); return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" style="font-size:10px">${esc(t.label.split(' ')[0])}</text>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${W}" role="img" aria-label="Radar chart of topic shares">${rings}
    <polygon points="${shape}" fill="rgba(212,255,58,.22)" stroke="#d4ff3a" stroke-width="2"/>
    ${TOPICS.map((t, i) => { const [x, y] = pt(i, R * ((share[t.key] || 0) / max)); return `<circle cx="${x}" cy="${y}" r="3.5" fill="${t.color}"/>`; }).join('')}${labels}</svg>`;
}

function topicBars(ranked) {
  const rows = ranked, W = 460, rowH = 26, left = 110, H = rows.length * rowH + 24;
  const lo = -50, hi = 100, x = v => left + (v - lo) / (hi - lo) * (W - left - 10);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart of mean points per topic">
    <line x1="${x(0)}" x2="${x(0)}" y1="0" y2="${H - 20}" class="axis"/>
    ${[-50, 0, 50, 100].map(v => `<text x="${x(v)}" y="${H - 6}" text-anchor="middle">${v}</text>`).join('')}
    ${rows.map((t, i) => { const y = i * rowH + 4; const m = t.mean ?? 0;
      return `<text x="${left - 8}" y="${y + 13}" text-anchor="end">${esc(topicLabel(t.key).split(' ')[0])}</text>
      ${t.n ? `<rect x="${Math.min(x(0), x(m))}" y="${y + 3}" width="${Math.abs(x(m) - x(0))}" height="14" rx="3" fill="${color(t.key)}"/>
      <line x1="${x(t.lo)}" x2="${x(t.hi)}" y1="${y + 10}" y2="${y + 10}" stroke="#f2f1ec" stroke-width="1.5"/>
      <line x1="${x(t.lo)}" x2="${x(t.lo)}" y1="${y + 5}" y2="${y + 15}" stroke="#f2f1ec"/><line x1="${x(t.hi)}" x2="${x(t.hi)}" y1="${y + 5}" y2="${y + 15}" stroke="#f2f1ec"/>`
      : `<text x="${x(0) + 6}" y="${y + 13}" style="fill:var(--ink3)">no data</text>`}`; }).join('')}</svg>`;
}

function convergence(P) {
  const tl = P.timeline; if (tl.length < 2) return '<p class="fine">Not enough reels yet.</p>';
  const W = 460, H = 200, L = 30, B = 22, keys = P.dims.topic.slice(0, 4).map(t => t.key);
  const x = k => L + (k - 1) / (tl.length - 1) * (W - L - 10), y = v => H - B - v * (H - B - 10);
  const lines = keys.map(k => `<polyline fill="none" stroke="${color(k)}" stroke-width="2" points="${tl.map(p => `${x(p.k)},${y(p.share[k] || 0)}`).join(' ')}"/>`).join('');
  const lock = P.lockedAt ? `<line x1="${x(P.lockedAt)}" x2="${x(P.lockedAt)}" y1="6" y2="${H - B}" stroke="#d4ff3a" stroke-dasharray="4 3"/><text x="${x(P.lockedAt) + 4}" y="14" style="fill:#d4ff3a">locked at #${P.lockedAt}</text>` : '';
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart of topic shares as the session progressed">
    <line x1="${L}" x2="${W - 10}" y1="${H - B}" y2="${H - B}" class="axis"/>
    ${[0, .25, .5].map(v => `<text x="${L - 4}" y="${y(v) + 4}" text-anchor="end">${v * 100}%</text>`).join('')}
    <text x="${W - 10}" y="${H - 6}" text-anchor="end">reel # →</text>${lines}${lock}</svg>
    <div class="legend">${keys.map(k => `<span><i style="background:${color(k)}"></i>${esc(topicLabel(k))}</span>`).join('')}</div>`;
}

function viewOrder(P, reels) {
  return reels.filter(r => P.feats[r.id].first_index !== null).sort((a, b) => P.feats[a.id].first_index - P.feats[b.id].first_index);
}

function attention(P, reels) {
  const order = viewOrder(P, reels); if (!order.length) return '<p class="fine">No reels viewed.</p>';
  const W = 460, H = 180, L = 30, B = 22;
  const vals = order.map(r => P.feats[r.id].usable ? P.feats[r.id].dwell_ms / 1000 : null);
  const max = Math.max(5, ...vals.filter(v => v !== null));
  const x = i => L + (order.length === 1 ? 0 : i / (order.length - 1)) * (W - L - 10), y = v => H - B - v / max * (H - B - 10);
  const bars = order.map((r, i) => { const v = vals[i]; const bw = Math.max(2, (W - L - 10) / order.length - 2);
    return v === null ? `<rect x="${x(i) - bw / 2}" y="${H - B - 8}" width="${bw}" height="8" fill="#ff4f7b" opacity=".6"><title>${esc(r.title)}: failed to load</title></rect>`
      : `<rect x="${x(i) - bw / 2}" y="${y(v)}" width="${bw}" height="${H - B - y(v)}" fill="${color(r.topic)}" opacity=".85"><title>${esc(r.title)}: ${v.toFixed(1)}s</title></rect>`; }).join('');
  // 5-reel rolling mean
  const roll = vals.map((_, i) => { const w = vals.slice(Math.max(0, i - 4), i + 1).filter(v => v !== null); return w.length ? w.reduce((a, b) => a + b, 0) / w.length : 0; });
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart of seconds per reel in viewing order">
    <line x1="${L}" x2="${W - 10}" y1="${H - B}" y2="${H - B}" class="axis"/>
    <text x="${L - 4}" y="${y(max) + 4}" text-anchor="end">${max.toFixed(0)}s</text><text x="${L - 4}" y="${H - B}" text-anchor="end">0</text>
    ${bars}<polyline fill="none" stroke="#f2f1ec" stroke-width="1.5" points="${roll.map((v, i) => `${x(i)},${y(v)}`).join(' ')}"/>
    <text x="${W - 10}" y="${H - 6}" text-anchor="end">viewing order → (white line = 5-reel average; red = failed)</text></svg>`;
}

function histogram(gaps) {
  const bins = [[0, 1000, '<1s'], [1000, 2000, '1–2s'], [2000, 4000, '2–4s'], [4000, 8000, '4–8s'], [8000, 15000, '8–15s'], [15000, 30000, '15–30s'], [30000, Infinity, '30s+']];
  const counts = bins.map(([a, b]) => gaps.filter(g => g >= a && g < b).length);
  const W = 460, H = 180, B = 24, max = Math.max(1, ...counts), bw = (W - 20) / bins.length;
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Histogram of time between swipes">
    ${counts.map((c, i) => { const h = c / max * (H - B - 20); return `<rect x="${10 + i * bw + 4}" y="${H - B - h}" width="${bw - 8}" height="${h}" rx="3" fill="${i < 2 ? '#ff4f7b' : '#4dabf7'}"/>
      <text x="${10 + i * bw + bw / 2}" y="${H - B - h - 4}" text-anchor="middle">${c}</text><text x="${10 + i * bw + bw / 2}" y="${H - 8}" text-anchor="middle">${bins[i][2]}</text>`; }).join('')}</svg>`;
}

function heatmap(P, reels) {
  const formats = [...new Set(reels.map(r => r.format))], tones = [...new Set(reels.map(r => r.tone))];
  const cell = {};
  for (const r of reels) { const s = P.scores[r.id]; if (!s) continue; (cell[r.format + '|' + r.tone] ||= []).push(s.points); }
  const W = 460, L = 90, T = 22, cw = (W - L) / tones.length, ch = 24, H = T + formats.length * ch + 4;
  const fill = v => { const t = Math.max(0, Math.min(1, (v + 20) / 80)); return `rgba(212,255,58,${0.08 + t * 0.85})`; };
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Heatmap of engagement by format and tone">
    ${tones.map((t, j) => `<text x="${L + j * cw + cw / 2}" y="14" text-anchor="middle">${esc(t)}</text>`).join('')}
    ${formats.map((f, i) => `<text x="${L - 6}" y="${T + i * ch + 16}" text-anchor="end">${esc(f)}</text>` +
      tones.map((t, j) => { const v = cell[f + '|' + t]; const m = v ? v.reduce((a, b) => a + b, 0) / v.length : null;
        return `<rect x="${L + j * cw + 1}" y="${T + i * ch + 1}" width="${cw - 2}" height="${ch - 2}" rx="3" fill="${m === null ? '#1d1d27' : fill(m)}"><title>${esc(f)} × ${esc(t)}: ${m === null ? 'not seen' : m.toFixed(0) + ' pts, ' + v.length + ' reels'}</title></rect>
        ${m !== null ? `<text x="${L + j * cw + cw / 2}" y="${T + i * ch + 16}" text-anchor="middle" style="fill:${m > 25 ? '#111' : '#f2f1ec'}">${m.toFixed(0)}</text>` : ''}`; }).join('')).join('')}</svg>`;
}

function outcome(x) {
  if (!x.seen) return ['unseen', '#2b2b38'];
  if (x.failed || !x.ready) return ['failed', '#ff4f7b'];
  if (x.not_interested) return ['not interested', '#7c7b8c'];
  if (x.liked || x.saved || x.shared) return ['engaged', '#d4ff3a'];
  if (x.play) return ['tapped play', '#4dabf7'];
  if (x.fast_skip) return ['fast skip', '#3b3b4a'];
  return ['watched', '#2f5d7c'];
}
function strip(P, reels) {
  const W = 460, n = reels.length, cw = W / n;
  const kinds = {};
  const cells = reels.map((r, i) => { const [k, c] = outcome(P.feats[r.id]); kinds[k] = c;
    return `<rect x="${i * cw + 0.5}" y="0" width="${cw - 1}" height="40" rx="2" fill="${c}"><title>#${i + 1} ${esc(r.title)}: ${k}</title></rect>
      <rect x="${i * cw + 0.5}" y="44" width="${cw - 1}" height="5" fill="${color(r.topic)}"/>`; }).join('');
  return `<svg class="chart" viewBox="0 0 ${W} 50" role="img" aria-label="Strip of all 40 reels coloured by outcome">${cells}</svg>
    <div class="legend">${Object.entries(kinds).map(([k, c]) => `<span><i style="background:${c}"></i>${k}</span>`).join('')}<span class="fine">(thin line below = topic colour)</span></div>`;
}

function undoList(P, reels, overrides) {
  const rows = [];
  for (const r of reels) {
    const base = P.feats[r.id];
    for (const [flag, label] of [['liked', 'Liked'], ['saved', 'Saved'], ['shared', 'Shared'], ['not_interested', 'Not interested'], ['play', 'Opened video']]) {
      const undone = overrides[r.id]?.[flag] === false;
      if (!base[flag] && !undone) continue;
      rows.push(`<li><input type="checkbox" data-reel="${r.id}" data-flag="${flag}" ${undone ? '' : 'checked'} aria-label="${label}: ${esc(r.title)}"><span><b>${label}</b> · ${esc(r.title)} <small class="fine">${esc(topicLabel(r.topic))}</small></span></li>`);
    }
  }
  return rows.length ? `<ul class="toggles">${rows.join('')}</ul>` : '<p class="fine">You didn’t like, save, share or tap play on anything, so there is nothing to undo.</p>';
}

function compareSample(P, sampleEvents, reels) {
  const S = liveShare(sampleEvents, reels);
  const tv = 0.5 * TOPICS.reduce((s, t) => s + Math.abs((P.share[t.key] || 0) - (S.share[t.key] || 0)), 0);
  return `<div class="panel"><h3>You vs a sample viewer</h3>
    <p class="sub">The labelled sample session, made up for comparison, scored by the same model. Different viewers with the same 40 reels end up with different feeds.</p>
    <p>Profile overlap: <b>${pct(1 - tv)}</b>. Sample viewer's top 3: ${S.topic.slice(0, 3).map(t => esc(topicLabel(t.key))).join(', ')}.</p></div>`;
}

function wrongList(P, reels) {
  const out = [];
  const dwellOnly = P.dims.topic.filter(t => t.n > 0 && t.dwellOnly);
  if (dwellOnly.length) out.push(`<b>${dwellOnly.map(t => esc(topicLabel(t.key))).join(', ')}</b> rest on screen time only. A long look can mean interest, confusion, or that you put the phone down.`);
  const low = P.dims.topic.filter(t => t.n > 0 && t.conf === 'Low');
  if (low.length) out.push(`${low.length} topic(s) are rated Low confidence: two or fewer reels, or wildly mixed reactions.`);
  if (P.session.failed) out.push(`${P.session.failed} reel(s) failed to load and were left out, so their topics are under-sampled.`);
  if (P.session.hidden_events) out.push(`You left the tab ${P.session.hidden_events} time(s). That time was excluded, but a reel you came back to may look more interesting than it was.`);
  out.push('Every topic got only 4–5 reels. One great clip can make a whole topic look like a passion, and one dull clip can bury it.');
  out.push('Opening a video is seen, but actual playback is not. Instagram doesn’t tell this page whether the video played, paused or finished, so watch time is an estimate.');
  out.push('Order effects: early reels get fresher attention, late ones get a tired thumb. Check the attention chart.');
  return out;
}

function signalTable(sig) {
  const label = { doc: 'Meta-documented', demo: 'Demo heuristic', na: 'Not observable here' };
  return `<table class="sig"><thead><tr><th>Signal</th><th>Type</th><th>In this demo</th><th>Source</th></tr></thead><tbody>
    ${sig.rows.map(r => `<tr><td>${esc(r.signal)}</td><td><span class="kind ${r.kind}">${label[r.kind]}</span></td><td>${esc(r.demo)}</td><td>${(r.sources || []).map(s => { const src = sig.sources.find(x => x.id === s); return src ? `<a href="${esc(src.url)}" target="_blank" rel="noopener">[${esc(s)}]</a>` : ''; }).join(' ')}</td></tr>`).join('')}
  </tbody></table>`;
}
