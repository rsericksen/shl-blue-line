import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  careerStage,
  classifyOutcome,
  nearestCareers,
  nearestSeasons,
  outcomeProbabilities,
  percentileRanks,
  positionGroup,
  prepareLeague,
  projectedLabel,
  trajectoryGap,
} from '../js/comps.js';

const cfg = JSON.parse(readFileSync(new URL('../config/comps.json', import.meta.url)));

const SK = ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe'];
const GO = ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe'];

// Tiny SHL-like league: 10 forwards per season over seasons 1..6, current season 6.
// Player i scores (i+1)/10 points per game every season, so their percentile rank is stable.
function league({ current = 6, extra = [] } = {}) {
  const skaters = [];
  for (let s = 1; s <= current; s++) {
    for (let i = 0; i < 10; i++) {
      const id = 100 + i;
      if (i < 3 && s > 4) continue; // ids 100-102 retire after season 4
      const pts = (i + 1) * 6;
      skaters.push([id, s, 'C', 60, Math.floor(pts / 2), Math.ceil(pts / 2), i - 5, 10, 60 + i * 10, 30, 20, 60 * 15 * 60, 200 + i * 100 + s * 50]);
    }
  }
  return {
    currentSeason: current,
    skaterFields: SK,
    goalieFields: GO,
    names: Object.fromEntries(Array.from({ length: 10 }, (_, i) => [100 + i, `P${i}`])),
    skaters: [...skaters, ...extra],
    goalies: [[900, 1, 50, 3000, 1500, 120, 30, 500]],
  };
}

test('position groups', () => {
  assert.equal(positionGroup('Right Wing'), 'F');
  assert.equal(positionGroup('Center'), 'F');
  assert.equal(positionGroup('Left Defense'), 'D');
  assert.equal(positionGroup('RD'), 'D');
  assert.equal(positionGroup('Goalie'), 'G');
});

test('mid-rank percentiles handle ties', () => {
  assert.deepEqual(percentileRanks([1, 2, 3, 4]), [12.5, 37.5, 62.5, 87.5]);
  assert.deepEqual(percentileRanks([5, 5]), [50, 50]);
});

test('prepareLeague computes percentiles, season numbers and done flags', () => {
  const careers = prepareLeague(league(), 'shl', cfg);
  const top = careers.get(109);
  assert.equal(top.rows[0].no, 1);
  assert.equal(top.rows.at(-1).no, 6);
  assert.equal(top.done, false);
  assert.equal(top.rows[0].pct.p, 95); // best of 10
  assert.ok(careers.get(100).done);
  assert.equal(careers.get(900).group, 'G');
});

test('outcomes use the second-best season and flag short careers', () => {
  const c = (rows, done, league = 'shl', totalGp = 0) => ({
    league, done, totalGp,
    rows: rows.map((p) => ({ qualified: true, group: 'F', pct: { p } })),
  });
  assert.equal(classifyOutcome(c([96, 94, 50, 40], true), cfg), 'star'); // second-best >= 93.5
  assert.equal(classifyOutcome(c([95, 60, 50, 40], true), cfg), 'average');
  assert.equal(classifyOutcome(c([80, 75, 50, 40], true), cfg), 'solid');
  assert.equal(classifyOutcome(c([20, 10, 30, 35], true), cfg), 'depth');
  assert.equal(classifyOutcome(c([99, 99, 99], true), cfg), 'short'); // < 4 SHL seasons
  assert.equal(classifyOutcome(c([80, 75], false), cfg), 'developing');
  assert.equal(classifyOutcome(c([96, 95], false), cfg), 'star');
  const veteran = c([80, 75, 70, 72, 71, 74, 73], false);
  veteran.rows.forEach((r, i) => { r.no = i + 1; });
  assert.equal(classifyOutcome(veteran, cfg), 'solid'); // active but established (7 SHL seasons)
  assert.equal(classifyOutcome(c([80, 80, 80, 80], true, 'nhl', 150), cfg), 'short'); // < 200 NHL GP
});

test('trajectory gap weights the latest season and needs overlap', () => {
  const w = { p: 1 };
  assert.equal(trajectoryGap([{ p: 50 }, { p: 50 }], [{ p: 50 }, { p: 50 }], w, cfg), 0);
  // Gap 30 on season 1 (weight 1), 0 on season 2 (weight 2): sqrt(900/3)
  assert.equal(trajectoryGap([{ p: 50 }, { p: 50 }], [{ p: 80 }, { p: 50 }], w, cfg), Math.sqrt(300));
  assert.equal(trajectoryGap([{ p: 50 }, { p: 50 }], [{ p: 50 }, null], w, cfg), null);
});

