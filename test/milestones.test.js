import { test } from 'node:test';
import assert from 'node:assert/strict';
import { careerTotals, nextMilestone, rankFor } from '../js/milestones.js';

const data = {
  skaterFields: ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe', 'tid'],
  goalieFields: ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe', 'so', 'tid'],
  names: { 1: 'One', 2: 'Two', 3: 'Three', 4: 'Four', 9: 'Goalie' },
  skaters: [
    // id, season, pos, gp, g, a, ..., tid
    [1, 80, 'C', 66, 30, 40, 0, 0, 0, 0, 0, 0, null, 12], // 70 pts for franchise 12
    [1, 81, 'C', 66, 30, 30, 0, 0, 0, 0, 0, 0, null, 6], //  60 pts for franchise 6
    [2, 80, 'C', 66, 20, 30, 0, 0, 0, 0, 0, 0, null, 12], // 50 pts
    [3, 80, 'D', 66, 10, 30, 0, 0, 0, 0, 0, 0, null, 12], // 40 pts
    [4, 80, 'C', 66, 10, 30, 0, 0, 0, 0, 0, 0, null, 6], //  40 pts (tie with 3)
  ],
  goalies: [[9, 80, 50, 3000, 1500, 120, 30, null, 4, 12]],
};

test('career totals overall and per franchise', () => {
  const t = careerTotals(data);
  assert.deepEqual(t.skaters.get(1).total, { gp: 132, g: 60, a: 70, p: 130 });
  assert.equal(t.skaters.get(1).byTid.get(12).p, 70);
  assert.equal(t.skaters.get(1).byTid.get(6).p, 60);
  assert.deepEqual(t.goalies.get(9).total, { gp: 50, w: 30, so: 4 });
});

test('all-time and franchise ranks, with the player\'s live value swapped in', () => {
  const t = careerTotals(data);
  // Player 3 now has 45 live points: passes 4 (40), behind 2 (50) and 1 (130).
  const all = rankFor(t.skaters, 'p', 3, 45, { names: data.names, ahead: 2 });
  assert.equal(all.rank, 3);
  assert.equal(all.of, 4);
  assert.deepEqual(all.next.map((n) => [n.name, n.rank, n.toPass]), [['Two', 2, 6], ['One', 1, 86]]);
  // Franchise 12 only: player 3 counts with their own value; 1 has 70, 2 has 50 there.
  const fr = rankFor(t.skaters, 'p', 3, 40, { tid: 12, names: data.names });
  assert.equal(fr.rank, 3);
  assert.equal(fr.of, 3);
  assert.deepEqual(fr.next.map((n) => [n.name, n.toPass]), [['Two', 11]]);
  // Ties share a rank.
  assert.equal(rankFor(t.skaters, 'p', 99, 40).rank, 3);
  assert.equal(rankFor(t.skaters, 'p', 1, 999).rank, 1);
  // Two players tied at 40 just above a value of 35.
  const tied = rankFor(t.skaters, 'p', 99, 35, { names: data.names });
  assert.equal(tied.next[0].toPass, 6);
  assert.equal(tied.next[0].tiedWith, 1);
});

test('next milestone and how many more', () => {
  assert.deepEqual(nextMilestone(436, [100, 250, 500, 750, 1000]), { mark: 500, more: 64 });
  assert.deepEqual(nextMilestone(0, [100, 250]), { mark: 100, more: 100 });
  // Past the list: continue in steps of the last gap (250).
  assert.deepEqual(nextMilestone(1010, [100, 250, 500, 750, 1000]), { mark: 1250, more: 240 });
});
