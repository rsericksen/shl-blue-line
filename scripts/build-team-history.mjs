#!/usr/bin/env node
// Builds data/team-history.json: every SHL team's regular-season record for every
// season (from standings), keyed by franchise (team) ID, which stays the same across
// relocations and renames. Also the current franchises with names and colors for the
// Teams page. Completed seasons already in the file are kept; the current one refetched.
//   node scripts/build-team-history.mjs [--full]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { politeJSON } from './lib/http.mjs';

const INDEX = 'https://index.simulationhockey.com/api/v1';
const OUT = new URL('../data/team-history.json', import.meta.url);
export const FIELDS = ['season', 'tid', 'name', 'abbr', 'gp', 'w', 'l', 'otl', 'pts', 'gf', 'ga', 'pos', 'teams'];

const full = process.argv.includes('--full');
const teams = await politeJSON(`${INDEX}/teams?league=0`);
const currentSeason = teams[0].season;

let prev = !full && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
if (prev && prev.fields.join() !== FIELDS.join()) prev = null;
const rows = prev ? prev.rows.filter((r) => r[0] < currentSeason) : [];
const have = new Set(rows.map((r) => r[0]));

for (let season = 1; season <= currentSeason; season++) {
  if (have.has(season)) continue;
  const standings = await politeJSON(`${INDEX}/standings?league=0&season=${season}`);
  for (const t of standings) {
    rows.push([
      season, t.id, t.name, t.abbreviation, t.gp, t.wins, t.losses, t.OTL, t.points,
      t.goalsFor, t.goalsAgainst, t.position, standings.length,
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
