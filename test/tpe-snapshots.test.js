import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyPace, gainOver, mergeSnapshot, playerSeries, updateIndex } from '../js/tpe-snapshots.js';

test('snapshots merge by day, keep pid order, and replace a re-run day', () => {
  let f = mergeSnapshot(null, '2026-11', '2026-11-28', [{ pid: 5, tpe: 100 }, { pid: 2, tpe: 300 }]);
  assert.deepEqual(f.pids, [5, 2]);
  f = mergeSnapshot(f, '2026-11', '2026-11-29', [{ pid: 2, tpe: 310 }, { pid: 9, tpe: 155 }]); // 5 inactive now
  assert.deepEqual(f.pids, [5, 2, 9]);
  assert.deepEqual(f.days['2026-11-29'], [null, 310, 155]);
  f = mergeSnapshot(f, '2026-11', '2026-11-29', [{ pid: 2, tpe: 312 }]); // same-day re-run
  assert.deepEqual(f.days['2026-11-29'], [null, 312]); // trailing nulls trimmed
  assert.deepEqual(f.days['2026-11-28'], [100, 300]);
});

test('index tracks months and the first/last day', () => {
  let i = updateIndex(null, '2026-11', '2026-11-29');
  i = updateIndex(i, '2026-12', '2026-12-01');
  i = updateIndex(i, '2026-11', '2026-11-30');
  assert.deepEqual(i, { months: ['2026-11', '2026-12'], first: '2026-11-29', last: '2026-12-01' });
});

test('player series spans months; gains and pace', () => {
  const nov = { pids: [7], days: { '2026-11-24': [1000], '2026-11-30': [1030] } };
  const dec = { pids: [3, 7], days: { '2026-12-01': [50, 1040], '2026-12-08': [55, 1070] } };
  const s = playerSeries([dec, nov], 7);
  assert.deepEqual(s.map((p) => p.date), ['2026-11-24', '2026-11-30', '2026-12-01', '2026-12-08']);
  assert.deepEqual(gainOver(s, 7), { gain: 30, from: '2026-12-01', to: '2026-12-08', days: 7 });
  assert.equal(gainOver(s, 30), null); // history doesn't reach back 30 days
  assert.equal(dailyPace(s), 70 / 14);
  assert.equal(gainOver([{ date: '2026-12-08', tpe: 5 }], 7), null);
});

import { compactMonth, isoWeek, monthsToCompact } from '../js/tpe-snapshots.js';

test('ISO weeks start on Monday', () => {
  assert.equal(isoWeek('2026-11-29'), '2026-W48'); // Sunday
  assert.equal(isoWeek('2026-11-30'), '2026-W49'); // Monday
  assert.equal(isoWeek('2027-01-01'), '2026-W53'); // belongs to the last week of 2026
});

test('old months thin to the last day of each week plus the month end', () => {
  const days = {};
  for (let d = 1; d <= 30; d++) days[`2026-11-${String(d).padStart(2, '0')}`] = [d];
  const c = compactMonth({ month: '2026-11', pids: [1], days });
  // Sundays (week ends) 1, 8, 15, 22, 29 plus month end 30.
  assert.deepEqual(Object.keys(c.days), ['2026-11-01', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-11-30']);
  assert.equal(c.resolution, 'weekly');
  assert.equal(compactMonth(c), c); // already thinned: unchanged
});

test('months older than the daily window are selected for thinning', () => {
  assert.deepEqual(monthsToCompact(['2026-09', '2026-10', '2026-11', '2026-12', '2027-01'], '2027-01', 3), ['2026-09', '2026-10']);
  assert.deepEqual(monthsToCompact(['2026-11'], '2026-11', 3), []);
});
