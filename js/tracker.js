// tracker.js — records disclosed, in-demo behaviour only. Everything stays in localStorage.
// Watch time cannot come from Instagram's embed (it sends no play/pause/time events),
// so "dwell" here is time a card was on screen while the page could plausibly be watched.

export const KEYS = { events: 'tfk:events', state: 'tfk:state' };
export const IDLE_CAP_MS = 15000;      // no input for this long → stop counting dwell
export const TICK_MS = 250;

export function loadEvents() {
  try { return JSON.parse(localStorage.getItem(KEYS.events) || '[]'); } catch { return []; }
}
export function clearAll() {
  try { Object.keys(localStorage).filter(k => k.startsWith('tfk:')).forEach(k => localStorage.removeItem(k)); } catch {}
}

export function createTracker({ enabled, reels, getCard, onTick }) {
  const events = enabled ? loadEvents() : [];
  let current = null;          // { reel, startedAt, dwell, raw, playAt, dwellAfterPlay }
  let lastInput = Date.now();
  let lastNavAt = Date.now();
  const embedState = {};       // reelId → 'loading' | 'ready' | 'failed'
  const seen = new Set(events.filter(e => e.type === 'exposure_start').map(e => e.reel));
  let timer = null, stopped = false;

  function log(type, data = {}) {
    const e = { t: Date.now(), type, ...data };
    if (!enabled || stopped) return e;
    events.push(e);
    try { localStorage.setItem(KEYS.events, JSON.stringify(events)); } catch {}
    return e;
  }

  const lenOf = id => (reels.find(r => r.id === id)?.length_s || 30) * 1000;

  function countable() {
    if (!current) return { ok: false, why: 'none' };
    if (document.visibilityState !== 'visible') return { ok: false, why: 'hidden' };
    const iframe = getCard(current.reel)?.querySelector('iframe');
    const focused = document.hasFocus() || (iframe && document.activeElement === iframe);
    if (!focused) return { ok: false, why: 'unfocused' };
    if (embedState[current.reel] !== 'ready') return { ok: false, why: embedState[current.reel] || 'loading' };
    // After a tap into the player we can't see further input, so allow up to the clip's length.
    const allowance = current.playAt ? Math.max(IDLE_CAP_MS, lenOf(current.reel) + 5000) : IDLE_CAP_MS;
    if (Date.now() - lastInput > allowance) return { ok: false, why: 'idle' };
    return { ok: true };
  }

  let lastTick = Date.now();
  function tick() {
    const now = Date.now();
    const dt = Math.min(now - lastTick, 1000);
    lastTick = now;
    if (!current) return;
    current.raw += dt;
    const c = countable();
    if (c.ok) {
      current.dwell += dt;
      if (current.playAt) current.dwellAfterPlay += dt;
    }
    current.why = c.ok ? 'counting' : c.why;
    onTick && onTick(current);
  }

  function endExposure() {
    if (!current) return;
    tick();
    log('exposure_end', {
      reel: current.reel, dwell_ms: Math.round(current.dwell), raw_ms: Math.round(current.raw),
      play: !!current.playAt, dwell_after_play_ms: Math.round(current.dwellAfterPlay),
      embed: embedState[current.reel] || 'loading',
    });
    current = null;
  }

  return {
    events, embedState, enabled,
    start() {
      lastTick = Date.now();
      timer = setInterval(tick, TICK_MS);
      const input = () => { lastInput = Date.now(); };
      ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(ev =>
        window.addEventListener(ev, input, { passive: true, capture: true }));
      document.addEventListener('visibilitychange', () => {
        const vis = document.visibilityState === 'visible';
        log(vis ? 'visible' : 'hidden', { reel: current?.reel });
        if (!vis && current?.outlinkAt && !current.awayFrom) current.awayFrom = Date.now();
        if (vis && current?.awayFrom) {
          // Viewer went to Instagram for this reel and came back: credit the time away (capped at
          // 1.5x the clip) as estimated watching. It never counts as on-screen dwell.
          const away = Date.now() - current.awayFrom;
          current.dwellAfterPlay += Math.min(away, lenOf(current.reel) * 1.5);
          log('returned', { reel: current.reel, away_ms: away });
          current.awayFrom = null;
        }
        if (vis) lastInput = Date.now();
      });
      // Play intent: the window loses focus to the current reel's iframe = the viewer tapped into the player.
      window.addEventListener('blur', () => setTimeout(() => {
        const a = document.activeElement;
        if (!current || !a || a.tagName !== 'IFRAME') return;
        if (getCard(current.reel)?.contains(a) && !current.playAt) {
          current.playAt = Date.now(); lastInput = Date.now();
          log('play_intent', { reel: current.reel });
        }
      }, 0));
      if (enabled && !events.some(e => e.type === 'session_start')) log('session_start', { n: reels.length });
    },
    stop() { endExposure(); clearInterval(timer); stopped = true; },
    expose(reelId, method) {
      if (current?.reel === reelId) return;
      const from = current?.reel || null;
      endExposure();
      const now = Date.now();
      log('nav', { from, to: reelId, method, gap_ms: now - lastNavAt });
      lastNavAt = now;
      if (seen.has(reelId)) log('revisit', { reel: reelId });
      seen.add(reelId);
      current = { reel: reelId, startedAt: now, dwell: 0, raw: 0, playAt: null, dwellAfterPlay: 0, why: '' };
      log('exposure_start', { reel: reelId });
    },
    leaveAll() { endExposure(); },
    embed(reelId, state) {
      if (embedState[reelId] === state) return;
      if (embedState[reelId] === 'ready' && state === 'failed') return;
      embedState[reelId] = state;
      if (state === 'ready' || state === 'failed') log('embed_' + state, { reel: reelId });
    },
    outlink(reelId) {
      lastInput = Date.now();
      if (current?.reel !== reelId) return;
      current.outlinkAt = Date.now();
      if (!current.playAt) { current.playAt = Date.now(); log('play_intent', { reel: reelId, via: 'outlink' }); }
    },
    action(type, reelId, extra = {}) { lastInput = Date.now(); return log(type, { reel: reelId, ...extra }); },
    log,
    current: () => current,
  };
}
