#!/usr/bin/env node
// Records today's total TPE for every active portal player (SHL and SMJHL) into
// data/tpe/YYYY-MM.json and updates data/tpe/index.json. Run once a day (the daily Action);
// re-running on the same UTC day replaces that day's snapshot. History can't be backfilled:
// the API only exposes current TPE, so every missed day is lost.
// Retention: the last KEEP_DAILY_MONTHS months keep every day; older months are thinned to
// one snapshot per week (never deleted, since the history can't be recreated).
//   node scripts/build-tpe-snapshot.mjs [--date YYYY-MM-DD]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fetchAllPortalPlayers } from '../js/api.js';
import { compactMonth, mergeSnapshot, monthsToCompact, updateIndex } from '../js/tpe-snapshots.js';

const KEEP_DAILY_MONTHS = 3;

const dir = new URL('../data/tpe/', import.meta.url);
mkdirSync(dir, { recursive: true });
const dateArg = process.argv.indexOf('--date');
const date = dateArg >= 0 ? process.argv[dateArg + 1] : new Date().toISOString().slice(0, 10);
const month = date.slice(0, 7);

const players = await fetchAllPortalPlayers();
const entries = players
  .filter((p) => p.status === 'active' && Number.isFinite(p.totalTPE))
  .map((p) => ({ pid: p.pid, tpe: p.totalTPE }));

const monthFile = new URL(`${month}.json`, dir);
const indexFile = new URL('index.json', dir);
const prev = existsSync(monthFile) ? JSON.parse(readFileSync(monthFile, 'utf8')) : null;
writeFileSync(monthFile, JSON.stringify(mergeSnapshot(prev, month, date, entries)));
const index = updateIndex(existsSync(indexFile) ? JSON.parse(readFileSync(indexFile, 'utf8')) : null, month, date);
writeFileSync(indexFile, JSON.stringify(index));

// Thin months that have aged out of the daily window.
for (const m of monthsToCompact(index.months, month, KEEP_DAILY_MONTHS)) {
  const f = new URL(`${m}.json`, dir);
  if (!existsSync(f)) continue;
  const before = JSON.parse(readFileSync(f, 'utf8'));
  if (before.resolution === 'weekly') continue;
  const after = compactMonth(before);
  writeFileSync(f, JSON.stringify(after));
  console.log(`Thinned ${m} to weekly: ${Object.keys(before.days).length} -> ${Object.keys(after.days).length} days`);
}
console.log(`Snapshot ${date}: ${entries.length} active players -> data/tpe/${month}.json`);
