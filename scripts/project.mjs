#!/usr/bin/env node
// CLI: node scripts/project.mjs <portal pid> [--rate N]
import { readFileSync } from 'node:fs';
import { loadPlayerProjectionInput } from '../js/player-data.js';
import { projectScenarios } from '../js/projection.js';

const rules = JSON.parse(readFileSync(new URL('../config/rules.json', import.meta.url)));
const args = process.argv.slice(2);
const pid = args.find((a) => /^\d+$/.test(a));
const rateFlag = args.indexOf('--rate');
const customRate = rateFlag >= 0 ? Number(args[rateFlag + 1]) : null;

if (!pid) {
  console.error('usage: node scripts/project.mjs <portal pid> [--rate N]');
  process.exit(1);
}

const { player, input, earn } = await loadPlayerProjectionInput(pid, rules);
const scenarios = projectScenarios(input, earn.rate, rules, customRate);

console.log(`${player.name} (pid ${player.pid}) - ${player.position}, ${player.currentLeague ?? '-'}, drafted S${player.draftSeason}`);
console.log(`Total TPE ${player.totalTPE} (applied ${player.appliedTPE}, banked ${player.bankedTPE})`);
console.log(`Current season S${input.currentSeason}, ${Math.round(input.elapsedFraction * 100)}% played`);
console.log(`Earn rate ${earn.rate}/season (${earn.method === 'recent' ? 'recent SHL seasons' : 'career average'})`);
if (!rules.verified) console.log('Note: regression rules in config/rules.json are unverified.');
console.log();

const names = Object.keys(scenarios);
const header = ['Season', 'Yr', ...names.map((n) => `${n} (${scenarios[n].rate})`)];
console.log(header.map((h) => h.padStart(18)).join(''));
for (const row of scenarios.average.rows) {
  const cells = [`S${row.season}${row.kind === 'actual' ? '' : row.kind === 'current' ? '*' : ''}`, row.careerSeason];
  for (const n of names) cells.push(scenarios[n].rows.find((r) => r.season === row.season)?.tpe ?? '-');
  console.log(cells.map((c) => String(c).padStart(18)).join(''));
}
console.log('\n* current season, projected to season end');
for (const n of names) {
  const s = scenarios[n];
  console.log(
    `${n.padEnd(13)} peak ${s.peak.tpe} in S${s.peak.season}; regression from S${s.regressionStartSeason}; ` +
      (s.autoRetireSeason ? `auto-retires S${s.autoRetireSeason}` : `no forced retirement through S${s.lastSeason}`),
  );
}
