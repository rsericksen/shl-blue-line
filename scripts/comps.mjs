#!/usr/bin/env node
// CLI: node scripts/comps.mjs <portal pid>
// Prints SHL + NHL comps and outcome probabilities from the local data files.
import { existsSync, readFileSync } from 'node:fs';
import { fromColumns } from '../js/history-format.js';
import { fetchPortalPlayer, indexIdFor } from '../js/api.js';
import {
  careerStage, nearestCareers, nearestSeasons, outcomeProbabilities, positionGroup,
  prepareLeague, productionPct, projectedLabel,
} from '../js/comps.js';

const read = (p) => fromColumns(JSON.parse(readFileSync(new URL(p, import.meta.url))));
const cfg = read('../config/comps.json');
const pid = process.argv[2];
if (!/^\d+$/.test(pid ?? '')) { console.error('usage: node scripts/comps.mjs <portal pid>'); process.exit(1); }

const player = await fetchPortalPlayer(pid);
const shl = prepareLeague(read('../data/shl-history.json'), 'shl', cfg);
const nhlPath = new URL('../data/nhl-history.json', import.meta.url);
const nhl = existsSync(nhlPath) ? prepareLeague(read('../data/nhl-history.json'), 'nhl', cfg) : null;

const target = shl.get(indexIdFor(player, 0));
if (!target) { console.log(`${player.name}: no SHL seasons yet.`); process.exit(0); }
const k = careerStage(target);
const L = cfg.outcomes.labels;
const r0 = (v) => (v == null ? '-' : Math.round(v));

console.log(`${player.name} (${positionGroup(player.position)}), SHL stage ${k}`);
for (const r of target.rows) {
  console.log(`  Y${r.no} S${r.season} GP ${r.gp}${r.qualified ? '' : ' (not qualified)'}  production pct ${r0(productionPct(r))}  TPE pct ${r0(r.pct.tpe)}`);
}

const probs = outcomeProbabilities(target, k, shl, cfg, { excludeId: target.id, withTpe: true, minDebut: cfg.shlCompsFromSeason });
console.log('\nOutcome probabilities by stage (nearest completed SHL careers):');
for (const p of probs) {
  if (!p.shares) { console.log(`  Y${p.stage}: no qualified season`); continue; }
  console.log(`  Y${p.stage} (n=${p.n}): ` + cfg.outcomes.order.filter((o) => o !== 'developing').map((o) => `${L[o]} ${Math.round(p.shares[o] * 100)}%`).join(', '));
}
console.log(`Projected: ${L[projectedLabel(probs.at(-1)?.shares, cfg)] ?? '-'}`);

console.log('\nSHL comps (first', k, 'seasons):');
for (const n of nearestCareers(target, k, shl, cfg, { excludeId: target.id, withTpe: true, minDebut: cfg.shlCompsFromSeason, limit: cfg.showComps })) {
  console.log(`  ${n.career.name.padEnd(26)} ${r0(n.similarity)}%  S${n.career.first}-S${n.career.last}  peak TPE ${n.career.peakTpe ?? '-'}  ${L[n.career.outcome]}`);
}
if (nhl) {
  console.log('\nNHL comps (first', k, 'seasons, debut 2005+):');
  for (const n of nearestCareers(target, k, nhl, cfg, { minDebut: cfg.nhlCompsFromSeason, limit: cfg.showComps })) {
    console.log(`  ${n.career.name.padEnd(26)} ${r0(n.similarity)}%  ${n.career.first}-${n.career.last + 1}  GP ${n.career.totalGp}  ${L[n.career.outcome]}`);
  }
  const latest = target.rows.filter((r) => r.qualified).at(-1);
  console.log(`\nS${latest.season} season plays like (NHL single seasons):`);
  for (const n of nearestSeasons(latest, nhl, cfg, cfg.showComps)) {
    const r = n.row;
    const line = latest.group === 'G' ? `${(1 - r.ga / r.sa).toFixed(3)} sv%` : `${r.g}G ${r.a}A`;
    console.log(`  ${n.career.name.padEnd(26)} ${r0(n.similarity)}%  ${r.season}-${String(r.season + 1).slice(2)}  ${line} in ${r.gp} GP`);
  }
}
