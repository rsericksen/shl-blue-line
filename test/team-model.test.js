import { test } from 'node:test';
import assert from 'node:assert/strict';
import { franchiseLeaders, playerGrid, seasonTrend, teamContexts, teamTiles } from '../js/team-model.js';
import { careerTotals } from '../js/milestones.js';

const standings = [
  { tid: 1, abbr: 'AAA', gp: 10, pts: 16, gf: 40, ga: 20 },
  { tid: 2, abbr: 'BBB', gp: 10, pts: 10, gf: 30, ga: 30 },
  { tid: 3, abbr: 'CCC', gp: 10, pts: 4, gf: 20, ga: 40 },
];
const teams = [{ id: 1, abbreviation: 'AAA' }, { id: 2, abbreviation: 'BBB' }, { id: 3, abbreviation: 'CCC' }];
const sk = (team, extra) => ({ team, gamesPlayed: 10, shotsOnGoal: 100, hits: 50, shotsBlocked: 20, takeaways: 10, giveaways: 5, advancedStats: { CF: 300, CA: 200 }, ...extra });
const skaters = [sk('AAA'), sk('BBB', { advancedStats: { CF: 250, CA: 250 } }), sk('CCC', { shotsOnGoal: 80, advancedStats: { CF: 200, CA: 300 } })];
const goalies = [
  { team: 'AAA', shotsAgainst: 200, goalsAgainst: 20 },
  { team: 'BBB', shotsAgainst: 300, goalsAgainst: 30 },
  { team: 'CCC', shotsAgainst: 400, goalsAgainst: 60 },
];

test('team tiles rank direction-aware and skip metrics without data', () => {
  const ctx = teamContexts({ standings, teams, skaters, goalies });
  const tiles = teamTiles(ctx, 1, 60);
  const by = Object.fromEntries(tiles.map((t) => [t.key, t]));
  assert.equal(by.gfpg.rank, 1);
  assert.equal(by.gapg.rank, 1); // fewest goals against is best
  assert.equal(by.sapg.rank, 1); // fewest shots against is best
  assert.ok(by.gapg.pct > 50);
  assert.ok(Math.abs(by.cfpct.value - 0.6) < 1e-9);
  assert.ok(Math.abs(by.svpct.value - 0.9) < 1e-9);
  assert.equal(by.pppct, undefined); // special teams only from S66
  assert.equal(teamTiles(ctx, 1, 40).find((t) => t.key === 'cfpct'), undefined); // Corsi from S53
  // Every team has 10 takeaways per 10 games: no information, so no tile.
  assert.equal(by.tkpg, undefined);
});

test('season trend counts W/L/OTL, points and running goal differential', () => {
  const schedule = [
    { gameid: 3, played: 1, type: 'Regular Season', homeTeam: 1, awayTeam: 2, homeScore: 2, awayScore: 3, overtime: 1, shootout: 0, date: 'c' },
    { gameid: 1, played: 1, type: 'Regular Season', homeTeam: 2, awayTeam: 1, homeScore: 1, awayScore: 4, overtime: 0, shootout: 0, date: 'a' },
    { gameid: 2, played: 1, type: 'Regular Season', homeTeam: 1, awayTeam: 3, homeScore: 0, awayScore: 2, overtime: 0, shootout: 0, date: 'b' },
    { gameid: 4, played: 0, type: 'Regular Season', homeTeam: 1, awayTeam: 3, homeScore: 0, awayScore: 0 },
    { gameid: 5, played: 1, type: 'Playoffs', homeTeam: 1, awayTeam: 3, homeScore: 5, awayScore: 0 },
  ];
  const t = seasonTrend(schedule, 1);
  assert.deepEqual(t.map((g) => g.result), ['W', 'L', 'OTL']);
  assert.deepEqual(t.map((g) => g.gd), [3, 1, 0]);
  assert.deepEqual(t.map((g) => g.pts), [2, 2, 3]);
  assert.equal(t.at(-1).record, '1-1-1');
  assert.equal(t.at(-1).ot, 'OT');
});

test('player grid ranks team players against the league by position group', () => {
  const lg = [];
  for (let i = 0; i < 10; i++) lg.push({ id: i, name: `F${i}`, team: i === 9 ? 'AAA' : 'ZZZ', position: 'C', gamesPlayed: 60, points: i * 6, goals: i * 3, assists: i * 3, shotsOnGoal: 100, hits: 10, shotsBlocked: 5, takeaways: 5, timeOnIce: 60 * 60 * 15 });
  lg.push({ id: 99, name: 'D1', team: 'AAA', position: 'LD', gamesPlayed: 60, points: 0, goals: 0, assists: 0, shotsOnGoal: 10, hits: 10, shotsBlocked: 5, takeaways: 5, timeOnIce: 60 * 60 * 20 });
  lg.push({ id: 98, name: 'Callup', team: 'AAA', position: 'C', gamesPlayed: 3, points: 6, goals: 3, assists: 3, shotsOnGoal: 3, hits: 0, shotsBlocked: 0, takeaways: 0, timeOnIce: 3 * 600 });
  const g = playerGrid({ skaters: lg, goalies: [], abbr: 'AAA', season: 40 });
  assert.equal(g.skaters.rows.length, 3);
  assert.equal(g.skaters.columns.some((c) => c.key === 'cfrel'), false); // advanced from S53
  const best = g.skaters.rows.find((r) => r.id === 9);
  assert.equal(best.cells.find((c) => c.key === 'p').pct, 95); // top of 10 forwards
  const d = g.skaters.rows.find((r) => r.id === 99);
  assert.equal(d.group, 'D');
  assert.equal(d.cells.find((c) => c.key === 'p').pct, 50); // only defenseman: ranked against D pool
  assert.equal(g.skaters.rows.find((r) => r.id === 98).qualified, false);
  // Every player has 10 hits in 60 games (callup has 0): still varies, so the column stays;
  // no one has advanced stats before S53, so those columns are gone.
  assert.ok(g.skaters.columns.some((c) => c.key === 'hits'));
  assert.equal(g.skaters.columns.some((c) => c.key === 'rtg'), false);
});

