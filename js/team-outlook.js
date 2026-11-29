// Team future outlook: projects every current SHL roster player and every SMJHL prospect
// whose SHL rights a team holds, with the same TPE model as player pages, then totals each
// team's top-N TPE per season so teams can be compared. Pure functions.
import { estimateEarnRate, projectCareer, regressionStartSeason } from './projection.js';

/** Applied TPE by season (S53+) per SHL index ID, from data/shl-history.json. */
export function tpeHistoryIndex(shlHistory) {
  const map = new Map();
  const add = (fields, rows) => {
    const iId = fields.indexOf('id'), iS = fields.indexOf('season'), iT = fields.indexOf('tpe');
    for (const r of rows) {
      if (r[iT] == null || r[iS] < 53) continue;
      if (!map.has(r[iId])) map.set(r[iId], []);
      map.get(r[iId]).push({ season: r[iS], tpe: r[iT] });
    }
  };
  add(shlHistory.skaterFields, shlHistory.skaters);
  add(shlHistory.goalieFields, shlHistory.goalies);
  for (const v of map.values()) v.sort((a, b) => a.season - b.season);
  return map;
}

/**
 * Project one player. kind: 'roster' | 'prospect'. Returns { tpeBySeason: Map, lastSeason,
 * regressionStart, debut, final, rate }. A final-season player (portal "retired", still
 * playing) stops after the current season; a prospect joins the team at `debut`.
 */
export function projectPlayer(p, { history, currentSeason, elapsedFraction, rules, kind, debutCareerYear = 4 }) {
  const final = kind === 'roster' && p.status === 'retired';
  const input = {
    history,
    currentSeason,
    currentTotal: p.tpe,
    draftSeason: p.draft,
    firstSeason: p.draft - 1, // players start the season before their draft
    elapsedFraction,
  };
  const earn = estimateEarnRate(input, rules);
  const r = final
    ? { ...rules, projection: { ...rules.projection, horizonCareerSeason: currentSeason - p.draft + 1 } }
    : rules;
  const proj = projectCareer({ ...input, rate: earn.rate }, r);
  const tpeBySeason = new Map(proj.rows.filter((x) => x.season >= currentSeason).map((x) => [x.season, x.tpe]));
  const debut = kind === 'prospect' ? Math.max(p.draft + debutCareerYear - 1, currentSeason + 1) : null;
  return {
    tpeBySeason,
    lastSeason: proj.autoRetireSeason ? proj.autoRetireSeason - 1 : proj.lastSeason,
    regressionStart: regressionStartSeason(p.draft, rules),
    debut,
    final,
    rate: earn.rate,
  };
}

/**
 * Projections for every team. players: search-index rows. abbrToTid: current SHL team
 * abbreviation -> franchise ID. Returns Map tid -> [{ player, kind, ...projection }].
 */
export function projectLeague({ players, abbrToTid, historyIndex, currentSeason, elapsedFraction, rules }) {
  const byTeam = new Map();
  const push = (tid, entry) => { if (!byTeam.has(tid)) byTeam.set(tid, []); byTeam.get(tid).push(entry); };
  for (const p of players) {
    if (p.tpe == null || p.draft == null) continue;
    const history = p.shlIndexID != null ? historyIndex.get(p.shlIndexID) ?? [] : [];
    const playingNow = history.some((h) => h.season === currentSeason);
    if (p.league === 'SHL' && (p.status === 'active' || (p.status === 'retired' && playingNow))) {
      const tid = abbrToTid.get(p.team);
      if (tid == null) continue;
      push(tid, { player: p, kind: 'roster', ...projectPlayer(p, { history, currentSeason, elapsedFraction, rules, kind: 'roster' }) });
    } else if (p.league === 'SMJHL' && p.status === 'active' && p.rights != null) {
      push(p.rights, { player: p, kind: 'prospect', ...projectPlayer(p, { history: [], currentSeason, elapsedFraction, rules, kind: 'prospect' }) });
    }
  }
  return byTeam;
}

/** Is this projected player on the team (and in the SHL) in `season`? */
export function onTeam(e, season) {
  if (season > e.lastSeason) return false;
  if (e.kind === 'prospect') return season >= e.debut;
  return true;
}

/**
 * Team strength per season: the sum of the top `topN` projected TPE among players on the
 * team that season. Returns Map tid -> [{ season, total, count }].
 */
export function teamTotals(byTeam, seasons, topN = 20) {
  const out = new Map();
  for (const [tid, list] of byTeam) {
    out.set(tid, seasons.map((season) => {
      const tpes = list.filter((e) => onTeam(e, season)).map((e) => e.tpeBySeason.get(season)).filter((v) => v != null).sort((a, b) => b - a);
      return { season, total: tpes.slice(0, topN).reduce((s, v) => s + v, 0), count: Math.min(tpes.length, topN) };
    }));
  }
  return out;
}

/** League average and this team's rank (1 = highest) per season. */
export function leagueContext(totals, tid, seasons) {
  return seasons.map((season, i) => {
    const all = [...totals.values()].map((t) => t[i].total);
    const mine = totals.get(tid)?.[i].total ?? 0;
    return { season, total: mine, avg: all.reduce((s, v) => s + v, 0) / (all.length || 1), rank: 1 + all.filter((v) => v > mine).length, of: all.length };
  });
}
