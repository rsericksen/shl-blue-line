import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  careerSeason,
  estimateEarnRate,
  projectCareer,
  projectScenarios,
  regressionLoss,
  regressionPct,
  regressionStartSeason,
} from '../js/projection.js';
import { careerStatusOf, seasonElapsedFraction } from '../js/player-data.js';

const rules = JSON.parse(readFileSync(new URL('../config/rules.json', import.meta.url)));

test('career season counts the draft season as 1', () => {
  assert.equal(careerSeason(87, 87), 1);
  assert.equal(careerSeason(96, 87), 10);
});

test('regression schedule matches the config table', () => {
  const expected = {
    9: 0, 10: 0.10, 11: 0.12, 12: 0.15, 13: 0.15, 14: 0.15, 15: 0.18, 16: 0.20,
    17: 0.22, 18: 0.22, 19: 0.25, 22: 0.25, 23: 0.30, 30: 0.30,
  };
  for (const [cs, pct] of Object.entries(expected)) {
    assert.equal(regressionPct(Number(cs), rules), pct, `career season ${cs}`);
  }
  assert.equal(regressionStartSeason(87, rules), 96);
  assert.equal(regressionLoss(2000, 10, rules), 200);
  assert.equal(regressionLoss(2000, 9, rules), 0);
});

test('recent earn rate adds regression back to observed gains', () => {
  // Real S79 draftee history (Jacob Marsh, index 2026-11-28).
  const history = [
    [85, 1608], [86, 1810], [87, 2010], [88, 2017], [89, 1965], [90, 1855], [91, 1661],
  ].map(([season, tpe]) => ({ season, tpe }));
  const earn = estimateEarnRate(
    { history, currentSeason: 91, currentTotal: 1709, draftSeason: 79, firstSeason: 78 },
    rules,
  );
  assert.equal(earn.method, 'recent');
  // Gains: S88 = 7 + 201, S89 = -52 + 242, S90 = -110 + 295 (S91 is in progress, excluded).
  assert.deepEqual(earn.samples.map((s) => s.gain), [208, 190, 185]);
  assert.equal(earn.rate, 194);
});

test('career earn rate is used when SHL history is too short', () => {
  // Jagger Eriksson: one completed SHL season, junior history excluded (capped at 425).
  const earn = estimateEarnRate(
    {
      history: [{ season: 90, tpe: 1010 }, { season: 91, tpe: 1157 }],
      currentSeason: 91,
      currentTotal: 1203,
      draftSeason: 87,
      firstSeason: 86,
      elapsedFraction: 0.25,
    },
    rules,
  );
  assert.equal(earn.method, 'career');
  // 1048 TPE over 5.25 seasons = 199.6, blended with 1 season of the typical 150.
  assert.equal(earn.rawRate, 200);
  assert.equal(earn.rate, Math.round(((1048 / 5.25) * 5.25 + 150) / 6.25));
});

test('brand-new player: creation date sets elapsed time, rate stays realistic', () => {
  // Wallace Grommet (pid 2903): created 2026-09-05, 392 TPE on 2026-11-28, S91 26% played.
  // The old formula divided 237 TPE by half a season = 474/season and projected 4,000+.
  const input = {
    history: [],
    currentSeason: 91,
    currentTotal: 392,
    draftSeason: 91,
    firstSeason: 91,
    elapsedFraction: 0.26,
    creationDate: '2026-09-05T00:38:57.000Z',
    now: '2026-11-28T12:00:00.000Z',
  };
  const earn = estimateEarnRate(input, rules);
  assert.ok(Math.abs(earn.seasonsElapsed - 84.47 / 64) < 0.01);
  assert.ok(earn.rate > 140 && earn.rate < 200, `rate ${earn.rate}`);
  const s = projectScenarios(input, earn.rate, rules);
  for (const sc of Object.values(s)) {
    assert.ok(sc.rate <= rules.earnRate.maxSeasonRate);
    assert.ok(sc.peak.tpe <= rules.records.maxPeakTPE, `${sc.peak.tpe}`);
  }
});

