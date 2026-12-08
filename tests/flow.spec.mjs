// End-to-end: full 40-reel flow on desktop Chromium and mobile WebKit.
// Instagram is stubbed (each embed posts MEASURE like the real one) so runs are deterministic;
// two reels are made to fail. Run with the server up: python3 -m http.server 8000
import { chromium, webkit, devices } from 'playwright';
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://localhost:8000/';
const FAIL = new Set([3, 17]);         // reel indexes whose embeds get aborted
const results = [];

async function stubInstagram(page, reels) {
  await page.route(/instagram\.com/, async route => {
    const url = route.request().url();
    const i = reels.findIndex(r => url.includes(`/${r.shortcode}/`));
    if (FAIL.has(i)) return route.abort();
    await route.fulfill({ contentType: 'text/html', body: `<!doctype html><body style="margin:0;background:#222;color:#fff;font:14px sans-serif">
      <button id="v" style="width:100%;height:100vh">stub reel ${i + 1}</button>
      <script>setTimeout(()=>parent.postMessage(JSON.stringify({type:'MEASURE',details:{height:700}}),'*'),150)</script></body>` });
  });
}

const events = page => page.evaluate(() => JSON.parse(localStorage.getItem('tfk:events') || '[]'));
const wait = ms => new Promise(r => setTimeout(r, ms));

