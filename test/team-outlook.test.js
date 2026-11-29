import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { leagueContext, onTeam, projectLeague, projectPlayer, teamTotals, tpeHistoryIndex } from '../js/team-outlook.js';

const rules = JSON.parse(readFileSync(new URL('../config/rules.json', import.meta.url)));

const shlHistory = {
  skaterFields: ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe', 'tid'],
  goalieFields: ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe', 'so', 'tid'],
  skaters: [
    [10, 88, 'C', 66, 0, 0, 0, 0, 0, 0, 0, 0, 1600, 1], [10, 89, 'C', 66, 0, 0, 0, 0, 0, 0, 0, 0, 1800, 1],
    [10, 90, 'C', 66, 0, 0, 0, 0, 0, 0, 0, 0, 2000, 1], [10, 91, 'C', 16, 0, 0, 0, 0, 0, 0, 0, 0, 2050, 1],
    [20, 91, 'C', 16, 0, 0, 0, 0, 0, 0, 0, 0, 1500, 2],
    [30, 50, 'C', 66, 0, 0, 0, 0, 0, 0, 0, 0, 999, 1], // pre-S53 TPE: ignored
  ],
  goalies: [],
};
const players = [
  { pid: 1, name: 'Vet', league: 'SHL', team: 'AAA', status: 'active', draft: 82, tpe: 2060, shlIndexID: 10 },
  { pid: 2, name: 'Final', league: 'SHL', team: 'BBB', status: 'retired', draft: 80, tpe: 1500, shlIndexID: 20 },
  { pid: 3, name: 'Gone', league: 'SHL', team: 'BBB', status: 'retired', draft: 70, tpe: 900, shlIndexID: 99 }, // not playing now
  { pid: 4, name: 'Kid', league: 'SMJHL', team: 'YUM', status: 'active', draft: 90, tpe: 400, rights: 1 },
  { pid: 5, name: 'Undrafted', league: 'SMJHL', team: 'YUM', status: 'active', draft: 91, tpe: 300, rights: null },
];
const abbrToTid = new Map([['AAA', 1], ['BBB', 2]]);
const ctx = { currentSeason: 91, elapsedFraction: 0.25, rules };

test('history index keeps S53+ applied TPE per index ID', () => {
  const idx = tpeHistoryIndex(shlHistory);
  assert.deepEqual(idx.get(10).map((h) => h.season), [88, 89, 90, 91]);
  assert.equal(idx.has(30), false);
});

test('roster players, final-season players and prospects', () => {
  const byTeam = projectLeague({ players, abbrToTid, historyIndex: tpeHistoryIndex(shlHistory), ...ctx });
  assert.deepEqual(byTeam.get(1).map((e) => [e.player.name, e.kind]), [['Vet', 'roster'], ['Kid', 'prospect']]);
  assert.deepEqual(byTeam.get(2).map((e) => e.player.name), ['Final']); // "Gone" isn't playing: not on the roster
  const fin = byTeam.get(2)[0];
  assert.equal(fin.final, true);
  assert.equal(fin.lastSeason, 91);
  assert.equal(onTeam(fin, 92), false);
  const kid = byTeam.get(1)[1];
  assert.equal(kid.debut, 93); // draft S90 + 3
  assert.equal(onTeam(kid, 92), false);
  assert.equal(onTeam(kid, 93), true);
  const vet = byTeam.get(1)[0];
  assert.equal(vet.regressionStart, 91); // draft S82 + 9
  assert.ok(vet.tpeBySeason.get(92) < vet.tpeBySeason.get(91) + vet.rate); // regressing
});

test('team totals use the top N on the team each season; league rank and average', () => {
  const mk = (name, kind, tpes, extra = {}) => ({ player: { name }, kind, tpeBySeason: new Map(tpes), lastSeason: 99, debut: null, ...extra });
  const byTeam = new Map([
    [1, [mk('A', 'roster', [[91, 1000], [92, 900]]), mk('B', 'roster', [[91, 500], [92, 600]]), mk('P', 'prospect', [[91, 400], [92, 700]], { debut: 92 })]],
    [2, [mk('C', 'roster', [[91, 1200], [92, 1300]])]],
  ]);
  const totals = teamTotals(byTeam, [91, 92], 2);
  assert.deepEqual(totals.get(1).map((t) => t.total), [1500, 1600]); // S92: 900 + 700 (prospect beats B)
  const ctxRows = leagueContext(totals, 1, [91, 92]);
  assert.deepEqual(ctxRows.map((r) => [r.rank, r.avg]), [[1, 1350], [1, 1450]]);
});
