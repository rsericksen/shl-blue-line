import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachShlResults, debutTpeScale, linkJuniorToShl, prospectComps, styleProfile } from '../js/prospect.js';

const p = { juniorFromSeason: 53, juniorTpeWeight: 1, debutTpeWeight: 6, neverReachedAfter: 3, debutWindow: 5, debutMinPool: 3, showPlaysLike: 5 };
const cfg = {
  features: { skater: { p: 1 }, goalie: { svpct: 1 } }, latestSeasonWeight: 2, minOverlapShare: 0.5, neighbors: 30,
  outcomes: { order: ['star', 'solid', 'average', 'depth', 'short', 'developing'] }, prospect: p,
};
// Minimal prepared careers: rows {season, no, qualified, pct, tpe}.
const career = (id, name, first, pcts, extra = {}) => ({
  id, name, group: 'F', done: true, last: first + pcts.length - 1,
  rows: pcts.map((v, i) => ({ season: first + i, no: i + 1, qualified: v != null, pct: v == null ? {} : { p: v, tpe: 50 }, tpe: 200 + 100 * i })),
  ...extra,
});

test('junior careers link by portal pair first, then by a unique name in the right seasons', () => {
  const jr = new Map([[1, career(1, 'Ann Ice', 70, [50, 60])], [2, career(2, 'Bo Puck', 70, [50])], [3, career(3, 'Same Name', 70, [50])], [4, career(4, 'Cy Late', 60, [50])]]);
  const shl = new Map([
    [10, career(10, 'Totally Different', 72, [50])], // portal pair wins even with another name
    [20, career(20, 'Bó Puck', 71, [50])], // accent-insensitive name match
    [30, career(30, 'Same Name', 72, [50])], [31, career(31, 'Same Name', 72, [50])], // ambiguous: no link
    [40, career(40, 'Cy Late', 80, [50])], // starts long after junior: a different player
  ]);
  const link = linkJuniorToShl(jr, shl, [[1, 10], [99, null]]);
  assert.deepEqual([...link.entries()].sort(), [[1, 10], [2, 20]]);
});

test('debut TPE percentile compares with rookies of nearby seasons', () => {
  const shl = new Map([60, 61, 62, 63, 90].map((s, i) => [i, career(i, `R${i}`, s, [50])]));
  [...shl.values()].forEach((c, i) => { c.rows[0].tpe = [400, 600, 800, 1000, 5000][i]; });
  const pct = debutTpeScale(shl, p);
  assert.equal(pct(700, 61), 50); // 400, 600, 800, 1000 (+700): middle of five
  assert.equal(pct(null, 61), null);
});

test('SHL results: finished careers keep their outcome; never reaching the SHL counts as short only after a wait', () => {
  const jr = new Map([
    [1, career(1, 'Made It', 70, [80, 90])],
    [2, career(2, 'Gone', 70, [10])],
    [3, career(3, 'Recent', 89, [10])],
    [4, career(4, 'Still Playing', 75, [60])],
  ]);
  const shl = new Map([[10, career(10, 'Made It', 72, [90, 90, 90], { outcome: 'star' })], [40, career(40, 'Still Playing', 77, [50], { done: false, outcome: 'developing' })]]);
  attachShlResults(jr, shl, new Map([[1, 10], [4, 40]]), 91, p);
  assert.equal(jr.get(1).outcome, 'star');
  assert.equal(jr.get(1).debutTpe, 200);
  assert.equal(jr.get(2).outcome, 'short');
  assert.equal(jr.get(2).debutTpe, 200); // the TPE he left junior with
  assert.equal(jr.get(3).outcome, null); // left junior S89: may still debut
  assert.equal(jr.get(4).outcome, null); // SHL career not finished
});

test('prospect comps match junior years and debut TPE, skipping unresolved careers', () => {
  const target = career(100, 'Kid', 89, [70, 75]);
  const jr = new Map([
    [1, career(1, 'Twin Stats Low TPE', 60, [70, 75], { outcome: 'short', debutPct: 5 })],
    [2, career(2, 'Close Stats Same TPE', 60, [66, 78], { outcome: 'solid', debutPct: 60 })],
    [3, career(3, 'Unresolved', 60, [70, 75], { outcome: null, debutPct: 60 })],
    [4, career(4, 'Too Old', 40, [70, 75], { outcome: 'star', debutPct: 60 })],
  ]);
  const withTpe = prospectComps(target, 2, 60, jr, cfg);
  assert.deepEqual(withTpe.map((n) => n.career.id), [2, 1]); // TPE growth outweighs a small stat gap
  const statsOnly = prospectComps(target, 2, null, jr, cfg);
  assert.equal(statsOnly[0].career.id, 1);
  assert.equal(statsOnly[0].similarity, 100);
});

test('style profile averages qualified seasons, latest counting double, without TPE', () => {
  const c = career(1, 'X', 88, [30, null, 60]);
  assert.deepEqual(styleProfile(c, cfg), { p: 50 }); // (30 + 2*60) / 3
});

test('junior years count from the first season with enough games', () => {
  const c = career(1, 'Cameo', 87, [null, 60, 70]); // S87: a few games only
  attachShlResults(new Map([[1, c]]), new Map(), new Map(), 91, p);
  assert.deepEqual(c.rows.map((r) => r.no), [0, 1, 2]);
});
