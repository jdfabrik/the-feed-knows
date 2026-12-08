// Loads each candidate's official Instagram embed inside a local page and records whether it renders.
// Usage: node scripts/check-embeds.mjs candidates.json out.json   (local server must be running on :8000)
import { chromium } from 'playwright';
import { readFileSync, writeFileSync } from 'node:fs';
const [, , inFile, outFile] = process.argv;
const cands = JSON.parse(readFileSync(inFile, 'utf8'));
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 420, height: 900 } });
const out = [];
async function check(c) {
  const m = c.url.match(/instagram\.com\/(reel|p)\/([^/?#]+)/);
  if (!m) return { ...c, ok: false, why: 'bad url' };
  const [, kind, code] = m;
  const page = await ctx.newPage();
  try {
    await page.goto('http://localhost:8000/scripts/blank.html');
    await page.evaluate(() => { window.__measure = null; addEventListener('message', e => { try { const d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; if (d?.type === 'MEASURE') window.__measure = d.details; } catch {} }); });
    await page.evaluate(src => { const f = document.createElement('iframe'); f.src = src; f.style.cssText = 'width:400px;height:860px;border:0'; document.body.appendChild(f); },
      `https://www.instagram.com/${kind}/${code}/embed/captioned/`);
    let measure = null;
    for (let i = 0; i < 24 && !measure; i++) { await page.waitForTimeout(500); measure = await page.evaluate(() => window.__measure); }
    const frame = page.frames().find(f => f.url().includes('/embed'));
    let info = {};
    if (frame) info = await frame.evaluate(() => ({
      text: document.body.innerText.slice(0, 400),
      user: document.querySelector('.UsernameText, .Username, a.Username')?.textContent?.trim() || null,
      video: !!document.querySelector('video, .EmbeddedMediaVideo, [class*="Video"]'),
      img: !!document.querySelector('img.EmbeddedMediaImage, .EmbeddedMedia img'),
      unavailable: /isn.t available|unavailable|may have been removed|This post is|private/i.test(document.body.innerText),
    })).catch(e => ({ err: String(e) }));
    return { ...c, kind, shortcode: code, ok: !!measure && !info.unavailable, measure, ...info };
  } catch (e) { return { ...c, ok: false, why: String(e) }; }
  finally { await page.close(); }
}
for (let i = 0; i < cands.length; i += 4) {
  const batch = await Promise.all(cands.slice(i, i + 4).map(check));
  out.push(...batch);
  batch.forEach(r => console.log(r.ok ? 'OK  ' : 'FAIL', r.shortcode || r.url, r.user || '', r.measure?.height || '', r.unavailable ? 'unavailable' : '', r.video ? 'video' : (r.img ? 'img' : '')));
}
writeFileSync(outFile, JSON.stringify(out, null, 1));
await browser.close();
