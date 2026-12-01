import { test } from 'node:test';
import assert from 'node:assert/strict';
import { milestoneWatch, reigningChampion, seasonLeaders, seasonLength } from '../js/home-model.js';

const skaterFields = ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe', 'tid'];
const goalieFields = ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe', 'so', 'tid'];
const sk = (id, season, gp, g, a, tid = 1) => [id, season, 'C', gp, g, a, 0, 0, 0, 0, 0, 0, null, tid];
const data = {
  skaterFields, goalieFields,
  names: { 1: 'Vet', 2: 'Kid', 3: 'Traded', 9: 'Goalie' },
  seasonTeams: { 90: { 1: 'AAA', 2: 'BBB' }, 91: { 1: 'AAA', 2: 'BBB' } },
  franchises: { 1: { name: 'Alpha' }, 2: { name: 'Beta' } },
  skaters: [
    sk(1, 90, 66, 40, 50), sk(1, 91, 20, 6, 6), // 90 career points before S91, 102 after
    sk(2, 91, 20, 10, 10),
    sk(3, 90, 66, 20, 20), sk(3, 91, 10, 1, 1, 1), sk(3, 91, 10, 1, 1, 2), // traded mid-season
  ],
  goalies: [[9, 90, 60, 3600, 1800, 150, 45, null, 3, 1], [9, 91, 20, 1200, 600, 50, 6, null, 0, 1]],
};
const marks = { skater: { p: [100, 250], g: [50], a: [100], gp: [100] }, goalie: { w: [50, 100], so: [10], gp: [100] } };
const pid = (id) => (id === 2 ? null : id * 100);

test('season length is the longest schedule of a season', () => {
  assert.equal(seasonLength(data, 90), 66);
  assert.equal(seasonLength(data, 91), 20);
});

test('milestones: reached this season and reachable at the current pace', () => {
  const m = milestoneWatch(data, 91, 66, marks, pid);
  const reached = m.reached.map((x) => `${x.name} ${x.mark} ${x.stat}`);
  assert.ok(reached.includes('Vet 100 p')); // 90 before the season, 102 now
  assert.ok(reached.includes('Goalie 50 w')); // 45 + 6
  assert.ok(!reached.some((x) => x.startsWith('Kid'))); // 20 points: no mark yet
  const up = m.upcoming.find((x) => x.name === 'Traded' && x.stat === 'gp');
  assert.equal(up.more, 14); // 66 + 10 + 10 = 86 of 100: both stints this season count
  assert.equal(up.team, 'BBB'); // latest team
  // Kid: 1 point per game, 80 more to 100 > 46 games left: not on pace.
  assert.ok(!m.upcoming.some((x) => x.name === 'Kid' && x.stat === 'p'));
  assert.equal(m.reached.find((x) => x.name === 'Vet').pid, 100);
});

test('season leaders link to player pages when the pid is known', () => {
  const boards = seasonLeaders(data, 91, pid, 2);
  const pts = boards.find((b) => b.key === 'p');
  assert.deepEqual(pts.rows.map((r) => [r.name, r.value, r.pid]), [['Kid', 20, null], ['Vet', 12, 100]]);
});

test('reigning champion is the latest season with a winner', () => {
  const champs = { leagues: { 0: { seasons: { 89: { BBB: 1, AAA: 2 }, 90: { AAA: 1, BBB: 2 }, 91: {} } } } };
  assert.deepEqual(reigningChampion(champs, 0, data), { season: 90, abbr: 'AAA', name: 'Alpha', tid: 1, runnerUp: 'BBB', runnerUpName: 'Beta' });
  assert.equal(reigningChampion(champs, 1, data), null);
});
