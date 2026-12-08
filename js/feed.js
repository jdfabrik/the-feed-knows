// feed.js — app controller: intro → 40-reel feed → guess → reveal.
import { createTracker, loadEvents, clearAll, KEYS } from './tracker.js';
import { TOPICS, topicLabel, liveShare } from './profile.js';
import { renderReveal } from './analysis.js';

const $ = s => document.querySelector(s);
const EMBED_TIMEOUT_MS = 10000;
const LOAD_WINDOW = 2;   // load iframes for current ±2 cards only
// Link-out mode (used for the shareable artifact, where third-party iframes are blocked):
// cards link to the reel on Instagram instead of embedding it.
const LINKOUT = document.documentElement.dataset.mode === 'linkout';
const TOPIC_HUES = { sports: '#ff6b3d', comedy: '#ffc53d', food: '#e85d75', animals: '#7bd389', tech: '#4dabf7', travel: '#38d9c9', fitness: '#b197fc', music: '#f783ac', satisfying: '#ffd8a8' };
const fmtCount = n => n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
const fmtLen = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

let reels = [], signals = null, sample = null;
let tracker = null, mode = 'track', index = -1, guess = [];
let observer = null, pendingMethod = null;

async function boot() {
  const get = p => fetch(p).then(r => { if (!r.ok) throw new Error(p); return r.json(); });
  [reels, signals, sample] = await Promise.all([get('data/reels.json'), get('data/signals.json'), get('data/sample-session.json')]);
  if (LINKOUT) document.querySelectorAll('[data-linkout]').forEach(n => { n.innerHTML = n.dataset.linkout; });
  const st = readState();
  if (st?.mode === 'track' && loadEvents().length && !st.finished) $('#btn-resume').hidden = false;
  if (st?.finished && loadEvents().length) { $('#btn-resume').hidden = false; $('#btn-resume').textContent = 'See my last results'; }
  $('#btn-start').onclick = () => { clearAll(); start('track', 0); };
  $('#btn-resume').onclick = () => { const s = readState(); s?.finished ? (mode = 'track', guess = s.guess || [], showReveal()) : start('track', s?.index || 0); };
  $('#btn-sample').onclick = () => start('sample', 0);
  $('#btn-reset-intro').onclick = () => { clearAll(); $('#btn-resume').hidden = true; toastIntro('Stored data cleared.'); };
  window.__tfk = { get tracker() { return tracker; }, get index() { return index; }, get reels() { return reels; }, goTo, KEYS };
}

const readState = () => { try { return JSON.parse(localStorage.getItem(KEYS.state) || 'null'); } catch { return null; } };
const writeState = s => { if (mode !== 'track') return; try { localStorage.setItem(KEYS.state, JSON.stringify({ ...(readState() || {}), ...s })); } catch {} };

function show(id) {
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('active', s.id === id));
  window.scrollTo(0, 0);
}

function start(m, at) {
  mode = m;
  writeState({ mode, index: at, finished: false });
  $('#mode-badge').textContent = mode === 'track' ? 'Tracking on' : 'Sample mode · not tracking';
  $('#mode-badge').classList.toggle('sample', mode === 'sample');
  show('feed-screen');
  buildFeed();
  tracker = createTracker({ enabled: mode === 'track', reels, getCard: id => document.querySelector(`.card[data-id="${id}"]`), onTick: hudStatus });
  tracker.start();
  observe();
  requestAnimationFrame(() => goTo(at, 'resume', true));
  $('#feed').focus({ preventScroll: true });
}

// ---------- Feed DOM ----------
function buildFeed() {
  const feed = $('#feed');
  feed.innerHTML = '';
  reels.forEach((r, i) => feed.appendChild(card(r, i)));
  const end = document.createElement('div');
  end.className = 'card end-card'; end.dataset.index = reels.length;
  end.innerHTML = `<div><p class="eyebrow">That's 40</p><h2>It's been taking notes.</h2>
    <p class="lede">Before it shows you, guess what it thinks you like.</p>
    <button class="btn primary" id="btn-end">Continue →</button></div>`;
  feed.appendChild(end);
  end.querySelector('#btn-end').onclick = finish;
}

