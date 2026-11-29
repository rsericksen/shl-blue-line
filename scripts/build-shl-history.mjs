#!/usr/bin/env node
// Builds data/shl-history.json: every SHL regular-season player-season (stats from
// S1, applied TPE from S53) in a compact row format. Completed seasons already in
// the file are kept; the current season and any missing ones are refetched.
// `tid` is the index team ID, which is stable per franchise across relocations
// (e.g. 12 = POR in S30, SFP later), so franchise ranks survive moves and renames.
//   node scripts/build-shl-history.mjs [--full]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { politeJSON } from './lib/http.mjs';

const INDEX = 'https://index.simulationhockey.com/api/v1';
const OUT = new URL('../data/shl-history.json', import.meta.url);
const FIRST_STATS_SEASON = 1;
const FIRST_RATINGS_SEASON = 53;

export const SKATER_FIELDS = ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe', 'tid'];
export const GOALIE_FIELDS = ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe', 'so', 'tid'];

const full = process.argv.includes('--full');
const teams = await politeJSON(`${INDEX}/teams?league=0`);
const currentSeason = teams[0].season;

let prev = !full && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;
// A file written with older fields can't be extended row by row; rebuild it.
if (prev && (prev.skaterFields.join() !== SKATER_FIELDS.join() || prev.goalieFields.join() !== GOALIE_FIELDS.join())) {
  console.log('Field layout changed; rebuilding all seasons.');
  prev = null;
}
const keep = (rows) => (prev ? rows.filter((r) => r[1] < currentSeason) : []);
const have = new Set(prev ? keep(prev.skaters).map((r) => r[1]) : []);

const names = prev ? { ...prev.names } : {};
const franchises = prev?.franchises ? { ...prev.franchises } : {};
const skaters = prev ? keep(prev.skaters) : [];
const goalies = prev ? keep(prev.goalies) : [];

const posCode = (p) => (p === 'LD' || p === 'RD' || p === 'D' ? 'D' : p);

for (let season = FIRST_STATS_SEASON; season <= currentSeason; season++) {
  if (have.has(season) && season < currentSeason) continue;
  const q = `league=0&season=${season}`;
  const [ps, gs, pr, gr, ts] = await Promise.all([
    politeJSON(`${INDEX}/players/stats?${q}&type=regular`),
    politeJSON(`${INDEX}/goalies/stats?${q}&type=regular`),
    season >= FIRST_RATINGS_SEASON ? politeJSON(`${INDEX}/players/ratings?${q}`) : [],
    season >= FIRST_RATINGS_SEASON ? politeJSON(`${INDEX}/goalies/ratings?${q}`) : [],
    politeJSON(`${INDEX}/teams?${q}`),
  ]);
  // Abbreviations are reused over time (SEA was franchise 6, later 19): map per season.
  const tidOf = new Map(ts.map((t) => [t.abbreviation, t.id]));
  const tpe = new Map([...pr, ...gr].map((r) => [r.id, r.appliedTPE ?? null]));
  for (const r of ps) {
    if (!r.gamesPlayed) continue;
    names[r.id] = r.name;
    skaters.push([
      r.id, season, posCode(r.position), r.gamesPlayed, r.goals, r.assists, r.plusMinus, r.pim,
      r.shotsOnGoal, r.hits, r.shotsBlocked, r.timeOnIce, tpe.get(r.id) ?? null, tidOf.get(r.team) ?? null,
    ]);
  }
  for (const r of gs) {
    if (!r.gamesPlayed) continue;
    names[r.id] = r.name;
    goalies.push([
      r.id, season, r.gamesPlayed, r.minutes, r.shotsAgainst, r.goalsAgainst, r.wins, tpe.get(r.id) ?? null,
      r.shutouts ?? 0, tidOf.get(r.team) ?? null,
    ]);
  }
  // Seasons run oldest to newest, so each franchise ends with its latest name.
  for (const t of ts) franchises[t.id] = { name: t.name, abbr: t.abbreviation };
  process.stdout.write(`S${season} `);
}

skaters.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
goalies.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
writeFileSync(OUT, JSON.stringify({
  generated: new Date().toISOString(),
  currentSeason,
  skaterFields: SKATER_FIELDS,
  goalieFields: GOALIE_FIELDS,
  names,
  franchises, // current name/abbreviation per franchise (team) ID
  skaters,
  goalies,
}));
console.log(`\nWrote ${skaters.length} skater-seasons, ${goalies.length} goalie-seasons through S${currentSeason}`);
