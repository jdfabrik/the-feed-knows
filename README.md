# The Feed Knows

A mobile-first, Reels-style prototype. You scroll 40 real Instagram reels, and then it shows the content-interest profile it built from that one session: ranked interests with confidence levels, the evidence behind each guess, counterfactuals, and where it's probably wrong.

## Run it

```bash
cd the-feed-knows
python3 -m http.server 8000
```

Open http://localhost:8000. It must be served over http, because Instagram embeds refuse `file://`. On a phone on the same Wi-Fi, use `http://<your-mac's-LAN-IP>:8000`.

## What's in it

| Path | What |
|---|---|
| `index.html`, `styles.css` | Screens: disclosure → feed → guess → reveal |
| `js/tracker.js` | Event capture to `localStorage` (`tfk:` keys only) |
| `js/features.js` | Event log → per-reel and per-session features (pure) |
| `js/profile.js` | Scoring, shrinkage, bootstrap confidence, convergence, influence, next-feed preview (pure) |
| `js/analysis.js` | Reveal page and hand-drawn SVG charts |
| `data/reels.json` | The 40 reels: creator, source URL, labels, length, viral evidence |
| `data/signals.json` | Meta-documented signals vs demo heuristics vs not observable, with sources |
| `data/sample-session.json` | Labelled, made-up session for no-tracking mode (`scripts/make-sample.mjs`) |
| `scripts/` | Embed checker, duration probe, reel assembler (how the data was verified) |
| `tests/` | `unit.mjs` (scoring) and `flow.spec.mjs` (end to end, desktop Chromium + mobile WebKit) |

## Tests

```bash
npm install          # Playwright only
node tests/unit.mjs
node tests/flow.spec.mjs   # needs the server running
```

The flow test stubs Instagram: each fake embed posts the same `MEASURE` message as the real one, and two reels are made to fail. That makes the run deterministic.

## How tracking works, and its limits

- Instagram's embed sends no play, pause or time events. "Watch time" here is **dwell**: time a reel's card was on screen while the tab was visible, the page or player had focus, the embed had rendered, and there was input in the last 15 s. After a tap into the player, the idle allowance stretches to the clip's length.
- **Play intent** = focus moved into that reel's iframe, meaning the viewer tapped the player. It proves a tap, not playback.
- **Ready vs broken**: Instagram's embed page posts `MEASURE` to its parent once a post renders. Removed or private posts never send it. A reel with no `MEASURE` within 10 s is shown as unavailable, and it never counts toward the profile.
- 4 of the 40 reels can't play inline (usually licensed music). Their cards say "plays on Instagram only".
- The weights are demo values, explained in plain English on the reveal. Meta documents signal types, not weights.
- No demographics or sensitive traits are inferred, by design.

## Viral evidence

`viral.status = "verified"` means the like count read from the official embed (on 2026-12-08, or 2026-12-14 for the 20 reels swapped in for US-viral picks) was at least 250K, **or** a news article reported at least 1M views and the article's subject matched the embed's creator. Everything else is labelled "unverified" on the card. Counts change over time.

## Privacy

There's no login, no analytics and no scraping. Interaction data stays in this browser's `localStorage`. "Reset" deletes it, and sample mode writes nothing. The only third-party requests are Instagram's own embeds, which Instagram sees like any embed.
