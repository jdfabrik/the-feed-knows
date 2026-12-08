// features.js — pure functions: event log → per-reel and per-session features. No DOM.

export const FAST_SKIP_MS = 1500;
export const LONG_DWELL_RATIO = 1.8;
const TOGGLES = { like: ['like', 'unlike'], save: ['save', 'unsave'] };

export function reelFeatures(events, reels, overrides = {}) {
  const f = {};
  for (const r of reels) {
    f[r.id] = {
      id: r.id, exposures: 0, dwell_ms: 0, raw_ms: 0, play: false, dwell_after_play_ms: 0,
      liked: false, saved: false, shared: false, not_interested: false,
      caption: false, creator: false, source: false, failed: false, ready: false,
      revisits: 0, first_exposure_ms: null, first_index: null, order: [],
    };
  }
  let idx = 0;
  for (const e of events) {
    const x = f[e.reel];
    if (!x) continue;
    switch (e.type) {
      case 'exposure_start': if (x.first_index === null) x.first_index = idx++; break;
      case 'exposure_end':
        x.exposures++; x.dwell_ms += e.dwell_ms; x.raw_ms += e.raw_ms;
        x.dwell_after_play_ms += e.dwell_after_play_ms || 0;
        if (x.first_exposure_ms === null) x.first_exposure_ms = e.raw_ms;
        x.order.push(e.t);
        break;
      case 'play_intent': x.play = true; break;
      case 'like': x.liked = true; break;
      case 'unlike': x.liked = false; break;
      case 'save': x.saved = true; break;
      case 'unsave': x.saved = false; break;
      case 'share': x.shared = true; break;
      case 'not_interested': x.not_interested = true; break;
      case 'caption': x.caption = true; break;
      case 'creator': x.creator = true; break;
      case 'source': x.source = true; break;
      case 'embed_failed': x.failed = true; break;
      case 'embed_ready': x.ready = true; x.failed = false; break;
      case 'revisit': x.revisits++; break;
    }
  }
  for (const r of reels) {
    const x = f[r.id];
    Object.assign(x, overrides[r.id] || {});
    const len = (r.length_s || 30) * 1000;
    x.seen = x.exposures > 0;
    x.usable = x.seen && x.ready && !x.failed;           // broken embeds never count as engagement
    x.completion = x.play ? Math.min(1, x.dwell_after_play_ms / len) : 0;
    x.dwell_ratio = Math.min(2, x.dwell_ms / len);
    x.fast_skip = x.usable && !x.play && x.dwell_ms < FAST_SKIP_MS && !x.liked && !x.saved;
    x.long_dwell = x.dwell_ms > LONG_DWELL_RATIO * len;
    x.explicit = x.liked || x.saved || x.shared || x.not_interested;
  }
  return f;
}

// Session-level behaviour: pace, decision speed, attention trend.
export function sessionFeatures(events, reels, feats) {
  const navs = events.filter(e => e.type === 'nav' && e.from);
  const gaps = navs.map(e => e.gap_ms).filter(g => g > 0);
  const ordered = reels.map(r => feats[r.id]).filter(x => x.first_index !== null)
    .sort((a, b) => a.first_index - b.first_index);
  const usable = ordered.filter(x => x.usable);
  const half = Math.floor(usable.length / 2);
  const mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const firstHalf = mean(usable.slice(0, half).map(x => x.dwell_ms));
  const secondHalf = mean(usable.slice(half).map(x => x.dwell_ms));
  const skips = usable.filter(x => x.fast_skip);
  return {
    seen: ordered.length,
    usable: usable.length,
    failed: ordered.filter(x => x.failed).length,
    total_dwell_ms: usable.reduce((s, x) => s + x.dwell_ms, 0),
    median_gap_ms: median(gaps),
    gaps,
    skip_rate: usable.length ? skips.length / usable.length : 0,
    median_skip_decision_ms: median(skips.map(x => x.first_exposure_ms || 0)),
    plays: usable.filter(x => x.play).length,
    likes: usable.filter(x => x.liked).length,
    saves: usable.filter(x => x.saved).length,
    shares: usable.filter(x => x.shared).length,
    revisits: usable.filter(x => x.revisits > 0).length,
    trend: firstHalf && secondHalf ? (secondHalf - firstHalf) / firstHalf : 0,
    first_half_ms: firstHalf, second_half_ms: secondHalf,
    hidden_events: events.filter(e => e.type === 'hidden').length,
  };
}

export function median(a) {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