test('franchise leaders come from per-franchise totals', () => {
  const data = {
    skaterFields: ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe', 'tid'],
    goalieFields: ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe', 'so', 'tid'],
    skaters: [[1, 80, 'C', 66, 30, 40, 0, 0, 0, 0, 0, 0, null, 12], [1, 81, 'C', 66, 50, 50, 0, 0, 0, 0, 0, 0, null, 6], [2, 80, 'C', 66, 10, 10, 0, 0, 0, 0, 0, 0, null, 12]],
    goalies: [[9, 80, 50, 3000, 1500, 120, 30, null, 4, 12]],
  };
  const L = franchiseLeaders(careerTotals(data), 12, { 1: 'One', 2: 'Two', 9: 'G' });
  assert.deepEqual(L.p.map((x) => [x.name, x.value]), [['One', 70], ['Two', 20]]);
  assert.deepEqual(L.w.map((x) => [x.name, x.value]), [['G', 30]]);
});

import { franchiseTrophies, playoffRuns, seasonPlayoffText } from '../js/team-model.js';

const series = (a, aw, b, bw) => ({ team1: { id: a, abbr: `T${a}`, wins: aw }, team2: { id: b, abbr: `T${b}`, wins: bw } });

test('playoff runs: champion, finalist and eliminations', () => {
  const bracket = [
    [series(1, 4, 4, 1), series(2, 3, 3, 4)],
    [series(1, 2, 3, 4)],
  ];
  const { runs, rounds } = playoffRuns(bracket);
  assert.equal(rounds, 2);
  assert.deepEqual([runs.get(3).champion, runs.get(3).seriesWon, runs.get(3).round], [true, 2, 2]);
  assert.deepEqual([runs.get(1).champion, runs.get(1).finalist, runs.get(1).eliminatedBy], [false, true, 'T3']);
  assert.deepEqual([runs.get(2).round, runs.get(2).finalist, runs.get(2).eliminatedBy], [1, false, 'T3']);
  assert.equal(runs.has(9), false);
});

test('an in-progress bracket crowns no one and knows the final is later', () => {
  // Round 2 of 4 under way: listed rounds are not the final.
  const bracket = [[series(1, 4, 2, 0), series(3, 4, 4, 2)], [series(1, 2, 3, 1)]];
  const { runs, rounds } = playoffRuns(bracket, { complete: false, totalRounds: 4 });
  assert.equal(rounds, 4);
  assert.equal(runs.get(1).finalist, false);
  assert.equal(runs.get(1).champion, false);
  assert.equal(runs.get(1).lastSeries.decided, false);
  assert.equal(runs.get(2).eliminatedBy, 'T1'); // round 1 is finished
});

test('trophy case and playoff text from history rows', () => {
  const rows = [
    { season: 88, tid: 5, pos: 1, po: 4, pow: 4, champ: 1, rounds: 4, opp: 'MIN', sw: 4, sl: 2 },
    { season: 89, tid: 5, pos: 3, po: 4, pow: 3, champ: 0, rounds: 4, opp: 'TOR', sw: 1, sl: 4 },
    { season: 90, tid: 5, pos: 9, po: 2, pow: 1, champ: 0, rounds: 4, opp: 'NEW', sw: 3, sl: 4 },
    { season: 91, tid: 5, pos: 12, po: 0, pow: 0, champ: 0, rounds: 4, opp: null },
    { season: 88, tid: 6, pos: 2, po: 0, pow: 0, champ: 0, rounds: 4, opp: null },
  ];
  const t = franchiseTrophies(rows, 5);
  assert.deepEqual(t.championships, [88]);
  assert.deepEqual(t.finals, [88, 89]);
  assert.equal(t.playoffs, 3);
  assert.equal(t.seriesWon, 8);
  assert.deepEqual(t.firstPlace, [88]);
  assert.equal(seasonPlayoffText(rows[0], 91), 'Won the Challenge Cup · beat MIN 4–2');
  assert.equal(seasonPlayoffText(rows[1], 91), 'Lost in final to TOR 1–4');
  assert.equal(seasonPlayoffText(rows[2], 91), 'Lost in round 2 to NEW 3–4');
  assert.equal(seasonPlayoffText(rows[3], 91), 'Season in progress');
  assert.equal(seasonPlayoffText({ ...rows[3], season: 80 }, 91), 'Missed playoffs');
});
