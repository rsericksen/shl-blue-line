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

export async function loadPlayerProjectionInput(pid, rules) {
  const player = await fetchPortalPlayer(pid);
  const shlIndexID = indexIdFor(player, LEAGUES.SHL);

  const [teams, ratings] = await Promise.all([
    fetchTeams(LEAGUES.SHL),
    shlIndexID != null ? fetchIndexRatingsHistory(shlIndexID, LEAGUES.SHL) : Promise.resolve([]),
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
    ...(player.indexRecords || []).map((r) => r.startSeason),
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

  return { player, team, shlIndexID, input, earn };
}
