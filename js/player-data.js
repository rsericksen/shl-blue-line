// Gathers everything the TPE projection needs for one portal player.
import {
  LEAGUES,
  fetchIndexRatingsHistory,
  fetchPortalPlayer,
  fetchTeams,
  indexIdFor,
} from './api.js';
import { estimateEarnRate } from './projection.js';

/** Share of the current season already played, from SHL team games played. */
export function seasonElapsedFraction(teams, teamID, regularSeasonGames) {
  const gp = (t) => t.stats.wins + t.stats.losses + t.stats.overtimeLosses;
  const team = teams.find((t) => t.id === teamID);
  const games = team ? gp(team) : Math.max(...teams.map(gp));
  return Math.min(Math.max(games / regularSeasonGames, 0), 1);
}

/**
 * 'active', 'final' or 'retired'. The portal marks a player "retired" as soon as the
 * retirement is announced, while he may still be playing out the season; a ratings row
 * for the current season means he is (final season).
 */
export function careerStatusOf(status, history, currentSeason) {
  if (status !== 'retired') return 'active';
  return history.some((h) => h.season === currentSeason) ? 'final' : 'retired';
}

/**
 * Add index records the portal is missing (call-ups often lack the SHL one) from the search
 * index, which fills them nightly from the league history files (js/index-links.js).
 * Added records carry `filled: true` and no startSeason.
 */
let searchIndex = null;
/** This player's row in data/search-index.json (nightly), or null. Cached per page. */
export async function loadSearchRow(pid) {
  searchIndex ??= fetch('data/search-index.json').then((r) => (r.ok ? r.json() : { players: [] })).catch(() => ({ players: [] }));
  return (await searchIndex).players.find((p) => p.pid === Number(pid)) ?? null;
}

export async function fillMissingIndexRecords(player) {
  const have = new Set((player.indexRecords ?? []).map((r) => r.leagueID));
  if (have.has(LEAGUES.SHL) && have.has(LEAGUES.SMJHL)) return player;
  try {
    const row = await loadSearchRow(player.pid);
    const add = [[LEAGUES.SHL, row?.shlIndexID], [LEAGUES.SMJHL, row?.smjhlIndexID]]
      .filter(([league, id]) => id != null && !have.has(league))
      .map(([leagueID, indexID]) => ({ leagueID, indexID, filled: true }));
    if (add.length) player.indexRecords = [...(player.indexRecords ?? []), ...add];
  } catch { /* the portal record alone still works */ }
  return player;
}

/**
 * Everything the player page needs from the league APIs. opts.hint (the player's search-index
 * row) lets the index calls start at the same time as the portal call instead of after it
 * (the portal can take 20+ seconds); opts.timeoutMs bounds each call.
 */
export async function loadPlayerProjectionInput(pid, rules, { hint = null, timeoutMs } = {}) {
  const t = { timeoutMs };
  const teamsP = fetchTeams(LEAGUES.SHL, t);
  teamsP.catch(() => {}); // handled where it's awaited
  const early = hint?.shlIndexID != null ? fetchIndexRatingsHistory(hint.shlIndexID, LEAGUES.SHL, t) : null;
  early?.catch(() => {}); // awaited below only if the portal agrees on the ID
  const player = await fillMissingIndexRecords(await fetchPortalPlayer(pid, t));
  const shlIndexID = indexIdFor(player, LEAGUES.SHL);

  const [teams, ratings] = await Promise.all([
    teamsP,
    shlIndexID == null ? Promise.resolve([])
      : early && shlIndexID === hint.shlIndexID ? early
        : fetchIndexRatingsHistory(shlIndexID, LEAGUES.SHL, t),
  ]);

  const currentSeason = teams[0].season;
  const onShlTeam = player.currentLeague === 'SHL';
  const team = onShlTeam ? teams.find((t) => t.id === player.currentTeamID) : null;
  const elapsedFraction = seasonElapsedFraction(
    teams,
    onShlTeam ? player.currentTeamID : null,
    rules.projection.regularSeasonGames,
  );

  // Seasons before indexRatingsFirstSeason hold placeholder values; drop them.
  const history = ratings
    .filter((r) => r.season >= rules.data.indexRatingsFirstSeason)
    .map((r) => ({ season: r.season, tpe: r.appliedTPE, team: r.team }))
    .sort((a, b) => a.season - b.season);

  const firstSeason = Math.min(
    ...(player.indexRecords || []).map((r) => r.startSeason).filter((v) => v != null),
    player.draftSeason,
  );

  const input = {
    history,
    currentSeason,
    currentTotal: player.totalTPE,
    draftSeason: player.draftSeason,
    firstSeason,
    elapsedFraction,
    creationDate: player.creationDate,
    now: new Date().toISOString(),
  };
  const earn = estimateEarnRate(input, rules);

  const careerStatus = careerStatusOf(player.status, history, currentSeason);

  return { player, team, shlIndexID, input, earn, careerStatus };
}
