// Loads a player's championships and medals: their playoff stat lines in every league
// they have an index record for, matched against data/champions.json. Cached per page.
import { fetchPlayerStats } from './api.js';
import { playerHonors } from './awards.js';
import { ownLines } from './names.js';

let cache;
// Each league call gives up after 20 s (a hung index site must not hold up the badges or the card).
export function loadPlayerHonors(player) {
  cache ??= (async () => {
    const goalie = String(player.position).toLowerCase().startsWith('goal');
    const records = (player.indexRecords ?? []).filter((r) => r.leagueID >= 0 && r.leagueID <= 3);
    const [champions, ...lines] = await Promise.all([
      fetch('data/champions.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }),
      ...records.map((r) => fetchPlayerStats(r.indexID, r.leagueID, { goalie, type: 'playoffs', timeoutMs: 20000 }).catch(() => [])),
    ]);
    const byLeague = Object.fromEntries(records.map((r, i) => [r.leagueID, ownLines(lines[i], player.name, r)]));
    return { honors: playerHonors(byLeague, champions), playoffLines: byLeague };
  })();
  return cache;
}