function card(r, i) {
  const el = document.createElement('article');
  el.className = 'card'; el.dataset.id = r.id; el.dataset.index = i; el.dataset.embed = 'idle';
  el.setAttribute('aria-label', `Reel ${i + 1} of ${reels.length}: ${r.title} by ${r.creator}`);
  const v = r.viral || { status: 'unverified' };
  el.innerHTML = `
    <div class="frame">
      <div class="loading">Loading reel from Instagram…</div>
    </div>
    <div class="caption">
      <div><span class="who">${esc(r.creator)}</span>
        <span class="viral ${v.status}" title="${esc(v.evidence_note || 'No independent evidence found that this clip went viral')}">${v.status === 'verified' ? 'viral: sourced' : 'viral: unverified'}</span></div>
      <div class="what">${esc(r.title)}${r.plays_inline === false ? ' <span class="viral unverified" title="Instagram blocks inline playback for this post (usually licensed music). Tap \'Watch on Instagram\' inside the player.">plays on Instagram only</span>' : ''}</div>
      <div class="meta">${esc(topicLabel(r.topic))} · ${esc(r.subtopic)} · ${esc(r.format)} · <a href="${esc(r.source_url)}" target="_blank" rel="noopener" data-act="source">source ↗</a>${v.evidence_url ? ` · <a href="${esc(v.evidence_url)}" target="_blank" rel="noopener">evidence ↗</a>` : ''}</div>
    </div>
    <div class="rail">
      <button class="nav" data-act="prev" aria-label="Previous reel">▲</button>
      <button data-act="like" aria-pressed="false" aria-label="Like">♥<span>Like</span></button>
      <button class="save" data-act="save" aria-pressed="false" aria-label="Save">⚑<span>Save</span></button>
      <button data-act="share" aria-label="Share (demo, sends nothing)">➤<span>Share</span></button>
      <button data-act="not_interested" aria-label="Not interested">⊘<span>Nope</span></button>
      <button data-act="caption" aria-label="Expand caption">…<span>More</span></button>
      <button data-act="sound" aria-label="Sound and captions">🔈<span>Sound</span></button>
      <button class="nav" data-act="next" aria-label="Next reel">▼</button>
    </div>`;
  el.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const act = b.dataset.act;
    if (act !== 'source') e.preventDefault();
    if (act === 'source') { tracker.action('source', r.id); return; }
    if (act === 'watch') { tracker.outlink(r.id); return; }
    onAction(act, r, el);
  });
  return el;
}

function ensureEmbed(i) {
  const el = cardAt(i); if (!el || el.dataset.embed !== 'idle') return;
  const r = reels[i];
  const frame = el.querySelector('.frame');
  if (LINKOUT) return linkCard(el, r, frame);
  const iframe = document.createElement('iframe');
  iframe.title = `Instagram reel by ${r.creator}`;
  iframe.loading = 'eager';
  iframe.allow = 'autoplay; encrypted-media; picture-in-picture; clipboard-write';
  iframe.referrerPolicy = 'strict-origin-when-cross-origin';
  el.dataset.embed = 'loading';
  tracker.embed(r.id, 'loading');
  const fail = () => markFailed(el, r);
  let timer = setTimeout(fail, EMBED_TIMEOUT_MS);
  iframe.addEventListener('load', () => { el.dataset.loaded = '1'; });
  iframe.addEventListener('error', () => { clearTimeout(timer); fail(); });
  el._ready = () => { clearTimeout(timer); markReady(el, r); };
  iframe.src = `https://www.instagram.com/${r.kind || 'reel'}/${r.shortcode}/embed/`;
  frame.appendChild(iframe);
}

function linkCard(el, r, frame) {
  const hue = TOPIC_HUES[r.topic] || '#d4ff3a';
  frame.classList.add('poster');
  frame.style.setProperty('--hue', hue);
  frame.innerHTML = `
    <div class="poster-top"><span class="poster-topic">${esc(topicLabel(r.topic))} · ${esc(r.subtopic)}</span>
      <span class="poster-len">${r.length_known ? fmtLen(r.length_s) : '~' + fmtLen(r.length_s)}</span></div>
    <div class="poster-body">
      <p class="poster-who">${esc(r.creator)}</p>
      <h3 class="poster-title">${esc(r.title)}</h3>
      ${r.viral?.likes_at_check ? `<p class="poster-likes"><b>${fmtCount(r.viral.likes_at_check)}</b> likes on Instagram</p>` : ''}
    </div>
    <a class="poster-play" href="${esc(r.source_url)}" target="_blank" rel="noopener" data-act="watch">
      <span class="tri" aria-hidden="true"></span><span>Watch on Instagram</span></a>
    <p class="poster-note">Opens in a new tab. Come back here and keep swiping.</p>`;
  markReady(el, r);
}

