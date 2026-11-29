import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GOALIE_STATS, SKATER_STATS, entries, franchiseList, leaderboard, tpeGains } from '../js/leaders.js';

const SF = ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe', 'tid'];
const GF = ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe', 'so', 'tid'];
const data = {
  skaterFields: SF,
  goalieFields: GF,
  names: { 1: 'Ann', 2: 'Bo', 3: 'Cy', 4: 'Dee', 9: 'Gus', 8: 'Hal' },
  franchises: { 12: { name: 'San Francisco Pride' }, 6: { name: 'Seattle' } },
  seasonTeams: { 80: { 12: 'SFP', 6: 'SEA' }, 81: { 12: 'SFP', 6: 'SEA' } },
  skaters: [
    // id season pos gp g a pm pim shots hits blocks toi tpe tid
    [1, 80, 'C', 66, 40, 40, 10, 20, 200, 50, 30, 0, 1500, 12],
    [1, 81, 'C', 66, 30, 30, 5, 10, 180, 40, 20, 0, 1600, 6],
    [2, 80, 'D', 66, 10, 50, 20, 30, 150, 90, 120, 0, 1400, 12],
    [3, 80, 'LW', 66, 40, 40, -5, 5, 210, 10, 5, 0, 1200, 6],
    [4, 80, 'RW', 5, 6, 6, 0, 0, 10, 0, 0, 0, 300, 6], // call-up: 2.4 P/GP in 5 games
  ],
  goalies: [
    [9, 80, 60, 3600, 1800, 150, 40, 1300, 5, 12],
    [8, 80, 10, 600, 300, 15, 6, 900, 1, 6],
  ],
};
const stat = (list, key) => list.find((s) => s.key === key);

test('season leaders: ties share a rank, rate stats need enough games', () => {
  const e = entries(data, { season: 80 });
  const pts = leaderboard(e, stat(SKATER_STATS, 'p'));
  assert.deepEqual(pts.map((x) => [x.name, x.value, x.rank, x.team]), [['Ann', 80, 1, 'SFP'], ['Cy', 80, 1, 'SEA'], ['Bo', 60, 3, 'SFP'], ['Dee', 12, 4, 'SEA']]);
  const ppg = leaderboard(e, stat(SKATER_STATS, 'ppg'));
  assert.equal(ppg.some((x) => x.name === 'Dee'), false); // 5 of 66 games: not qualified
});

test('position and franchise filters', () => {
  assert.deepEqual(entries(data, { season: 80, pos: 'D' }).map((x) => x.name), ['Bo']);
  assert.deepEqual(entries(data, { season: 80, pos: 'F' }).map((x) => x.name).sort(), ['Ann', 'Cy', 'Dee']);
  assert.deepEqual(entries(data, { season: 80, tid: 6 }).map((x) => x.name).sort(), ['Cy', 'Dee']);
});

test('all-time totals, within a franchise, with peak TPE', () => {
  const all = entries(data, {});
  const ann = all.find((x) => x.name === 'Ann');
  assert.deepEqual([ann.g, ann.a, ann.gp, ann.seasons, ann.tpe, ann.team], [70, 70, 132, 2, 1600, 'SEA']);
  const sfp = entries(data, { tid: 12 }).find((x) => x.name === 'Ann');
  assert.deepEqual([sfp.g, sfp.seasons], [40, 1]);
  assert.equal(entries(data, { careerMinGp: { skater: 100, goalie: 1 } }).find((x) => x.name === 'Ann').qualified, true);
});

test('goalie leaders: lower GAA is better', () => {
  const g = entries(data, { season: 80, pos: 'G' });
  const gaa = leaderboard(g, stat(GOALIE_STATS, 'gaa'));
  assert.deepEqual(gaa.map((x) => x.name), ['Gus']); // Hal played 10 of 66: not qualified
  const wins = leaderboard(g, stat(GOALIE_STATS, 'w'));
  assert.deepEqual(wins.map((x) => [x.name, x.value]), [['Gus', 40], ['Hal', 6]]);
});

test('franchise list and TPE gains from snapshots', () => {
  assert.deepEqual(franchiseList(data).map((f) => f.tid), [12, 6]);
  const files = [{ pids: [1, 2], days: { '2026-11-29': [1000, 500], '2026-12-03': [1020, 530], '2026-12-06': [1040, 540] } }];
  const g = tpeGains(files, 7);
  assert.deepEqual(g.rows.map((r) => [r.pid, r.gain]), [[1, 40], [2, 40]]);
  assert.equal(g.from, '2026-11-29'); // window reaches back exactly 7 days
  assert.deepEqual(tpeGains(files, 3).rows.map((r) => r.gain), [20, 10]);
  assert.deepEqual(tpeGains([{ pids: [1], days: { '2026-11-29': [5] } }], 7).rows, []);
});
