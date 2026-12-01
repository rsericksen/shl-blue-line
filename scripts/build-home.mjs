// Builds data/home.json (homepage snapshot) from the league history files. No network:
// run it after build-league-history, build-champions and build-search-index.
//   node scripts/build-home.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { fromColumns } from '../js/history-format.js';
import { milestoneWatch, reigningChampion, seasonLeaders, seasonLength } from '../js/home-model.js';

const root = new URL('..', import.meta.url);
const read = (p) => fromColumns(JSON.parse(readFileSync(new URL(p, root))));

const shl = read('data/shl-history.json');
const smjhl = read('data/smjhl-history.json');
const champions = read('data/champions.json');
const search = read('data/search-index.json').players;
const stats = read('config/stats.json');

// Index ID -> portal pid. New players can be missing their portal index link, so fall back
// to a name that is unique in the search index.
const norm = (n) => (n ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const byName = new Map();
for (const p of search) { const k = norm(p.name); byName.set(k, byName.has(k) ? null : p.pid); }
const pidMap = (key, data) => {
  const m = new Map(search.filter((p) => p[key] != null).map((p) => [p[key], p.pid]));
  return { get: (id) => m.get(id) ?? byName.get(norm(data.names[id])) ?? undefined };
};
const shlPid = pidMap('shlIndexID', shl);
const jrPid = pidMap('smjhlIndexID', smjhl);

// The schedule length comes from the last completed season (the current one is in progress).
const league = (data, pids, id) => {
  const season = data.currentSeason;
  const length = seasonLength(data, season - 1);
  return {
    season,
    length,
    leaders: seasonLeaders(data, season, (i) => pids.get(i)),
    champion: reigningChampion(champions, id, data),
  };
};

const out = {
  generated: new Date().toISOString(),
  shl: { ...league(shl, shlPid, 0), milestones: milestoneWatch(shl, shl.currentSeason, seasonLength(shl, shl.currentSeason - 1), stats.milestones, (i) => shlPid.get(i)) },
  smjhl: league(smjhl, jrPid, 1),
};
writeFileSync(new URL('data/home.json', root), `${JSON.stringify(out)}\n`);
console.log(`home.json: S${out.shl.season}, ${out.shl.milestones.reached.length} reached, ${out.shl.milestones.upcoming.length} upcoming`);