// Instagram's embed page posts a MEASURE message to its parent once the post has rendered.
// A blocked, deleted or private post never sends it, so it's our "ready" signal.
window.addEventListener('message', e => {
  if (!/(^|\.)instagram\.com$/.test(new URL(e.origin).hostname)) return;
  let data = e.data; try { if (typeof data === 'string') data = JSON.parse(data); } catch { return; }
  if (!data || data.type !== 'MEASURE') return;
  document.querySelectorAll('.card iframe').forEach(f => {
    if (f.contentWindow === e.source) {
      const el = f.closest('.card');
      if (data.details?.height) { f.dataset.h = data.details.height; f.style.height = data.details.height + 'px'; el.querySelector('.frame').classList.add('sized'); }
      el._ready && el._ready();
    }
  });
});

function markReady(el, r) {
  if (el.dataset.embed === 'ready') return;
  el.dataset.embed = 'ready'; tracker.embed(r.id, 'ready');
  el.querySelector('.fallback')?.remove();
}
function markFailed(el, r) {
  if (el.dataset.embed === 'ready') return;
  el.dataset.embed = 'failed'; tracker.embed(r.id, 'failed');
  const frame = el.querySelector('.frame');
  frame.querySelector('iframe')?.remove();
  frame.querySelector('.loading')?.remove();
  if (frame.querySelector('.fallback')) return;
  const fb = document.createElement('div');
  fb.className = 'fallback';
  fb.innerHTML = `<h4>This reel is unavailable</h4>
    <p class="fine">It may have been removed, made private, or blocked from embedding. It won't count toward your profile.</p>
    <p class="fine">${esc(r.creator)} — ${esc(r.title)}</p>
    <div style="display:flex;gap:8px"><button class="btn small" data-act="retry">Retry</button>
    <a class="btn small ghost" href="${esc(r.source_url)}" target="_blank" rel="noopener" data-act="source">Open source ↗</a></div>
    <p class="fine">Keep swiping ↓</p>`;
  frame.appendChild(fb);
}

function cardAt(i) { return document.querySelector(`.card[data-index="${i}"]`); }

// ---------- Navigation ----------
function observe() {
  observer?.disconnect();
  observer = new IntersectionObserver(entries => {
    for (const en of entries) if (en.isIntersecting && en.intersectionRatio >= 0.6) setCurrent(+en.target.dataset.index);
  }, { root: $('#feed'), threshold: [0.6] });
  document.querySelectorAll('.card').forEach(c => observer.observe(c));
}

function setCurrent(i) {
  if (i === index) return;
  index = i;
  const method = pendingMethod || 'scroll'; pendingMethod = null;
  const n = reels.length;
  $('#progress-text').textContent = `${Math.min(i + 1, n)} of ${n}`;
  $('#progress-fill').style.width = `${Math.min(i + 1, n) / n * 100}%`;
  document.querySelector('.progress').setAttribute('aria-valuenow', Math.min(i + 1, n));
  if (i >= n) { tracker.leaveAll(); writeState({ index: n }); return; }
  for (let j = i - 1; j <= i + LOAD_WINDOW; j++) ensureEmbed(j);
  tracker.expose(reels[i].id, method);
  writeState({ index: i });
  hudUpdate();
}

function goTo(i, method = 'button', instant = false) {
  i = Math.max(0, Math.min(reels.length, i));
  pendingMethod = method;
  cardAt(i)?.scrollIntoView({ behavior: instant ? 'instant' : 'smooth', block: 'start' });
}

document.addEventListener('keydown', e => {
  if (!$('#feed-screen').classList.contains('active')) return;
  if (e.target.closest?.('input, textarea')) return;
  const r = reels[index];
  const k = e.key.toLowerCase();
  if (['arrowdown', 'j', 'pagedown', ' '].includes(k)) { e.preventDefault(); goTo(index + 1, 'key'); }
  else if (['arrowup', 'k', 'pageup'].includes(k)) { e.preventDefault(); goTo(index - 1, 'key'); }
  else if (r && k === 'l') onAction('like', r, cardAt(index));
  else if (r && k === 's') onAction('save', r, cardAt(index));
  else if (r && k === 'n') onAction('not_interested', r, cardAt(index));
  else if (k === 'h') toggleHud();
});

