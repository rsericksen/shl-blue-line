#!/usr/bin/env node
// Builds data/shl-history.json (--league 0, default) or data/smjhl-history.json (--league 1):
// every regular-season player-season in that league (stats from
// S1, applied TPE from S53) in a compact row format. Completed seasons already in
// the file are kept; the current season and any missing ones are refetched.
// `tid` is the index team ID, which is stable per franchise across relocations
// (e.g. 12 = POR in S30, SFP later), so franchise ranks survive moves and renames.
//   node scripts/build-league-history.mjs [--league 0|1] [--full]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { politeJSON } from './lib/http.mjs';
import { isBotName, sameName } from '../js/names.js';
import { fromColumns, toColumns } from '../js/history-format.js';

const INDEX = 'https://index.simulationhockey.com/api/v1';
const leagueArg = process.argv.indexOf('--league');
const LEAGUE = leagueArg >= 0 ? Number(process.argv[leagueArg + 1]) : 0;
const FILES = { 0: 'shl-history.json', 1: 'smjhl-history.json' };
if (!(LEAGUE in FILES)) throw new Error(`--league must be 0 (SHL) or 1 (SMJHL), got ${LEAGUE}`);
const OUT = new URL(`../data/${FILES[LEAGUE]}`, import.meta.url);
const FIRST_STATS_SEASON = 1;
const FIRST_RATINGS_SEASON = 53;

// gr: the sim's overall game rating; cfrel: CF% relative to the team (both S53+, null before).
// Only fields the site uses are kept: every column costs phone users download time. (The API
// also has offensive/defensive game ratings, GF60/GA60, takeaways and giveaways.)
export const SKATER_FIELDS = ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi', 'tpe', 'tid',
  'gr', 'cfrel'];
export const GOALIE_FIELDS = ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w', 'tpe', 'so', 'tid', 'gr'];

const full = process.argv.includes('--full');
const teams = await politeJSON(`${INDEX}/teams?league=0`); // the season number is shared by all leagues
const currentSeason = teams[0].season;

let prev = !full && existsSync(OUT) ? fromColumns(JSON.parse(readFileSync(OUT, 'utf8'))) : null;
// A file written with older fields can't be extended row by row; rebuild it.
if (prev && (prev.skaterFields.join() !== SKATER_FIELDS.join() || prev.goalieFields.join() !== GOALIE_FIELDS.join() || !prev.seasonTeams)) {
  console.log('Field layout changed; rebuilding all seasons.');
  prev = null;
}
// League filler bots ("DET BOT 3", SMJHL S91+) are never stored: they'd show up in leaders and
// ranks and skew every real player's percentiles. Rows kept from earlier runs are re-checked.
const keep = (rows) => (prev ? rows.filter((r) => r[1] < currentSeason && !isBotName(prev.names[r[0]])) : []);
let bots = 0;
const have = new Set(prev ? keep(prev.skaters).map((r) => r[1]) : []);

const names = prev ? { ...prev.names } : {};
const franchises = prev?.franchises ? { ...prev.franchises } : {};
const seasonTeams = prev?.seasonTeams ? { ...prev.seasonTeams } : {};
const skaters = prev ? keep(prev.skaters) : [];
const goalies = prev ? keep(prev.goalies) : [];
// Row-level names (parallel arrays) for spotting reused IDs; kept rows use the names table.
const skaterNames = skaters.map((r) => names[r[0]]);
const goalieNames = goalies.map((r) => names[r[0]]);

const lastSeen = new Map(); // id -> newest season whose name is in `names`
const posCode = (p) => (p === 'LD' || p === 'RD' || p === 'D' ? 'D' : p);

