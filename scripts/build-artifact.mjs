// Builds dist-artifact/: the shareable link-out version (Claude artifacts block third-party iframes).
import { mkdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
const root = new URL('../', import.meta.url), out = new URL('../dist-artifact/', import.meta.url);
rmSync(out, { recursive: true, force: true });
for (const d of ['', 'js/', 'data/']) mkdirSync(new URL(d, out), { recursive: true });
const html = readFileSync(new URL('index.html', root), 'utf8').replace('<html lang="en">', '<html lang="en" data-mode="linkout">');
if (!html.includes('data-mode="linkout"')) throw new Error('mode flag not set');
writeFileSync(new URL('index.html', out), html);
const files = ['styles.css', 'js/feed.js', 'js/tracker.js', 'js/features.js', 'js/profile.js', 'js/analysis.js', 'data/reels.json', 'data/signals.json', 'data/sample-session.json'];
for (const f of files) copyFileSync(new URL(f, root), new URL(f, out));
console.log('built dist-artifact with', files.length + 1, 'files');