test('rates are capped at the realistic maximum', () => {
  const earn = estimateEarnRate(
    { history: [], currentSeason: 91, currentTotal: 2000, draftSeason: 89, firstSeason: 89, elapsedFraction: 0.5 },
    rules,
  );
  assert.equal(earn.capped, true);
  assert.equal(earn.rate, rules.earnRate.maxSeasonRate);
  const s = projectScenarios({ history: [], currentSeason: 91, currentTotal: 500, draftSeason: 90 }, 240, rules);
  assert.equal(s.optimistic.rate, rules.earnRate.maxSeasonRate); // 288 capped
});

test('projection regresses then earns each season and finds the peak', () => {
  const result = projectCareer(
    {
      history: [{ season: 90, tpe: 1010 }],
      currentSeason: 91,
      currentTotal: 1200,
      draftSeason: 87,
      elapsedFraction: 0.5,
      rate: 200,
    },
    rules,
  );
  const bySeason = Object.fromEntries(result.rows.map((r) => [r.season, r]));
  assert.equal(bySeason[90].kind, 'actual');
  assert.equal(bySeason[91].tpe, 1300); // 1200 + half a season
  assert.equal(bySeason[95].tpe, 2100); // four more full seasons, no regression yet
  assert.equal(bySeason[96].regressionLoss, 210); // 10% of 2100
  assert.equal(bySeason[96].tpe, 2090);
  assert.equal(result.regressionStartSeason, 96);
  assert.equal(result.peak.season, 95);
  assert.equal(result.peak.tpe, 2100);
  assert.equal(result.lastSeason, 87 + rules.projection.horizonCareerSeason - 1);
  assert.equal(result.autoRetireSeason, null);
});

test('auto-retires when regression drops TPE below the threshold', () => {
  const result = projectCareer(
    { history: [], currentSeason: 100, currentTotal: 170, draftSeason: 85, elapsedFraction: 1, rate: 0 },
    rules,
  );
  // Career season 17 (22%): 170 - 37 = 133 < 155.
  assert.equal(result.autoRetireSeason, 101);
  assert.equal(result.rows.length, 1);
});

test('scenarios scale the base rate', () => {
  const input = { history: [], currentSeason: 91, currentTotal: 500, draftSeason: 90, elapsedFraction: 0 };
  const s = projectScenarios(input, 200, rules, 123);
  assert.equal(s.conservative.rate, 150);
  assert.equal(s.average.rate, 200);
  assert.equal(s.optimistic.rate, 240);
  assert.equal(s.custom.rate, 123);
  assert.ok(s.optimistic.peak.tpe > s.average.peak.tpe);
  assert.ok(s.average.peak.tpe > s.conservative.peak.tpe);
});

test('season elapsed fraction comes from team games played', () => {
  const teams = [
    { id: 1, stats: { wins: 10, losses: 5, overtimeLosses: 1 } },
    { id: 2, stats: { wins: 20, losses: 12, overtimeLosses: 1 } },
  ];
  assert.equal(seasonElapsedFraction(teams, 1, 66), 16 / 66);
  assert.equal(seasonElapsedFraction(teams, null, 66), 33 / 66);
});

test('announced retirement while still playing is a final season', () => {
  const history = [{ season: 90, tpe: 1900 }, { season: 91, tpe: 1850 }];
  assert.equal(careerStatusOf('active', history, 91), 'active');
  assert.equal(careerStatusOf('retired', history, 91), 'final');
  assert.equal(careerStatusOf('retired', history.slice(0, 1), 91), 'retired');
});

test('a final season projects only to the end of the current season', () => {
  const input = { history: [], currentSeason: 91, currentTotal: 1850, draftSeason: 77, elapsedFraction: 0.25 };
  const finalRules = { ...rules, projection: { ...rules.projection, horizonCareerSeason: 91 - 77 + 1 } };
  const r = projectCareer({ ...input, rate: 150 }, finalRules);
  assert.deepEqual(r.rows.map((x) => x.season), [91]);
  assert.equal(r.lastSeason, 91);
});
