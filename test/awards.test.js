import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupHonors, groupLabel, honorName, placements, playerHonors } from '../js/awards.js';

const s = (a, aw, b, bw) => ({ team1: { abbr: a, wins: aw }, team2: { abbr: b, wins: bw } });

test('club league: one final series gives champion and runner-up', () => {
  assert.deepEqual(placements([[s('A', 4, 'B', 1), s('C', 2, 'D', 4)], [s('A', 2, 'D', 4)]]), { D: 1, A: 2 });
});

test('international: gold game is between semifinal winners, the other game is bronze', () => {
  // Semis: QC beat USA, CZH beat FIN. Final round lists bronze first on purpose.
  const bracket = [[s('QC', 1, 'USA', 0), s('FIN', 0, 'CZH', 1)], [s('FIN', 0, 'USA', 1), s('CZH', 0, 'QC', 1)]];
  assert.deepEqual(placements(bracket), { QC: 1, CZH: 2, USA: 3 });
});

test('undecided or empty brackets have no placements', () => {
  assert.equal(placements([]), null);
  assert.equal(placements([[s('A', 2, 'B', 3)]], { complete: false }), null); // final still being played
  assert.deepEqual(placements([[s('A', 4, 'B', 3)]], { complete: false }), { A: 1, B: 2 });
});

test('player honors come from playoff lines on placing teams, newest first', () => {
  const champions = { leagues: { 0: { seasons: { 88: { TOR: 1, MIN: 2 } } }, 3: { seasons: { 89: { RHI: 1, FIN: 2, CAR: 3 } } } } };
  const h = playerHonors({
    0: [{ season: 88, team: 'MIN', gamesPlayed: 20, points: 15 }, { season: 87, team: 'MIN', gamesPlayed: 4, points: 1 }],
    3: [{ season: 89, team: 'CAR', gamesPlayed: 3, points: 1 }],
  }, champions);
  assert.deepEqual(h.map((x) => [x.league, x.season, x.team, x.place]), [[3, 89, 'CAR', 3], [0, 88, 'MIN', 2]]);
  assert.deepEqual(h.map(honorName), ['WJC bronze', 'Challenge Cup final']);
  assert.equal(honorName({ league: 0, place: 1 }), 'Challenge Cup');
  assert.equal(honorName({ league: 1, place: 1 }), 'Four Star Cup');
  assert.equal(honorName({ league: 1, place: 2 }), 'Four Star Cup final');
});

test('header groups: cups first, repeats collapse with their seasons, lost finals left out', () => {
  const honors = [
    { league: 2, season: 89, team: 'CZH', place: 2 }, { league: 0, season: 86, team: 'EDM', place: 1 },
    { league: 2, season: 86, team: 'CZH', place: 2 }, { league: 0, season: 85, team: 'EDM', place: 1 },
    { league: 0, season: 84, team: 'EDM', place: 2 }, { league: 1, season: 78, team: 'MET', place: 1 },
    { league: 3, season: 88, team: 'USB', place: 1 },
  ];
  const g = groupHonors(honors);
  assert.deepEqual(g.map(groupLabel), ['★ 2 Challenge Cups', '★ Four Star Cup S78', '2× IIHF silver', 'WJC gold S88']);
  assert.deepEqual(g[0].seasons.map((x) => x.season), [85, 86]);
  assert.deepEqual(g[2].seasons, [{ season: 86, team: 'CZH' }, { season: 89, team: 'CZH' }]);
});

import { ownLines, sameName } from '../js/names.js';

test('name matching tolerates truncation and accents', () => {
  assert.ok(sameName('Jean-Uhtred Ragnarsson-Tr', 'Jean-Uhtred Ragnarsson-Tremblay'));
  assert.ok(sameName('Céleste Desjardins', 'Celeste Desjardins'));
  assert.ok(!sameName('Luka Magic', 'Matviy Cajabi'));
});

test('stat lines from an earlier holder of a reused index ID are dropped', () => {
  const lines = [
    { season: 64, name: 'Luka Magic' }, { season: 66, name: 'Luka Magic' },
    { season: 75, name: 'Matviy Cajabi' }, { season: 78, name: 'Matviy Cajabi' },
  ];
  assert.deepEqual(ownLines(lines, 'Matviy Cajabi', { startSeason: 75 }).map((r) => r.season), [75, 78]);
  // Same name before the record's start (old migrated seasons): kept.
  assert.equal(ownLines([{ season: 47, name: 'Andreas Kvalheim' }], 'Andreas Kvalheim', { startSeason: 53 }).length, 1);
  // Renamed player: an old name after the record started is kept.
  assert.equal(ownLines([{ season: 80, name: 'Old Name' }], 'New Name', { startSeason: 75 }).length, 1);
});