async function run(name, browserType, ctxOpts) {
  const browser = await browserType.launch();
  const ctx = await browser.newContext(ctxOpts);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/instagram|ERR_FAILED|net::/.test(m.text())) errors.push(m.text()); });
  const reels = await (await fetch(BASE + 'data/reels.json')).json();
  assert.equal(reels.length, 40, '40 reels in data');
  await stubInstagram(page, reels);
  await page.goto(BASE);
  await page.click('#btn-start');
  await page.waitForSelector('#feed-screen.active');
  const next = async () => { await page.keyboard.press('ArrowDown'); await wait(450); };
  const cur = () => page.evaluate(() => window.__tfk.index);

  for (let i = 0; i < 40; i++) {
    await page.waitForFunction(n => window.__tfk.index === n, i, { timeout: 5000 });
    const card = page.locator(`.card[data-index="${i}"]`);
    if (FAIL.has(i)) {
      await card.locator('.fallback').waitFor({ timeout: 13000 });       // fallback appears, keep scrolling
    } else {
      await page.waitForFunction(n => document.querySelector(`.card[data-index="${n}"]`).dataset.embed === 'ready', i, { timeout: 5000 });
    }
    const kind = i % 5;
    if (FAIL.has(i)) { await wait(1500); }
    else if (kind === 0) { await wait(300); }                          // fast skip
    else if (kind === 1) {                                              // tap into player, watch, like
      await card.locator('iframe').click(); await wait(2500);
      await page.locator('#feed').focus();
      await card.locator('[data-act="like"]').click();
    }
    else if (kind === 2) { await wait(2200); }                         // watch without tapping
    else if (kind === 3) { await card.locator('[data-act="save"]').click(); await wait(800); }
    else { await wait(1600); }
    if (i === 10) {                                                     // rewatch: go back one, then forward
      await page.keyboard.press('ArrowUp'); await wait(900);
      await page.keyboard.press('ArrowDown'); await wait(450);
    }
    if (i === 12) {                                                     // background tab: dwell must stop
      const before = await page.evaluate(() => window.__tfk.tracker.current().dwell);
      await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
      await wait(1500);
      const during = await page.evaluate(() => window.__tfk.tracker.current().dwell);
      await page.evaluate(() => { Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
      assert.ok(during - before < 400, `hidden tab added ${during - before}ms of dwell`);
    }
    await next();
  }
  await page.waitForFunction(() => window.__tfk.index === 40);
  assert.equal(await page.textContent('#progress-text'), '40 of 40');

  const ev = await events(page);
  const ends = ev.filter(e => e.type === 'exposure_end');
  const failedIds = [...FAIL].map(i => reels[i].id);
  assert.ok(ev.filter(e => e.type === 'embed_failed').length >= 2, 'failed embeds logged');
  for (const id of failedIds) assert.ok(ends.filter(e => e.reel === id).every(e => e.embed === 'failed' && e.dwell_ms === 0), `failed reel ${id} has zero dwell`);
  assert.ok(ev.some(e => e.type === 'revisit'), 'revisit logged');
  const plays = ev.filter(e => e.type === 'play_intent').length;
  assert.ok(plays >= 6, `play intents logged (${plays})`);
  assert.equal(ev.filter(e => e.type === 'like').length, 8, 'likes logged');
  assert.ok(ev.filter(e => e.type === 'save').length >= 6, 'saves logged');
  assert.ok(ev.some(e => e.type === 'hidden') && ev.some(e => e.type === 'visible'), 'visibility logged');

  // Idle cap: on a fresh card, no input for 20s (fake clock) → dwell stops at ~15s.
  // (checked separately below on a new page for isolation)

  // Guess → reveal
  await page.click('#btn-end');
  await page.waitForSelector('#guess-screen.active');
  for (const k of ['food', 'animals', 'music']) await page.click(`.chip[data-k="${k}"]`);
  await page.click('#btn-reveal');
  await page.waitForSelector('#reveal.active .rank li');
  const text = await page.textContent('#reveal-root');
  assert.ok(text.includes('You vs the model'), 'guess comparison shown');
  assert.ok(text.includes('Where it might be wrong'));
  assert.ok(text.includes('failed to load'), 'failed reels mentioned');
  assert.ok(!/\b(your age|your gender|you are (male|female))\b/i.test(text), 'no demographic inference');

  // Why panel
  await page.locator('button.why').first().click();
  await page.waitForSelector('.whybox');

  // Undo like → profile recalculates; redo → returns
  const snapshot = () => page.$$eval('.rank li .pct', els => els.map(e => e.textContent).join(','));
  const before = await snapshot();
  const boxes = page.locator('.toggles input[data-flag="liked"]');
  const nLikes = await boxes.count();
  for (let k = 0; k < nLikes; k++) await page.locator('.toggles input[data-flag="liked"]').nth(k).uncheck();
  const after = await snapshot();
  assert.notEqual(after, before, 'undoing likes changes the profile');
  for (let k = 0; k < nLikes; k++) await page.locator('.toggles input[data-flag="liked"]').nth(k).check();
  assert.equal(await snapshot(), before, 'redoing likes restores the profile');

  // Charts rendered
  assert.ok(await page.locator('#reveal-root svg.chart').count() >= 6, 'charts rendered');
  await page.screenshot({ path: `tests/out/${name}-reveal.png`, fullPage: true });

  // Reset
  await page.click('[data-a="reset"]');
  await page.waitForSelector('#intro.active');
  const keys = await page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith('tfk:')));
  assert.deepEqual(keys, [], 'reset clears all tfk: keys');

  // Sample mode writes nothing
  await page.click('#btn-sample');
  await page.waitForSelector('#feed-screen.active');
  await wait(800); await next(); await next();
  await page.click('#btn-finish');
  await page.click('#btn-skip-guess');
  await page.waitForSelector('.sample-banner');
  const sampleKeys = await page.evaluate(() => localStorage.getItem('tfk:events'));
  assert.equal(sampleKeys, null, 'sample mode stores no events');

  assert.deepEqual(errors, [], 'no page errors');
  await browser.close();
  results.push(`${name}: OK (${ends.length} exposures, ${plays} play taps)`);
}

async function idleCheck() {
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const reels = await (await fetch(BASE + 'data/reels.json')).json();
  await stubInstagram(page, reels);
  await page.clock.install();
  await page.goto(BASE);
  await page.click('#btn-start');
  await page.clock.runFor(1000);
  await page.waitForFunction(() => document.querySelector('.card[data-index="0"]').dataset.embed === 'ready');
  await page.clock.runFor(30000);                         // 30s with no input
  const dwell = await page.evaluate(() => window.__tfk.tracker.current().dwell);
  assert.ok(dwell <= 16000 && dwell >= 13000, `idle cap: dwell ${dwell}ms after 30s idle`);
  await browser.close();
  results.push(`idle cap: OK (${Math.round(dwell)}ms counted of 30s idle)`);
}

import { mkdirSync } from 'node:fs';
mkdirSync('tests/out', { recursive: true });
await run('desktop-chromium', chromium, { viewport: { width: 1280, height: 800 } });
await run('mobile-webkit', webkit, { ...devices['iPhone 13'] });
await idleCheck();
console.log(results.join('\n'));
