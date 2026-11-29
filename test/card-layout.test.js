import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FORMATS, cardLayout, fitText } from '../js/card-layout.js';

const inside = (r, w, h) => r.x >= 0 && r.y >= 0 && r.x + r.w <= w + 0.001 && r.y + r.h <= h + 0.001;
const overlap = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('every block fits on the canvas without overlapping, for every format and count', () => {
  for (const fmt of Object.keys(FORMATS)) {
    for (let n = 1; n <= 6; n++) {
      const L = cardLayout(fmt, ['a', 'b', 'c', 'd', 'e', 'f'].slice(0, n));
      const blocks = [L.header, L.keys, L.footer, ...L.sections];
      for (const b of blocks) assert.ok(inside(b, L.w, L.h), `${fmt} n=${n}: ${JSON.stringify(b)}`);
      for (let i = 0; i < blocks.length; i++) {
        for (let j = i + 1; j < blocks.length; j++) {
          assert.ok(!overlap(blocks[i], blocks[j]), `${fmt} n=${n}: blocks ${i} and ${j} overlap`);
        }
      }
      for (const s of L.sections) assert.ok(s.h > 120, `${fmt} n=${n}: section too short (${s.h})`);
    }
  }
});

test('sections beyond the format maximum are dropped; an odd one out spans the width', () => {
  const wide = cardLayout('wide', ['a', 'b', 'c']);
  assert.deepEqual(wide.sections.map((s) => s.key), ['a', 'b']);
  assert.deepEqual(wide.dropped, ['c']);
  const sq = cardLayout('square', ['a', 'b', 'c']);
  assert.equal(sq.sections[2].w, sq.keys.w); // full width
  assert.equal(sq.sections[0].w, sq.sections[1].w);
});

test('text is shortened with an ellipsis to fit', () => {
  const measure = (t) => t.length * 10;
  assert.equal(fitText('Short', 100, measure), 'Short');
  assert.equal(fitText('A much longer player name', 100, measure), 'A much lo…');
});

import { contrast, themeFor } from '../js/card-draw.js';

test('team theme uses team colors that read on the card, with fallbacks', () => {
  const sfp = themeFor('team', { primary: '#360854', secondary: '#d4af37', text: '#ffffff' });
  assert.equal(sfp.band, '#360854');
  assert.equal(sfp.bandInk, '#ffffff');
  assert.equal(sfp.accent, '#360854'); // dark purple reads on the light panels
  assert.equal(sfp.stripe, '#d4af37');
  // Cincinnati: near-white primary can't be a chart color; its red secondary can.
  const cin = themeFor('team', { primary: '#dedede', secondary: '#c70f2e', text: '#86bde0' });
  assert.equal(cin.accent, '#c70f2e');
  assert.equal(cin.bandInk, '#0b0b0b'); // light-blue text is unreadable on near-white
  assert.ok(contrast(cin.accent, cin.panel) >= 3);
  // No team colors: the light theme.
  assert.equal(themeFor('team', null).band, themeFor('light').band);
});
