// Link-out build: posters render, no Instagram requests, "Watch" + time away is credited, results render.
import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const BASE = 'http://localhost:8000/dist-artifact/';
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices['Pixel 7'] });
const page = await ctx.newPage();
const igRequests = [], errors = [];
page.on('request', r => { if (/instagram\.com/.test(r.url())) igRequests.push(r.url()); });
page.on('pageerror', e => errors.push(e.message));
ctx.on('page', p => p.route('**/*', r => r.abort()));   // popups to Instagram: don't actually load
await page.goto(BASE);
assert.ok((await page.textContent('#intro')).includes('time away'), 'link-out disclosure shown');
await page.click('#btn-start');
await page.waitForSelector('.card[data-index="0"] .poster-play');
const set = v => page.evaluate(v => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }, v);
for (let i = 0; i < 40; i++) {
  await page.waitForFunction(n => window.__tfk.index === n, i);
  const card = page.locator(`.card[data-index="${i}"]`);
  assert.equal(await card.getAttribute('data-embed'), 'ready');
  if (i % 4 === 1) {                      // open on Instagram, be away 3s, come back
    await card.locator('.poster-play').click();
    await set('hidden'); await page.waitForTimeout(3000); await set('visible');
    await card.locator('[data-act="like"]').click();
  } else await page.waitForTimeout(i % 4 === 0 ? 300 : 1500);
  await page.locator(`.card[data-index="${i}"] [data-act="next"]`).click();
  await page.waitForTimeout(450);
}
const ev = await page.evaluate(() => JSON.parse(localStorage.getItem('tfk:events')));
const returned = ev.filter(e => e.type === 'returned');
assert.equal(returned.length, 10, 'time away logged for each opened reel');
assert.ok(returned.every(e => e.away_ms >= 2900), 'away time measured');
const ends = ev.filter(e => e.type === 'exposure_end' && returned.some(r => r.reel === e.reel));
assert.ok(ends.every(e => e.dwell_after_play_ms >= 2900 && e.dwell_ms < e.raw_ms), 'away time credited as watching, not on-screen dwell');
await page.click('#btn-end'); await page.click('#btn-skip-guess');
await page.waitForSelector('#reveal .rank li');
assert.ok(await page.locator('#reveal svg.chart').count() >= 6);
await page.click('[data-a="download"]');
await page.screenshot({ path: 'tests/out/linkout-reveal.png', fullPage: true });
assert.deepEqual(igRequests, [], 'no Instagram requests from the page itself');
assert.deepEqual(errors, []);
console.log(`linkout: OK (${returned.length} returns, ${ev.length} events)`);
await browser.close();