for (let season = FIRST_STATS_SEASON; season <= currentSeason; season++) {
  if (have.has(season) && season < currentSeason) continue;
  const q = `league=${LEAGUE}&season=${season}`;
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
    if (isBotName(r.name)) { bots++; continue; }
    skaterNames.push(r.name);
    if (!(r.id in names) || season >= (lastSeen.get(r.id) ?? 0)) { names[r.id] = r.name; lastSeen.set(r.id, season); }
    skaters.push([
      r.id, season, posCode(r.position), r.gamesPlayed, r.goals, r.assists, r.plusMinus, r.pim,
      r.shotsOnGoal, r.hits, r.shotsBlocked, r.timeOnIce, tpe.get(r.id) ?? null, tidOf.get(r.team) ?? null,
      ...(season >= FIRST_RATINGS_SEASON
        ? [r.gameRating ?? null, r.advancedStats?.CFPctRel ?? null]
        : [null, null]),
    ]);
  }
  for (const r of gs) {
    if (!r.gamesPlayed) continue;
    if (isBotName(r.name)) { bots++; continue; }
    goalieNames.push(r.name);
    if (!(r.id in names) || season >= (lastSeen.get(r.id) ?? 0)) { names[r.id] = r.name; lastSeen.set(r.id, season); }
    goalies.push([
      r.id, season, r.gamesPlayed, r.minutes, r.shotsAgainst, r.goalsAgainst, r.wins, tpe.get(r.id) ?? null,
      r.shutouts ?? 0, tidOf.get(r.team) ?? null, season >= FIRST_RATINGS_SEASON ? r.gameRating ?? null : null,
    ]);
  }
  // Seasons run oldest to newest, so each franchise ends with its latest name.
  for (const t of ts) franchises[t.id] = { name: t.name, abbr: t.abbreviation };
  // Team abbreviation per franchise ID for this season (for showing a player's team that season).
  seasonTeams[season] = Object.fromEntries(ts.map((t) => [t.id, t.abbreviation]));
  process.stdout.write(`S${season} `);
}

// The index reuses player IDs: an ID's older seasons can belong to a different, earlier
// player (a WJC ID was "Luka Magic" in S64-66 and "Matviy Cajabi" from S75). Name changes
// alone don't prove it (players rename; the index truncates long names and drops accents),
// so an older block of seasons becomes its own career only when its name is genuinely
// different AND there is at least one missing season before the newer player's rows.
const byId = new Map(); // id -> [{row, name}]
for (const [list, rowNames] of [[skaters, skaterNames], [goalies, goalieNames]]) {
  list.forEach((r, i) => {
    if (r[0] < 0) return; // already split in an earlier run
    if (!byId.has(r[0])) byId.set(r[0], []);
    byId.get(r[0]).push({ row: r, name: rowNames[i] });
  });
}
let nextAlt = Math.min(0, ...Object.keys(names).map(Number)) - 1; // continue below existing negative IDs
let reused = 0;
for (const entries of byId.values()) {
  entries.sort((a, b) => b.row[1] - a.row[1]); // newest first
  let current = entries[0].name;
  let altId = null;
  for (let i = 1; i < entries.length; i++) {
    const gap = entries[i - 1].row[1] - entries[i].row[1] > 1;
    if (altId == null && gap && !sameName(entries[i].name, current)) {
      altId = nextAlt--;
      names[altId] = entries[i].name;
      current = entries[i].name;
      reused++;
    } else if (altId != null && gap && !sameName(entries[i].name, current)) {
      altId = nextAlt--; // a third holder of the same ID
      names[altId] = entries[i].name;
      current = entries[i].name;
      reused++;
    }
    if (altId != null) entries[i].row[0] = altId;
  }
}
if (reused) console.log(`\nSplit ${reused} earlier careers that shared a reused index ID.`);

if (bots) console.log(`\nLeft out ${bots} league filler bot seasons.`);
// Names of dropped bots (from older files) aren't needed: keep the table to stored players.
const usedIds = new Set([...skaters, ...goalies].map((r) => r[0]));
for (const id of Object.keys(names)) if (!usedIds.has(Number(id)) && isBotName(names[id])) delete names[id];

skaters.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
goalies.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
writeFileSync(OUT, JSON.stringify(toColumns({
  generated: new Date().toISOString(),
  currentSeason,
  skaterFields: SKATER_FIELDS,
  goalieFields: GOALIE_FIELDS,
  names,
  league: LEAGUE,
  franchises, // current name/abbreviation per franchise (team) ID
  seasonTeams, // { season: { tid: abbreviation } }
  skaters,
  goalies,
})));
console.log(`\nWrote ${skaters.length} skater-seasons, ${goalies.length} goalie-seasons through S${currentSeason}`);
