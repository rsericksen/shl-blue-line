import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { classifyArchetype, positionAbbr } from '../js/archetype.js';
import { milestoneTimeline, projectRates, projectStatSeasons, quantile } from '../js/stat-model.js';

const archCfg = JSON.parse(readFileSync(new URL('../config/archetypes.json', import.meta.url)));
const statCfg = JSON.parse(readFileSync(new URL('../config/stats.json', import.meta.url)));

const careerWith = (group, pcts, gp = 60) => ({
  rows: pcts.map((pct, i) => ({ season: 80 + i, qualified: true, gp, group, pct })),
});

test('position abbreviations', () => {
  assert.equal(positionAbbr('Right Wing'), 'RW');
  assert.equal(positionAbbr('Left Defense'), 'LD');
  assert.equal(positionAbbr('Goalie'), 'G');
});

test('archetypes match on profile shape', () => {
  const sniper = careerWith('F', [{ g: 92, a: 55, shots: 90, hits: 30, blocks: 30, pim: 35, toi: 70, pm: 50 }]);
  assert.equal(classifyArchetype(sniper, archCfg).id, 'sniper');
  const playmaker = careerWith('F', [{ g: 50, a: 90, shots: 50, hits: 30, blocks: 45, pim: 30, toi: 70, pm: 60 }]);
  assert.equal(classifyArchetype(playmaker, archCfg).id, 'playmaker');
  // Low volume but physical: a style, not just "depth".
  const grinder = careerWith('F', [{ g: 15, a: 15, shots: 20, hits: 70, blocks: 50, pim: 55, toi: 25, pm: 35 }]);
  assert.equal(classifyArchetype(grinder, archCfg).id, 'grinder');
  const shutdown = careerWith('D', [{ g: 25, a: 30, shots: 30, hits: 55, blocks: 92, pim: 40, toi: 70, pm: 75 }]);
  assert.equal(classifyArchetype(shutdown, archCfg).id, 'shutdown-d');
  const backup = careerWith('G', [{ svpct: 40, gaa: 40, wpg: 35, gpShare: 10 }]);
  assert.equal(classifyArchetype(backup, archCfg).id, 'backup');
});

test('archetype shows strengths, never only weaknesses, and prospects without SHL seasons', () => {
  const a = classifyArchetype(careerWith('F', [{ g: 92, a: 55, shots: 90, hits: 30, blocks: 30, pim: 35, toi: 70, pm: 50 }]), archCfg);
  assert.deepEqual(a.traits.map((t) => t.stat), ['g', 'shots', 'toi']);
  assert.equal(classifyArchetype(null, archCfg).id, 'prospect');
  assert.equal(classifyArchetype({ rows: [{ qualified: false, pct: {} }] }, archCfg).id, 'prospect');
});

test('quantiles interpolate', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([0, 10], 0.1), 1);
  assert.equal(quantile([], 0.5), null);
});

// Synthetic model: forwards whose points/GP = TPE / 2000, with spread.
function model() {
  const F = [];
  for (let tpe = 400; tpe <= 2200; tpe += 10) {
    for (const k of [-0.1, 0, 0.1]) {
      const p = tpe / 2000 + k;
      F.push({ tpe, prev: p, raw: { g: p / 2, a: p / 2, p, shots: 2, toi: 15 } });
    }
  }
  return { F, D: [], G: [], Fsd: { tpe: 500, prev: 0.3 }, from: 80, to: 90 };
}
const cfg = { ...statCfg, neighbors: 30 };

test('projected rates rise with TPE and give ordered ranges', () => {
  const lo = projectRates(model(), 'F', 800, null, cfg);
  const hi = projectRates(model(), 'F', 1800, null, cfg);
  assert.ok(hi.stats.p.p50 > lo.stats.p.p50);
  assert.ok(lo.stats.p.p10 <= lo.stats.p.p50 && lo.stats.p.p50 <= lo.stats.p.p90);
  assert.ok(Math.abs(hi.stats.p.p50 - 0.9) < 0.05);
  assert.equal(hi.stats.pm, undefined); // +/- not projected
});

test('season totals scale by games and milestones use the cumulative path', () => {
  const seasons = projectStatSeasons(model(), 'F', [
    { season: 92, tpe: 1000, games: 66 },
    { season: 93, tpe: 1200, games: 66 },
    { season: 94, tpe: 1400, games: 66 },
  ], null, cfg);
  assert.ok(Math.abs(seasons[0].totals.p.p50 - 0.5 * 66) < 3);
  const ms = milestoneTimeline({ p: 50, g: 20, gp: 400 }, seasons, { p: [100, 1000], gp: [500] });
  const hundred = ms.find((m) => m.stat === 'p' && m.mark === 100);
  assert.equal(hundred.likely, 93); // 50 + 33 + 40 >= 100 in S93
  assert.equal(ms.find((m) => m.mark === 1000).likely, null);
  assert.equal(ms.find((m) => m.stat === 'gp').likely, 93); // 400 + 66 + 66
});
