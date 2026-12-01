#!/usr/bin/env node
// Back-test the stat projection: for each test season, train only on earlier seasons,
// project every qualified player, and check how often the real result lands inside
// the p10-p90 range (target ~80%) and how far the median is off.
//   node scripts/eval-stat-model.mjs [firstTestSeason=88] [lastTestSeason=90]
import { readFileSync } from 'node:fs';
import { fromColumns } from '../js/history-format.js';
import { prepareLeague } from '../js/comps.js';
import { buildStatModel, formStat, projectRates } from '../js/stat-model.js';

const read = (p) => fromColumns(JSON.parse(readFileSync(new URL(p, import.meta.url))));
const cfg = read('../config/stats.json');
const hist = read('../data/shl-history.json');
const careers = prepareLeague(hist, 'shl', read('../config/comps.json'));
const first = Number(process.argv[2] ?? 88);
const last = Number(process.argv[3] ?? 90);

const results = {};
const add = (key, inside, err) => {
  results[key] ??= { n: 0, inside: 0, absErr: 0 };
  results[key].n++; results[key].inside += inside ? 1 : 0; results[key].absErr += Math.abs(err);
};

for (let season = first; season <= last; season++) {
  const model = buildStatModel(careers, cfg, hist.currentSeason, season);
  // Test rows: the same filter as training, but in the held-out season.
  const test = buildStatModel(careers, { ...cfg, windowSeasons: 1 }, hist.currentSeason, season + 1);
  for (const group of ['F', 'D', 'G']) {
    for (const r of test[group]) {
      for (const mode of ['tpe', 'tpe+form']) {
        if (mode === 'tpe+form' && r.prev == null) continue;
        const proj = projectRates(model, group, r.tpe, mode === 'tpe+form' ? r.prev : null, cfg);
        for (const stat of cfg.projectStats[group]) {
          const q = proj.stats[stat];
          const v = r.raw[stat];
          if (v == null || q.p10 == null) continue;
          const scale = stat === 'svpct' || stat === 'gaa' || stat === 'toi' ? 1 : cfg.seasonGames;
          add(`${group} ${stat.padEnd(6)} ${mode}`, v >= q.p10 && v <= q.p90, (v - q.p50) * scale);
        }
      }
    }
  }
}

console.log(`Back-test S${first}-S${last} (train = 10 seasons before each). Target coverage ~80%.`);
console.log('group stat   mode          n    in p10-p90   median abs error (per 66 GP; rates as-is)');
for (const [k, v] of Object.entries(results).sort()) {
  console.log(`${k.padEnd(22)} ${String(v.n).padStart(5)}   ${(100 * v.inside / v.n).toFixed(0).padStart(3)}%        ${(v.absErr / v.n).toFixed(3)}`);
}
