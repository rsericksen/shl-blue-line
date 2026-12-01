#!/usr/bin/env node
// Builds data/search-index.json: one compact row per active or retired portal
// player, so the site can search by name without loading the 3.4 MB portal list.
// Later this moves to the shl-data repo's scheduled Action.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { LEAGUES, fetchAllPortalPlayers, fetchTeams, indexIdFor } from '../js/api.js';
import { fillIndexIds } from '../js/index-links.js';
import { fromColumns } from '../js/history-format.js';

const [players, shlTeams, smjhlTeams] = await Promise.all([
  fetchAllPortalPlayers(),
  fetchTeams(LEAGUES.SHL),
  fetchTeams(LEAGUES.SMJHL),
]);

const abbr = {
  SHL: Object.fromEntries(shlTeams.map((t) => [t.id, t.abbreviation])),
  SMJHL: Object.fromEntries(smjhlTeams.map((t) => [t.id, t.abbreviation])),
};

const rows = players
  .filter((p) => p.status === 'active' || p.status === 'retired')
  .map((p) => ({
    pid: p.pid,
    name: p.name,
    pos: p.position,
    league: p.currentLeague ?? null,
    team: p.currentLeague && p.currentTeamID != null ? abbr[p.currentLeague]?.[p.currentTeamID] ?? null : null,
    status: p.status,
    draft: p.draftSeason,
    tpe: p.totalTPE,
    shlIndexID: indexIdFor(p, LEAGUES.SHL),
    smjhlIndexID: indexIdFor(p, LEAGUES.SMJHL),
    rights: p.shlRightsTeamID ?? null, // SHL team (franchise ID) holding a junior player's rights
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

// The portal often lacks a call-up's SHL index ID (and some junior IDs): fill them from the
// league history files by unique name. SHL careers start at the draft season or later
// (checked: 1,113 of 1,114 linked players); junior careers up to 2 seasons before the draft.
const history = (f) => {
  const u = new URL(`../data/${f}`, import.meta.url);
  return existsSync(u) ? fromColumns(JSON.parse(readFileSync(u))) : null;
};
const shlHistory = history('shl-history.json');
const smjhlHistory = history('smjhl-history.json');
const filledShl = shlHistory ? fillIndexIds(rows, 'shlIndexID', shlHistory, (r) => r.draft - 1) : 0;
const filledJr = smjhlHistory ? fillIndexIds(rows, 'smjhlIndexID', smjhlHistory, (r) => r.draft - 3) : 0;
console.log(`Filled missing index IDs from history: ${filledShl} SHL, ${filledJr} SMJHL`);

mkdirSync(new URL('../data/', import.meta.url), { recursive: true });
const out = { generated: new Date().toISOString(), season: shlTeams[0].season, players: rows };
writeFileSync(new URL('../data/search-index.json', import.meta.url), JSON.stringify(out));
console.log(`Wrote ${rows.length} players (season S${out.season}) to data/search-index.json`);
