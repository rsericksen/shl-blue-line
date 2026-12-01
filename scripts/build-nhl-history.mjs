#!/usr/bin/env node
// Builds data/nhl-history.json from the public (undocumented) NHL stats API:
// regular-season player-seasons from 2005-06 (when hits/blocks start) through the
// last completed season, plus each player's debut season. Stats only: no logos,
// photos or team branding. Run rarely (once per NHL season); requests are paced.
//   node scripts/build-nhl-history.mjs [--cache]
import { writeFileSync } from 'node:fs';
import { toColumns } from '../js/history-format.js';
import { politeJSON } from './lib/http.mjs';

const API = 'https://api.nhle.com/stats/rest/en';
const OUT = new URL('../data/nhl-history.json', import.meta.url);
const FIRST = 2005;
const cache = process.argv.includes('--cache');

export const SKATER_FIELDS = ['id', 'season', 'pos', 'gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi'];
export const GOALIE_FIELDS = ['id', 'season', 'gp', 'min', 'sa', 'ga', 'w'];

const seasonId = (y) => `${y}${y + 1}`;

async function all(report, exp, extra = '') {
  const rows = [];
  for (let start = 0; ; start += 100) {
    const url = `${API}/${report}?limit=100&start=${start}${extra}&cayenneExp=${encodeURIComponent(exp)}`;
    const page = await politeJSON(url, { cache });
    rows.push(...page.data);
    if (rows.length >= page.total || page.data.length === 0) return rows;
  }
}

// Last completed season: NHL regular seasons end by June, so from July on the
// season that started last calendar year is done.
const now = new Date();
const lastYear = now.getUTCMonth() >= 6 ? now.getUTCFullYear() - 1 : now.getUTCFullYear() - 2;

const names = {};
const debut = {};
const skaters = [];
const goalies = [];
const posCode = (p) => (p === 'L' ? 'LW' : p === 'R' ? 'RW' : p);

for (let y = FIRST; y <= lastYear; y++) {
  const exp = `seasonId=${seasonId(y)} and gameTypeId=2`;
  const [summary, realtime, gsum] = await Promise.all([
    all('skater/summary', exp),
    all('skater/realtime', exp),
    all('goalie/summary', exp),
  ]);
  const rt = new Map(realtime.map((r) => [r.playerId, r]));
  for (const r of summary) {
    if (!r.gamesPlayed) continue;
    const x = rt.get(r.playerId) || {};
    names[r.playerId] = r.skaterFullName;
    skaters.push([
      r.playerId, y, posCode(r.positionCode), r.gamesPlayed, r.goals, r.assists, r.plusMinus,
      r.penaltyMinutes, r.shots, x.hits ?? null, x.blockedShots ?? null,
      Math.round((r.timeOnIcePerGame ?? 0) * r.gamesPlayed),
    ]);
  }
  for (const r of gsum) {
    if (!r.gamesPlayed) continue;
    names[r.playerId] = r.goalieFullName;
    goalies.push([
      r.playerId, y, r.gamesPlayed, Math.round((r.timeOnIce ?? 0) / 60), r.shotsAgainst, r.goalsAgainst, r.wins,
    ]);
  }
  process.stdout.write(`${y}-${String(y + 1).slice(2)} `);
}

// Debut season per player (first NHL regular season, any year).
const range = `seasonId>=${seasonId(FIRST)} and seasonId<=${seasonId(lastYear)} and gameTypeId=2`;
for (const report of ['skater/bios', 'goalie/bios']) {
  for (const r of await all(report, range, '&isAggregate=true')) {
    if (r.firstSeasonForGameType) debut[r.playerId] = Math.floor(r.firstSeasonForGameType / 10000);
  }
}

writeFileSync(OUT, JSON.stringify(toColumns({
  generated: new Date().toISOString(),
  source: 'api.nhle.com/stats/rest (regular season)',
  firstSeason: FIRST,
  lastSeason: lastYear,
  skaterFields: SKATER_FIELDS,
  goalieFields: GOALIE_FIELDS,
  names,
  debut,
  skaters,
  goalies,
})));
console.log(`\nWrote ${skaters.length} skater-seasons, ${goalies.length} goalie-seasons (${FIRST}-${lastYear + 1})`);
