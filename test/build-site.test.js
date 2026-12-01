import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stamp } from '../scripts/build-site.mjs';

test('stamps local scripts and stylesheets in HTML only', () => {
  const html = '<link rel="stylesheet" href="css/site.css">\n<script type="module" src="js/player-page.js"></script>\n<a href="player.html">x</a>\n<link href="https://fonts.example/x.css">';
  assert.equal(
    stamp(html, '.html', 'abc'),
    '<link rel="stylesheet" href="css/site.css?v=abc">\n<script type="module" src="js/player-page.js?v=abc"></script>\n<a href="player.html">x</a>\n<link href="https://fonts.example/x.css">',
  );
});

test('stamps the tab and home-screen icons so a new logo is never served from cache', () => {
  const html = '<link rel="icon" href="favicon.svg" type="image/svg+xml">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">';
  assert.equal(stamp(html, '.html', 'abc'), '<link rel="icon" href="favicon.svg?v=abc" type="image/svg+xml">\n<link rel="apple-touch-icon" href="apple-touch-icon.png?v=abc">');
});

test('stamps relative module imports and JSON paths in JS', () => {
  const js = [
    "import { a } from './api.js';",
    "import { b } from \"../js/comps.js\";",
    "const m = await import('./tabs.js');",
    "fetch('config/rules.json'); get('data/shl-history.json');",
    "fetch(`data/search-index.json`);",
    "const url = 'https://portal.simulationhockey.com/api/v1/player';",
  ].join('\n');
  assert.equal(stamp(js, '.js', 'v1'), [
    "import { a } from './api.js?v=v1';",
    "import { b } from \"../js/comps.js?v=v1\";",
    "const m = await import('./tabs.js?v=v1');",
    "fetch('config/rules.json?v=v1'); get('data/shl-history.json?v=v1');",
    "fetch(`data/search-index.json?v=v1`);",
    "const url = 'https://portal.simulationhockey.com/api/v1/player';",
  ].join('\n'));
});

test('every top-level page is published', async () => {
  const { readdirSync } = await import('node:fs');
  const { SITE_FILES } = await import('../scripts/build-site.mjs');
  const pages = readdirSync(new URL('..', import.meta.url)).filter((f) => f.endsWith('.html') && !f.startsWith('_'));
  for (const p of pages) assert.ok(SITE_FILES.includes(p), `${p} is missing from SITE_FILES in scripts/build-site.mjs`);
});

test('JSON paths can carry their own content version', () => {
  const js = "get('data/nhl-history.json'); get('config/comps.json'); import('./a.js');";
  const v = (p) => (p === 'data/nhl-history.json' ? 'h123' : 'sha');
  assert.equal(stamp(js, '.js', 'sha', v), "get('data/nhl-history.json?v=h123'); get('config/comps.json?v=sha'); import('./a.js?v=sha');");
});