test('nearest careers find the same-profile player first', () => {
  const careers = prepareLeague(league(), 'shl', cfg);
  const target = careers.get(105);
  const near = nearestCareers(target, 3, careers, cfg, { excludeId: 105, limit: 3, withTpe: true });
  assert.equal(near.length, 3);
  assert.ok([104, 106].includes(near[0].career.id));
  assert.ok(near[0].similarity > near[2].similarity);
});

test('nearest seasons return one row per player', () => {
  const careers = prepareLeague(league(), 'shl', cfg);
  const row = careers.get(107).rows.at(-1);
  const near = nearestSeasons(row, careers, cfg, 4);
  assert.equal(new Set(near.map((n) => n.career.id)).size, near.length);
  assert.equal(near[0].career.id, 107);
});

test('probabilities come from completed careers only', () => {
  const careers = prepareLeague(league(), 'shl', cfg);
  const target = careers.get(108);
  const probs = outcomeProbabilities(target, careerStage(target), careers, cfg, { excludeId: 108 });
  assert.equal(probs.length, 6);
  // Only ids 100-102 are done (4 seasons each), so at most 3 neighbors exist, none past stage 4.
  assert.equal(probs[0].n, 3);
  assert.equal(probs[5].n, 0);
  const sum = Object.values(probs[0].shares).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('projected label thresholds', () => {
  const s = (star, solid, average, depth) => ({ star, solid, average, depth, short: 0, developing: 0 });
  assert.equal(projectedLabel(s(0.5, 0.2, 0.2, 0.1), cfg), 'star');
  assert.equal(projectedLabel(s(0.2, 0.4, 0.2, 0.2), cfg), 'solid');
  assert.equal(projectedLabel(s(0.1, 0.2, 0.3, 0.4), cfg), 'average');
  assert.equal(projectedLabel(s(0, 0.1, 0.2, 0.7), cfg), 'depth');
  assert.equal(projectedLabel(null, cfg), null);
});

import { nearestCareers as nearest2, outcomePct } from '../js/comps.js';

test('season score: production, overall value, or the better of the two', () => {
  const row = { group: 'F', pct: { p: 40, value: 85 } };
  const mk = (metric) => ({ ...cfg, outcomes: { ...cfg.outcomes, metric } });
  assert.equal(outcomePct(row, mk('production')), 40);
  assert.equal(outcomePct(row, mk('value')), 85);
  assert.equal(outcomePct(row, mk('best')), 85); // a two-way player gets credit
  assert.equal(outcomePct({ group: 'F', pct: { p: 97, value: 60 } }, mk('best')), 97); // a pure scorer keeps his level
  assert.equal(outcomePct({ group: 'G', pct: { svpct: 70 } }, mk('best')), 70); // no value: production
});

test('a projected peak TPE pulls comps with a similar peak closer', () => {
  const season = (p) => ({ no: 1, season: 80, qualified: true, pct: { p } });
  const car = (id, p, peakPct) => ({ id, group: 'F', first: 80, done: true, peakPct, rows: [season(p)] });
  const target = car(1, 60, null);
  const cands = new Map([[2, car(2, 60, 10)], [3, car(3, 64, 90)]]);
  const c2 = { ...cfg, features: { ...cfg.features, skater: { p: 1 } }, peakTpe: { weight: 3 } };
  assert.equal(nearest2(target, 1, cands, c2)[0].career.id, 2); // stats only: exact match
  assert.equal(nearest2(target, 1, cands, c2, { targetPeakPct: 85 })[0].career.id, 3); // high projected peak
});

import { bestSeason } from '../js/comps.js';

test('best season = highest season score, ties to more games, unqualified skipped', () => {
  const mk = (season, p, gp, qualified = true) => ({ season, gp, qualified, group: 'F', pct: { p, value: p } });
  const career = { rows: [mk(80, 70, 66), mk(81, 92, 66), mk(82, 92, 70), mk(83, 99, 5, false), mk(84, 40, 66)] };
  assert.equal(bestSeason(career, cfg).season, 82);
  assert.equal(bestSeason({ rows: [mk(80, 50, 5, false)] }, cfg), null);
});
