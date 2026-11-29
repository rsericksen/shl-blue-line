#!/usr/bin/env node
// Builds data/champions.json: final placements (1 = champion / gold, 2 = runner-up /
// silver, 3 = bronze) for every season of the SHL, SMJHL, IIHF and WJC, from the index's
// playoff brackets. Player pages match a player's playoff stat lines against it.
// Completed seasons already in the file are kept; the current season is refetched.
//   node scripts/build-champions.mjs [--full]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { politeJSON } from './lib/http.mjs';
import { LEAGUE_NAMES, placements } from '../js/awards.js';

const INDEX = 'https://index.simulationhockey.com/api/v1';
const OUT = new URL('../data/champions.json', import.meta.url);
const full = process.argv.includes('--full');
const currentSeason = (await politeJSON(`${INDEX}/teams?league=0`))[0].season;
const prev = !full && existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : null;

const leagues = {};
for (const [id, name] of Object.entries(LEAGUE_NAMES)) {
  const seasons = {};
  const kept = prev?.leagues?.[id]?.seasons ?? {};
  for (let season = 1; season <= currentSeason; season++) {
    if (season < currentSeason && kept[season]) { seasons[season] = kept[season]; continue; }
    if (season < currentSeason && prev && prev.checked?.[id]?.includes(season)) continue; // known empty
    const bracket = await politeJSON(`${INDEX}/standings/playoffs?league=${id}&season=${season}`).catch(() => []);
    const p = placements(bracket, { complete: season < currentSeason });
    if (p) seasons[season] = p;
  }
  leagues[id] = { name, seasons };
  process.stdout.write(`${name}: ${Object.keys(seasons).length} seasons  `);
}
// Seasons already checked (with or without a result), so incremental runs skip them.
const checked = Object.fromEntries(Object.keys(LEAGUE_NAMES).map((id) => [id,
  Array.from({ length: currentSeason - 1 }, (_, i) => i + 1)]));
writeFileSync(OUT, JSON.stringify({ generated: new Date().toISOString(), currentSeason, leagues, checked }));
console.log('\nWrote data/champions.json');
