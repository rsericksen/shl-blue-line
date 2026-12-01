#!/usr/bin/env node
// Layout check: opens pages in headless Chrome at real phone/tablet/desktop sizes (DevTools
// protocol device emulation; plain --window-size can't go below ~500px), saves full-page
// screenshots and reports common phone problems:
//   - horizontal overflow (page wider than the screen) and the elements causing it
//   - tap targets smaller than 32px tall (links inside running text are skipped)
//   - text smaller than 12px
// Needs the dev server: `npm run serve` (port 8000), then
//   node scripts/layout-check.mjs [--out dir] [--pages index.html,player.html?pid=2435] [--widths 390,768,1280]
// Chrome path: $CHROME, else the macOS default.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const arg = (name, def) => { const i = process.argv.indexOf(`--${name}`); return i >= 0 ? process.argv[i + 1] : def; };
const BASE = arg('base', 'http://localhost:8000/');
const OUT = arg('out', join(tmpdir(), 'blue-line-layout'));
const PAGES = arg('pages', [
  'index.html', 'player.html?pid=2435#outlook', 'player.html?pid=2435#stats', 'player.html?pid=2435#projection',
  'player.html?pid=2435#card', 'player.html?pid=2630#outlook', 'teams.html', 'team.html?team=12#overview',
  'team.html?team=12#players', 'team.html?team=12#future', 'team.html?team=12#history', 'leaders.html',
  'guide.html', 'whats-new.html',
].join(',')).split(',');
const WIDTHS = arg('widths', '390,768,1280').split(',').map(Number);
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const WAIT = Number(arg('wait', '7000'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
mkdirSync(OUT, { recursive: true });

const port = 9300 + Math.floor(Math.random() * 500);
const chrome = spawn(CHROME, ['--headless=new', '--disable-gpu', `--remote-debugging-port=${port}`,
  `--user-data-dir=${mkdtempSync(join(tmpdir(), 'cdp-'))}`, 'about:blank'], { stdio: 'ignore' });
let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page'); } catch { /* starting */ }
}
if (!target) { chrome.kill(); throw new Error('Chrome did not start (set $CHROME?)'); }
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let seq = 0;
const pending = new Map();
ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
const send = (method, params = {}) => new Promise((r) => { const id = ++seq; pending.set(id, r); ws.send(JSON.stringify({ id, method, params })); });

// Runs in the page: returns the problems found.
const PROBE = `(() => {
  const vw = document.documentElement.clientWidth;
  const label = (el) => {
    let s = el.tagName.toLowerCase();
    if (el.id) s += '#' + el.id;
    else if (el.classList.length) s += '.' + [...el.classList].slice(0, 2).join('.');
    const t = (el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30);
    return t ? s + ' "' + t + '"' : s;
  };
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  // Overflow: elements sticking out past the right edge, outside horizontal scrollers.
  const scrolls = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
  const overflow = [];
  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el) || scrolls(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.right > vw + 1) overflow.push(label(el) + ' right=' + Math.round(r.right));
  }
  // Tap targets: buttons, inputs, links outside running text.
  const small = [];
  for (const el of document.querySelectorAll('a[href], button, input, select, summary, [role="tab"], [tabindex="0"]')) {
    if (!visible(el)) continue;
    if (el.tagName === 'A' && el.closest('p, dd, li > span, td, .detail') && !el.closest('nav, .results')) continue;
    const r = el.getBoundingClientRect();
    if (r.height < 32 && el.tagName !== 'INPUT') small.push(label(el) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  // Tiny text.
  const tiny = new Set();
  for (const el of document.body.querySelectorAll('*')) {
    if (!visible(el) || el.closest('svg')) continue;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (own && parseFloat(getComputedStyle(el).fontSize) < 12) tiny.add(label(el) + ' ' + getComputedStyle(el).fontSize);
  }
  return { scrollWidth: document.documentElement.scrollWidth, vw, overflow: overflow.slice(0, 8), small: small.slice(0, 12), smallCount: small.length, tiny: [...tiny].slice(0, 8) };
})()`;

const report = [];
for (const w of WIDTHS) {
  const mobile = w < 900;
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: mobile ? 844 : 900, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  for (const page of PAGES) {
    await send('Page.navigate', { url: BASE + page });
    await sleep(WAIT);
    const r = (await send('Runtime.evaluate', { expression: PROBE, returnByValue: true })).result?.result?.value;
    const name = `${w}-${page.replace(/[^\w]+/g, '_')}.png`;
    const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
    if (shot.result?.data) writeFileSync(join(OUT, name), Buffer.from(shot.result.data, 'base64'));
    report.push({ width: w, page, ...r });
    const flags = [r.scrollWidth > r.vw ? `OVERFLOW ${r.scrollWidth}px` : null, r.smallCount ? `${r.smallCount} small targets` : null, r.tiny.length ? `${r.tiny.length} tiny text` : null].filter(Boolean);
    console.log(`${String(w).padStart(4)} ${page.padEnd(36)} ${flags.join(' · ') || 'ok'}`);
  }
}
writeFileSync(join(OUT, 'report.json'), JSON.stringify(report, null, 2));
console.log(`\nScreenshots and report.json in ${OUT}`);
ws.close();
chrome.kill();
