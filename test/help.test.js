import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fillText, findHelp } from '../js/help.js';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const help = JSON.parse(read('config/help.json'));
const comps = JSON.parse(read('config/comps.json'));
const guide = read('guide.html');

test('every help item is complete, links to a real Guide section, and fills its numbers', () => {
  const keys = new Set();
  for (const it of help.items) {
    assert.ok(it.key && it.title && it.text && it.match?.length, `incomplete: ${JSON.stringify(it).slice(0, 60)}`);
    assert.ok(!keys.has(it.key), `duplicate key ${it.key}`);
    keys.add(it.key);
    if (it.guide) assert.ok(guide.includes(`id="${it.guide.slice(1)}"`), `${it.key}: no section ${it.guide} in guide.html`);
    assert.doesNotMatch(fillText(it.text, comps), /\{\w+\}/, `${it.key}: unfilled placeholder`);
  }
});

test('labels find their help; numbers come from the model settings', () => {
  assert.equal(findHelp(help.items, 'Projected outcome')?.key, 'outcome');
  assert.equal(findHelp(help.items, 'Season score by SHL year')?.key, 'seasonScore');
  assert.equal(findHelp(help.items, 'S91 so far plays like')?.key, 'playsLike');
  assert.equal(findHelp(help.items, 'Drafted'), null);
  const outcome = fillText(findHelp(help.items, 'Career outcome').text, comps);
  assert.ok(outcome.includes(`Star ${comps.outcomes.productionThresholds.star}+`));
});
