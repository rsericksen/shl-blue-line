import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { entries } = JSON.parse(readFileSync(new URL('../data/changelog.json', import.meta.url)));

test('patch notes are well formed and newest first', () => {
  assert.ok(entries.length > 0);
  const versions = new Set();
  for (const e of entries) {
    assert.match(e.version, /^\d+\.\d+(\.\d+)?$/, `version ${e.version}`);
    assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, `date ${e.date}`);
    assert.ok(e.title && e.items.length, `entry ${e.version} needs a title and items`);
    assert.ok(!versions.has(e.version), `duplicate version ${e.version}`);
    versions.add(e.version);
  }
  const num = (v) => v.split('.').map(Number).reduce((a, b) => a * 1000 + b, 0);
  for (let i = 1; i < entries.length; i++) {
    assert.ok(num(entries[i - 1].version) > num(entries[i].version), 'newest version first');
    assert.ok(entries[i - 1].date >= entries[i].date, 'newest date first');
  }
});
