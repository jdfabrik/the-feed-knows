// Opens each embed directly, presses play muted, reads <video>.duration. Usage: node scripts/probe-duration.mjs CODE[:kind] ...
import { chromium } from 'playwright';
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
const out = {};
async function probe(arg) {
  const [code, kind = 'reel'] = arg.split(':');
  const page = await ctx.newPage();
  try {
    await page.goto(`https://www.instagram.com/${kind}/${code}/embed/captioned/`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1500);
    await page.mouse.click(210, 350);
    let d = null;
    for (let i = 0; i < 16 && !d; i++) { await page.waitForTimeout(500); d = await page.evaluate(() => { const v = document.querySelector('video'); return v && isFinite(v.duration) ? v.duration : null; }); }
    out[code] = d ? Math.round(d) : null;
  } catch (e) { out[code] = null; } finally { await page.close(); }
}
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 5) await Promise.all(args.slice(i, i + 5).map(probe));
console.log(JSON.stringify(out));
await browser.close();
