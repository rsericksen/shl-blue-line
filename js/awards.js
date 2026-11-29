// Championships and medals from playoff brackets (index standings/playoffs), and a
// player's honors from their playoff stat lines. Pure functions.

export const LEAGUE_NAMES = { 0: 'SHL', 1: 'SMJHL', 2: 'IIHF', 3: 'WJC' };

/**
 * Final placements for one season's bracket: { abbr: place } with 1 = champion / gold,
 * 2 = runner-up / silver, 3 = bronze (only where a bronze game is played).
 * Club leagues end with one final series. International tournaments end with a round of
 * two games: the gold game is the one between the two semifinal winners, the other is
 * the bronze game. Returns null when the bracket is empty or the final isn't decided.
 */
export function placements(bracket, { complete = true } = {}) {
  if (!bracket?.length) return null;
  const final = bracket.at(-1);
  const winner = (s) => (s.team1.wins > s.team2.wins ? s.team1 : s.team2);
  const loser = (s) => (s.team1.wins > s.team2.wins ? s.team2 : s.team1);
  const decided = (s) => complete || Math.max(s.team1.wins, s.team2.wins) >= 4;

  let gold = null;
  let bronze = null;
  if (final.length === 1) {
    gold = final[0];
  } else if (bracket.length >= 2) {
    const prevWinners = new Set(bracket.at(-2).map((s) => winner(s).abbr));
    gold = final.find((s) => prevWinners.has(s.team1.abbr) && prevWinners.has(s.team2.abbr)) ?? null;
    bronze = final.find((s) => s !== gold && !prevWinners.has(s.team1.abbr) && !prevWinners.has(s.team2.abbr)) ?? null;
  }
  if (!gold || !decided(gold) || gold.team1.wins === gold.team2.wins) return null;
  const out = { [winner(gold).abbr]: 1, [loser(gold).abbr]: 2 };
  if (bronze && bronze.team1.wins !== bronze.team2.wins) out[winner(bronze).abbr] = 3;
  return out;
}

/**
 * A player's honors: every playoff stat line whose team finished 1st, 2nd or 3rd that
 * season in that league. linesByLeague: { leagueId: [playoff lines {season, team, ...}] }.
 * champions: data/champions.json. Returns newest first.
 */
export function playerHonors(linesByLeague, champions) {
  const out = [];
  for (const [league, lines] of Object.entries(linesByLeague)) {
    const seasons = champions.leagues[league]?.seasons ?? {};
    for (const r of lines) {
      const place = seasons[r.season]?.[r.team];
      if (!place) continue;
      out.push({
        league: Number(league), season: r.season, team: r.team, place,
        gp: r.gamesPlayed, points: r.points ?? null, wins: r.wins ?? null,
      });
    }
  }
  return out.sort((a, b) => b.season - a.season || a.league - b.league || a.place - b.place);
}

// Club championship trophies: the SHL's Challenge Cup and the SMJHL's Four Star Cup.
// International tournaments (IIHF, WJC) award gold, silver and bronze medals.
export const CUP_NAMES = { 0: 'Challenge Cup', 1: 'Four Star Cup' };
export const MEDALS = { 1: 'gold', 2: 'silver', 3: 'bronze' };

/** Display name of an honor, e.g. "Challenge Cup", "Four Star Cup final", "WJC gold". */
export function honorName(h) {
  if (h.league in CUP_NAMES) return h.place === 1 ? CUP_NAMES[h.league] : `${CUP_NAMES[h.league]} final`;
  return `${LEAGUE_NAMES[h.league]} ${MEDALS[h.place]}`;
}

/**
 * Header badges: one per kind of honor (league + result), with the count and seasons,
 * in order Challenge Cups, Four Star Cups, then IIHF and WJC medals gold to bronze.
 * Club finals that were lost are left out (they're in the Stats tab).
 * Returns [{key, kind: 'cup'|'medal', league, place, count, seasons: [{season, team}]}].
 */
export function groupHonors(honors) {
  const groups = new Map();
  for (const h of honors) {
    const cup = h.league in CUP_NAMES;
    if (cup && h.place !== 1) continue;
    const key = `${h.league}-${h.place}`;
    if (!groups.has(key)) groups.set(key, { key, kind: cup ? 'cup' : 'medal', league: h.league, place: h.place, count: 0, seasons: [] });
    const g = groups.get(key);
    g.count++;
    g.seasons.push({ season: h.season, team: h.team });
  }
  for (const g of groups.values()) g.seasons.sort((a, b) => a.season - b.season);
  return [...groups.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'cup' ? -1 : 1) || a.league - b.league || a.place - b.place);
}

/** Badge text for a group: "★ 3 Challenge Cups", "Four Star Cup S78", "2× IIHF silver", "WJC gold S88". */
export function groupLabel(g) {
  const name = honorName({ league: g.league, place: g.place });
  if (g.kind === 'cup') return g.count > 1 ? `★ ${g.count} ${name}s` : `★ ${name} S${g.seasons[0].season}`;
  return g.count > 1 ? `${g.count}× ${name}` : `${name} S${g.seasons[0].season}`;
}