function onAction(act, r, el) {
  if (act === 'next') return goTo(index + 1, 'button');
  if (act === 'prev') return goTo(index - 1, 'button');
  if (act === 'retry') { el.dataset.embed = 'idle'; el.querySelector('.fallback')?.remove();
    const fr = el.querySelector('.frame'); if (!fr.querySelector('.loading')) fr.insertAdjacentHTML('afterbegin', '<div class="loading">Retrying…</div>');
    tracker.embedState[r.id] = undefined; ensureEmbed(+el.dataset.index); return; }
  if (act === 'sound' && LINKOUT) return toast('Videos play on Instagram, with its own sound and captions.');
  if (act === 'sound') return toast('Sound and captions live inside Instagram’s player — tap the video to control them.');
  if (act === 'caption') { el.querySelector('.caption').classList.toggle('open'); tracker.action('caption', r.id); return; }
  if (act === 'share') { tracker.action('share', r.id); return toast('Share recorded (demo — nothing was sent).'); }
  if (act === 'not_interested') { tracker.action('not_interested', r.id); toast('Got it — showing less like this (in theory).'); hudUpdate(); return goTo(index + 1, 'not_interested'); }
  if (act === 'like' || act === 'save') {
    const b = el.querySelector(`[data-act="${act}"]`);
    const on = b.getAttribute('aria-pressed') !== 'true';
    b.setAttribute('aria-pressed', on);
    tracker.action(on ? act : 'un' + act, r.id);
    hudUpdate();
  }
}

// ---------- Live overlay ----------
function toggleHud() {
  const h = $('#hud'); h.hidden = !h.hidden;
  $('#btn-hud').setAttribute('aria-pressed', !h.hidden);
  hudUpdate();
}
$('#btn-hud').onclick = toggleHud;
$('#btn-finish').onclick = () => finish();

function hudUpdate() {
  if ($('#hud').hidden || !tracker) return;
  const ev = mode === 'track' ? tracker.events : sample.events.slice(0, sampleCut());
  const { share, topic } = liveShare(ev, reels);
  $('#hud-bars').innerHTML = topic.slice(0, 6).map(t => {
    const c = TOPICS.find(x => x.key === t.key)?.color;
    const p = Math.round((share[t.key] || 0) * 100);
    return `<div class="row"><span>${esc(topicLabel(t.key).split(' ')[0])}</span><i style="width:${p}%;background:${c}"></i><b>${p}%</b></div>`;
  }).join('');
}
function sampleCut() { // in sample mode, show the sample profile as it would look at this point in the feed
  const id = reels[Math.min(index, reels.length - 1)]?.id;
  const i = sample.events.findIndex(e => e.type === 'exposure_end' && e.reel === id);
  return i < 0 ? sample.events.length : i + 1;
}
function hudStatus(cur) {
  if ($('#hud').hidden) return;
  const labels = { counting: 'counting dwell', hidden: 'paused: tab hidden', unfocused: 'paused: window not focused',
    loading: 'paused: embed loading', failed: 'not counted: embed failed', idle: 'paused: idle 15s+' };
  const t = mode === 'sample' ? 'Sample mode — nothing is being recorded.' :
    `This reel: ${(cur.dwell / 1000).toFixed(1)}s counted · ${labels[cur.why] || cur.why}${cur.playAt ? (LINKOUT ? ' · opened on Instagram' : ' · play tapped') : ''}`;
  $('#hud-status').textContent = t;
}

let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }
function toastIntro(msg) { const p = document.createElement('p'); p.className = 'fine'; p.textContent = msg; $('.intro-actions').after(p); setTimeout(() => p.remove(), 2500); }

// ---------- Guess + reveal ----------
function finish() {
  tracker?.stop();
  writeState({ finished: mode === 'track', index: reels.length });
  show('guess-screen');
  guess = [];
  const box = $('#guess-chips');
  box.innerHTML = TOPICS.map(t => `<button class="chip" data-k="${t.key}" aria-pressed="false">${t.label}</button>`).join('');
  box.onclick = e => {
    const b = e.target.closest('.chip'); if (!b) return;
    const k = b.dataset.k;
    if (guess.includes(k)) guess = guess.filter(x => x !== k); else if (guess.length < 3) guess.push(k);
    box.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', guess.includes(c.dataset.k)));
    $('#btn-reveal').disabled = guess.length !== 3;
  };
  $('#btn-reveal').disabled = true;
  $('#btn-reveal').onclick = () => { writeState({ guess }); showReveal(); };
  $('#btn-skip-guess').onclick = () => { guess = []; showReveal(); };
}

function showReveal() {
  show('reveal');
  const events = mode === 'track' ? loadEvents() : sample.events;
  renderReveal($('#reveal-root'), {
    events, reels, signals, guess, isSample: mode === 'sample', sampleNote: sample.note,
    sampleEvents: sample.events,
    onReset: () => { clearAll(); location.reload(); },
    onRestart: () => { clearAll(); start('track', 0); },
  });
}

function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
export { esc };

boot().catch(err => { document.body.insertAdjacentHTML('afterbegin', `<p style="padding:16px;color:#ff4f7b">Could not load demo data (${esc(err.message)}). Serve this folder over http — see README.</p>`); });
