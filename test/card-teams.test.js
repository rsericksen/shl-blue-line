import { test } from 'node:test';
import assert from 'node:assert/strict';
import { careerTeams, pickCardTeam, prospectTeams, seasonRanges } from '../js/card-teams.js';

const teamHistory = {
  fields: ['season', 'tid', 'name', 'abbr'],
  rows: [[60, 12, 'Portland Admirals', 'POR'], [61, 12, 'Portland Admirals', 'POR'], [62, 12, 'Portland Admirals', 'POR'], [70, 12, 'San Francisco Pride', 'SFP'],
    [62, 5, 'Hamilton Steelhawks', 'HAM'], [63, 5, 'Hamilton Steelhawks', 'HAM'], [64, 30, 'Gone Team', 'GON']],
  franchises: { 12: { name: 'San Francisco Pride', colors: { primary: '#360854', secondary: '#d4af37' } }, 5: { name: 'Hamilton Steelhawks', colors: { primary: '#111' } } },
};

test('season ranges collapse consecutive seasons', () => {
  assert.equal(seasonRanges([62, 60, 61, 70]), 'S60–S62, S70');
  assert.equal(seasonRanges([60]), 'S60');
});

test('one entry per franchise: repeat stints, trades, the name he played under, no colors', () => {
  const rows = [
    { season: 60, tid: 12, gp: 66 }, { season: 61, tid: 12, gp: 66 },
    { season: 62, tid: 5, gp: 30 }, { season: 62, tid: 12, gp: 36 }, // traded mid-season
    { season: 63, tid: 5, gp: 66 }, { season: 64, tid: 30, gp: 10 },
  ];
  const teams = careerTeams(rows, teamHistory);
  assert.deepEqual(teams.map((t) => [t.tid, t.gp, t.label]), [
    [12, 168, 'Portland Admirals (S60–S62)'], // the name he played under, not today's San Francisco
    [5, 96, 'Hamilton Steelhawks (S62–S63)'],
    [30, 10, 'Gone Team (S64)'],
  ]);
  assert.deepEqual(teams[0].colors, teamHistory.franchises[12].colors); // franchise colors
  assert.equal(teams[2].colors, null); // defunct team: no colors, card falls back to the light theme
});

test('a season missing from team history falls back to the franchise name', () => {
  assert.equal(careerTeams([{ season: 99, tid: 12, gp: 5 }], teamHistory)[0].label, 'San Francisco Pride (S99)');
});

test('the card team: a valid ?cardTeam= choice, else most games', () => {
  const teams = careerTeams([{ season: 60, tid: 12, gp: 66 }, { season: 63, tid: 5, gp: 10 }], teamHistory);
  assert.equal(pickCardTeam(teams, '5').tid, 5);
  assert.equal(pickCardTeam(teams, '99').tid, 12); // not his team: ignored
  assert.equal(pickCardTeam(teams, null).tid, 12);
  assert.equal(pickCardTeam([], '5'), null);
});

test('SMJHL players: junior team first, then the SHL rights team; keys survive trades', () => {
  const jr = { name: 'Carolina Kraken', colors: { primary: '#aa4b00', secondary: '#1a1a1a' } };
  const teams = prospectTeams(jr, 12, teamHistory.franchises);
  assert.deepEqual(teams.map((t) => [t.key, t.label]), [['smjhl', 'Carolina Kraken (SMJHL team)'], ['rights', 'San Francisco Pride (SHL rights)']]);
  assert.deepEqual(teams[1].colors, teamHistory.franchises[12].colors);
  assert.equal(pickCardTeam(teams, 'rights').key, 'rights');
  assert.equal(pickCardTeam(teams, null).key, 'smjhl');
  assert.deepEqual(prospectTeams(jr, null, teamHistory.franchises).map((t) => t.key), ['smjhl']); // unsigned
  assert.deepEqual(prospectTeams(null, 12, teamHistory.franchises).map((t) => t.key), ['rights']); // league site down
  assert.deepEqual(prospectTeams(null, 99, teamHistory.franchises), []);
});
