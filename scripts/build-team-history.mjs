#!/usr/bin/env node
// Builds data/team-history.json: every SHL team's regular-season record for every
// season (from standings), keyed by franchise (team) ID, which stays the same across
// relocations and renames. Also the current franchises with names and colors for the
// Teams page. Playoff fields come from each season's bracket (standings/playoffs):
// po = playoff round reached (0 = missed), pow = series won, champ = 1 if champion,
// rounds = rounds that season, opp/sw/sl = last series opponent and score.
// Completed seasons already in the file are kept; the current one is refetched.
//   node scripts/build-team-history.mjs [--full]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { politeJSON } from './lib/http.mjs';
import { playoffRuns } from '../js/team-model.js';

const INDEX = 'https://index.simulationhockey.com/api/v1';
const OUT = new URL('../data/team-history.json', import.meta.url);
export const FIELDS = ['season', 'tid', 'name', 'abbr', 'gp', 'w', 'l', 'otl', 'pts', 'gf', 'ga', 'pos', 'teams',
  'po', 'pow', 'champ', 'rounds', 'opp', 'sw', 'sl'];

const full = process.argv.includes('--full');
const teams = await politeJSON(`${INDEX}/teams?league=0`);
const currentSeason = teams[0].season;

let prev = !full && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
if (prev && prev.fields.join() !== FIELDS.join()) prev = null;
const rows = prev ? prev.rows.filter((r) => r[0] < currentSeason) : [];
const have = new Set(rows.map((r) => r[0]));

for (let season = 1; season <= currentSeason; season++) {
  if (have.has(season)) continue;
  const [standings, bracket] = await Promise.all([
    politeJSON(`${INDEX}/standings?league=0&season=${season}`),
    politeJSON(`${INDEX}/standings/playoffs?league=0&season=${season}`).catch(() => []),
  ]);
  // The current season's bracket lists only rounds played so far: expect last season's count.
  const prevRounds = rows.filter((r) => r[0] === season - 1).map((r) => r[16])[0];
  const live = season === currentSeason;
  const { runs, rounds } = playoffRuns(bracket, { complete: !live, totalRounds: live ? prevRounds : undefined });
  for (const t of standings) {
    const run = runs.get(t.id);
    const last = run?.lastSeries;
    rows.push([
      season, t.id, t.name, t.abbreviation, t.gp, t.wins, t.losses, t.OTL, t.points,
      t.goalsFor, t.goalsAgainst, t.position, standings.length,
      run?.round ?? 0, run?.seriesWon ?? 0, run?.champion ? 1 : 0, rounds,
      last?.opponent ?? null, last?.wins ?? null, last?.losses ?? null,
    ]);
  }
  process.stdout.write(`S${season} `);
}
rows.sort((a, b) => a[0] - b[0] || a[11] - b[11]);

const franchises = Object.fromEntries(teams.map((t) => [t.id, {
  name: t.name, abbr: t.abbreviation, location: t.location, conference: t.conference, colors: t.colors,
}]));
writeFileSync(OUT, JSON.stringify({ generated: new Date().toISOString(), currentSeason, fields: FIELDS, franchises, rows }));
console.log(`\nWrote ${rows.length} team-seasons through S${currentSeason}`);
