// SHL API access. Both hosts send `Access-Control-Allow-Origin: *` (checked
// 2026-11-28), so these plain GETs work from the browser and from Node.

const PORTAL = 'https://portal.simulationhockey.com/api/v1';
const INDEX = 'https://index.simulationhockey.com/api/v1';

export const LEAGUES = { SHL: 0, SMJHL: 1, IIHF: 2, WJC: 3 };

async function getJSON(url, { timeoutMs } = {}) {
  const res = await fetch(url, timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : undefined);
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${res.status} from ${url}${body ? `: ${body.slice(0, 120)}` : ''}`);
  }
  return res.json();
}

/** Portal record for one player (the API returns a one-element array). */
export async function fetchPortalPlayer(pid, opts = {}) {
  const data = await getJSON(`${PORTAL}/player?pid=${encodeURIComponent(pid)}`, opts);
  if (!Array.isArray(data) || data.length === 0) throw new Error(`No portal player with pid ${pid}`);
  return data[0];
}

/** Every portal player (~3.4 MB). Used to build the search index, not by pages. */
export function fetchAllPortalPlayers() {
  return getJSON(`${PORTAL}/player`);
}

/** All seasons of index ratings for one player (index ID, not portal pid). */
export function fetchIndexRatingsHistory(indexID, league = LEAGUES.SHL, opts = {}) {
  return getJSON(`${INDEX}/players/ratings/${encodeURIComponent(indexID)}?league=${league}`, opts);
}

/** All teams in a league for the current season, with standings stats. */
export function fetchTeams(league = LEAGUES.SHL, opts = {}) {
  return getJSON(`${INDEX}/teams?league=${league}`, opts);
}

/**
 * Current standings grouped by conference: [{name, teams: [{position, id, name, abbreviation,
 * gp, wins, losses, OTL, points, goalDiff, ...}]}]. The API truncates names ("Conferenc").
 */
export async function fetchConferenceStandings(league = LEAGUES.SHL) {
  const data = await getJSON(`${INDEX}/standings?league=${league}&display=conference`, { timeoutMs: 12000 });
  return data.map((c) => ({ ...c, name: c.name.replace(/\bConferenc$/, 'Conference') }));
}

/** Index ID for a league from a portal record's indexRecords, or null. */
export function indexIdFor(player, league = LEAGUES.SHL) {
  const rec = (player.indexRecords || []).find((r) => r.leagueID === league);
  return rec ? rec.indexID : null;
}

/**
 * One player's season stat lines in a league (regular or playoffs).
 * Skaters and goalies use different endpoints.
 */
export function fetchPlayerStats(indexID, league, { goalie = false, type = 'regular', timeoutMs } = {}) {
  const kind = goalie ? 'goalies' : 'players';
  return getJSON(`${INDEX}/${kind}/stats/${encodeURIComponent(indexID)}?league=${league}&type=${type}`, { timeoutMs });
}
