// Team page model: team percentile tiles, season trend from game results, the player
// effectiveness grid, and franchise history. Pure functions over raw API rows.
import { percentileRanks, positionGroup } from './comps.js';

const per = (a, b) => (b ? a / b : null);
const sum = (rows, f) => rows.reduce((s, r) => s + (Number(f(r)) || 0), 0);

/**
 * Team metric definitions. `better` = 'high' | 'low'. `from` = first season with data.
 * Each `get` receives the team context built in teamContexts().
 */
export const TEAM_METRICS = [
  { key: 'ptsPct', group: 'Results', label: 'Points %', fmt: 'pct1', better: 'high', from: 1, get: (t) => per(t.st.pts, 2 * t.st.gp) },
  { key: 'gdpg', group: 'Results', label: 'Goal diff / game', fmt: 'signed2', better: 'high', from: 1, get: (t) => per(t.st.gf - t.st.ga, t.st.gp) },
  { key: 'gfpg', group: 'Offense', label: 'Goals for / game', fmt: 'dec2', better: 'high', from: 1, get: (t) => per(t.st.gf, t.st.gp) },
  { key: 'sfpg', group: 'Offense', label: 'Shots for / game', fmt: 'dec1', better: 'high', from: 1, get: (t) => per(t.shotsFor, t.st.gp) },
  { key: 'shpct', group: 'Offense', label: 'Shooting %', fmt: 'pct1', better: 'high', from: 1, get: (t) => per(t.st.gf, t.shotsFor) },
  { key: 'cfpct', group: 'Offense', label: 'Corsi %', fmt: 'pct1', better: 'high', from: 53, get: (t) => per(t.cf, t.cf + t.ca) },
  { key: 'gapg', group: 'Defense', label: 'Goals against / game', fmt: 'dec2', better: 'low', from: 1, get: (t) => per(t.st.ga, t.st.gp) },
  { key: 'sapg', group: 'Defense', label: 'Shots against / game', fmt: 'dec1', better: 'low', from: 1, get: (t) => per(t.shotsAgainst, t.st.gp) },
  { key: 'svpct', group: 'Defense', label: 'Save %', fmt: 'sv', better: 'high', from: 1, get: (t) => (t.shotsAgainst ? 1 - t.goalieGA / t.shotsAgainst : null) },
  { key: 'pdo', group: 'Defense', label: 'PDO', fmt: 'dec1', better: 'high', from: 1, get: (t) => {
    const sh = per(t.st.gf, t.shotsFor);
    const sv = t.shotsAgainst ? 1 - t.goalieGA / t.shotsAgainst : null;
    return sh == null || sv == null ? null : (sh + sv) * 100;
  } },
  { key: 'pppct', group: 'Special teams', label: 'Power play %', fmt: 'pct1', better: 'high', from: 66, get: (t) => t.ts && per(t.ts.ppGoalsFor, t.ts.ppOpportunities) },
  { key: 'pkpct', group: 'Special teams', label: 'Penalty kill %', fmt: 'pct1', better: 'high', from: 66, get: (t) => t.ts && (t.ts.shOpportunities ? 1 - t.ts.ppGoalsAgainst / t.ts.shOpportunities : null) },
  { key: 'fopct', group: 'Special teams', label: 'Faceoff %', fmt: 'pct1raw', better: 'high', from: 66, get: (t) => t.ts?.faceoffPct ?? null },
  { key: 'hitspg', group: 'Physical', label: 'Hits / game', fmt: 'dec1', better: 'high', from: 1, get: (t) => per(t.hits, t.st.gp) },
  { key: 'blkpg', group: 'Physical', label: 'Blocks / game', fmt: 'dec1', better: 'high', from: 1, get: (t) => per(t.blocks, t.st.gp) },
  { key: 'tkpg', group: 'Physical', label: 'Takeaways / game', fmt: 'dec1', better: 'high', from: 1, get: (t) => per(t.takeaways, t.st.gp) },
  { key: 'gvpg', group: 'Physical', label: 'Giveaways / game', fmt: 'dec1', better: 'low', from: 1, get: (t) => per(t.giveaways, t.st.gp) },
];

/**
 * One context per team for a season. standings: rows from team-history (objects with
 * tid, gp, gf, ga, pts...). teams: index teams for that season (id, abbreviation).
 * teamStats: index teams/stats rows (S66+, else []). skaters/goalies: season stat lines.
 */
export function teamContexts({ standings, teams, teamStats = [], skaters = [], goalies = [] }) {
  const abbrOf = new Map(teams.map((t) => [t.id, t.abbreviation]));
  const tsBy = new Map(teamStats.map((t) => [t.id, t]));
  return standings.map((st) => {
    const abbr = abbrOf.get(st.tid) ?? st.abbr;
    const sk = skaters.filter((r) => r.team === abbr);
    const gl = goalies.filter((r) => r.team === abbr);
    const ts = tsBy.get(st.tid) ?? null;
    return {
      tid: st.tid,
      abbr,
      st,
      ts,
      // Prefer official team totals; fall back to summing player lines.
      shotsFor: ts?.shotsFor ?? sum(sk, (r) => r.shotsOnGoal),
      shotsAgainst: ts?.shotsAgainst ?? sum(gl, (r) => r.shotsAgainst),
      goalieGA: sum(gl, (r) => r.goalsAgainst),
      hits: ts?.hits ?? sum(sk, (r) => r.hits),
      blocks: ts?.shotsBlocked ?? sum(sk, (r) => r.shotsBlocked),
      takeaways: ts?.takeaways ?? sum(sk, (r) => r.takeaways),
      giveaways: ts?.giveaways ?? sum(sk, (r) => r.giveaways),
      // Summed on-ice shot attempts: every skater on the ice counts each event, but the
      // ratio CF / (CF + CA) is the team's Corsi share.
      cf: sum(sk, (r) => r.advancedStats?.CF),
      ca: sum(sk, (r) => r.advancedStats?.CA),
    };
  });
}

/**
 * Percentile tiles for one team: each metric's value, percentile among that season's
 * teams (100 = best, direction-aware) and rank (1 = best). Metrics without data are skipped.
 */
export function teamTiles(contexts, tid, season) {
  const out = [];
  for (const m of TEAM_METRICS) {
    if (season < m.from) continue;
    const vals = contexts.map((t) => ({ tid: t.tid, v: m.get(t) })).filter((x) => x.v != null && Number.isFinite(x.v));
    const mine = vals.find((x) => x.tid === tid);
    if (!mine || vals.length < 2) continue;
    // Untracked in older seasons (e.g. takeaways before they were recorded): every team ties.
    if (vals.every((x) => x.v === vals[0].v)) continue;
    const signed = vals.map((x) => (m.better === 'low' ? -x.v : x.v));
    const pcts = percentileRanks(signed);
    const idx = vals.indexOf(mine);
    const rank = 1 + signed.filter((s) => s > signed[idx]).length;
    out.push({ ...m, value: mine.v, pct: pcts[idx], rank, of: vals.length, leagueAvg: vals.reduce((s, x) => s + x.v, 0) / vals.length });
  }
  return out;
}

/**
 * Game-by-game results for one team, in order, with running goal differential and
 * points. Overtime/shootout losses earn a point.
 */
export function seasonTrend(schedule, tid) {
  const games = schedule
    .filter((g) => g.played && g.type === 'Regular Season' && (g.homeTeam === tid || g.awayTeam === tid))
    .sort((a, b) => a.gameid - b.gameid);
  let gd = 0, pts = 0, w = 0, l = 0, otl = 0;
  return games.map((g, i) => {
    const home = g.homeTeam === tid;
    const gf = home ? g.homeScore : g.awayScore;
    const ga = home ? g.awayScore : g.homeScore;
    const extra = g.overtime || g.shootout;
    let result;
    if (gf > ga) { result = 'W'; w++; pts += 2; } else if (extra) { result = 'OTL'; otl++; pts += 1; } else { result = 'L'; l++; }
    gd += gf - ga;
    return {
      n: i + 1, date: g.date, opponent: home ? g.awayTeam : g.homeTeam, home, gf, ga, result,
      ot: g.overtime ? (g.shootout ? 'SO' : 'OT') : '', gd, pts, record: `${w}-${l}-${otl}`,
    };
  });
}

/** Skater columns of the effectiveness grid. All are per game unless noted. */
export const SKATER_COLUMNS = [
  { key: 'p', label: 'P/GP', title: 'Points per game', get: (r) => per(r.points, r.gamesPlayed), fmt: 'dec2' },
  { key: 'g', label: 'G/GP', title: 'Goals per game', get: (r) => per(r.goals, r.gamesPlayed), fmt: 'dec2' },
  { key: 'a', label: 'A/GP', title: 'Assists per game', get: (r) => per(r.assists, r.gamesPlayed), fmt: 'dec2' },
  { key: 'shots', label: 'SOG/GP', title: 'Shots on goal per game', get: (r) => per(r.shotsOnGoal, r.gamesPlayed), fmt: 'dec1' },
  { key: 'cfrel', label: 'CF% rel', title: 'Corsi % relative to team (on-ice shot attempt share vs. teammates)', get: (r) => r.advancedStats?.CFPctRel ?? null, fmt: 'signed1', from: 53 },
  { key: 'gf60', label: 'GF/60', title: 'Team goals for per 60 minutes on ice', get: (r) => r.advancedStats?.GF60 ?? null, fmt: 'dec1', from: 53 },
  { key: 'ga60', label: 'GA/60', title: 'Team goals against per 60 minutes on ice (lower is better)', get: (r) => r.advancedStats?.GA60 ?? null, fmt: 'dec1', better: 'low', from: 53 },
  { key: 'hits', label: 'Hits/GP', title: 'Hits per game', get: (r) => per(r.hits, r.gamesPlayed), fmt: 'dec1' },
  { key: 'blocks', label: 'Blk/GP', title: 'Blocked shots per game', get: (r) => per(r.shotsBlocked, r.gamesPlayed), fmt: 'dec1' },
  { key: 'tk', label: 'TK/GP', title: 'Takeaways per game', get: (r) => per(r.takeaways, r.gamesPlayed), fmt: 'dec2' },
  { key: 'off', label: 'Off. rtg', title: 'Sim offensive game rating', get: (r) => r.offensiveGameRating || null, fmt: 'int', from: 53 },
  { key: 'def', label: 'Def. rtg', title: 'Sim defensive game rating', get: (r) => r.defensiveGameRating || null, fmt: 'int', from: 53 },
  { key: 'rtg', label: 'Rating', title: 'Sim overall game rating', get: (r) => r.gameRating || null, fmt: 'int', from: 53 },
  { key: 'toi', label: 'TOI/GP', title: 'Ice time per game (minutes)', get: (r) => per(r.timeOnIce, r.gamesPlayed * 60), fmt: 'dec1' },
];

export const GOALIE_COLUMNS = [
  { key: 'sv', label: 'SV%', title: 'Save percentage', get: (r) => (r.shotsAgainst ? 1 - r.goalsAgainst / r.shotsAgainst : null), fmt: 'sv' },
  { key: 'gaa', label: 'GAA', title: 'Goals against average (lower is better)', get: (r) => (r.minutes ? (r.goalsAgainst * 60) / r.minutes : null), fmt: 'dec2', better: 'low' },
  { key: 'wpg', label: 'W/GP', title: 'Wins per game played', get: (r) => per(r.wins, r.gamesPlayed), fmt: 'dec2' },
  { key: 'so', label: 'SO', title: 'Shutouts', get: (r) => r.shutouts ?? 0, fmt: 'int' },
  { key: 'rtg', label: 'Rating', title: 'Sim overall game rating', get: (r) => r.gameRating || null, fmt: 'int', from: 53 },
  { key: 'gp', label: 'GP', title: 'Games played', get: (r) => r.gamesPlayed, fmt: 'int' },
];

/**
 * Effectiveness grid: each team player's percentile in every column, against everyone in
 * the league at the same position group that season with at least minGpShare of the max
 * games. Players below that threshold still appear, flagged, with percentiles placed
 * against the same qualified pool.
 */
export function playerGrid({ skaters, goalies, abbr, season, minGpShare = 0.25 }) {
  const maxGp = Math.max(1, ...skaters.map((r) => r.gamesPlayed), ...goalies.map((r) => r.gamesPlayed));
  const build = (rows, columns, groupOf) => {
    // Drop columns the league didn't track that season (every value identical, e.g. all 0).
    const cols = columns.filter((c) => {
      if (season < (c.from ?? 1)) return false;
      const vals = rows.map((r) => c.get(r)).filter((v) => v != null && Number.isFinite(v));
      return vals.length > 1 && vals.some((v) => v !== vals[0]);
    });
    const pools = new Map();
    for (const r of rows) {
      if (r.gamesPlayed < minGpShare * maxGp) continue;
      const g = groupOf(r);
      if (!pools.has(g)) pools.set(g, []);
      pools.get(g).push(r);
    }
    const sortedPool = new Map(); // group|col -> sorted signed values
    for (const [g, pool] of pools) {
      for (const c of cols) {
        const vals = pool.map((r) => c.get(r)).filter((v) => v != null && Number.isFinite(v))
          .map((v) => (c.better === 'low' ? -v : v)).sort((a, b) => a - b);
        sortedPool.set(`${g}|${c.key}`, vals);
      }
    }
    const pctOf = (sorted, v) => {
      if (!sorted?.length) return null;
      let lo = 0, hi = 0;
      for (const s of sorted) { if (s < v) lo++; if (s <= v) hi++; }
      return (100 * (lo + 0.5 * (hi - lo))) / sorted.length;
    };
    const mine = rows.filter((r) => r.team === abbr);
    return {
      columns: cols,
      rows: mine.map((r) => {
        const g = groupOf(r);
        const cells = cols.map((c) => {
          const v = c.get(r);
          if (v == null || !Number.isFinite(v)) return { key: c.key, value: null, pct: null };
          return { key: c.key, value: v, pct: pctOf(sortedPool.get(`${g}|${c.key}`), c.better === 'low' ? -v : v) };
        });
        return { id: r.id, name: r.name, position: r.position, group: g, gp: r.gamesPlayed, qualified: r.gamesPlayed >= minGpShare * maxGp, cells };
      }).sort((a, b) => b.gp - a.gp),
    };
  };
  return {
    skaters: build(skaters, SKATER_COLUMNS, (r) => positionGroup(r.position)),
    goalies: build(goalies, GOALIE_COLUMNS, () => 'G'),
  };
}

/** A franchise's seasons from team-history rows (objects), newest first. */
export function franchiseSeasons(history, tid) {
  return history.filter((r) => r.tid === tid).sort((a, b) => b.season - a.season);
}

/** Top-N franchise leaders per stat from milestones.careerTotals(). */
export function franchiseLeaders(totals, tid, names, n = 10) {
  const top = (map, stat) => [...map.values()]
    .map((e) => ({ id: e.id, name: names[e.id] ?? String(e.id), value: e.byTid.get(tid)?.[stat] ?? 0 }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, n);
  return {
    p: top(totals.skaters, 'p'), g: top(totals.skaters, 'g'), a: top(totals.skaters, 'a'), gp: top(totals.skaters, 'gp'),
    w: top(totals.goalies, 'w'), so: top(totals.goalies, 'so'),
  };
}

/**
 * Each team's playoff run from an index playoff bracket (standings/playoffs: a list of
 * rounds, each a list of series {team1:{id,wins,abbr}, team2:{...}}). Returns
 * Map tid -> {round, seriesWon, champion, finalist, eliminatedBy, lastSeries} and the
 * number of rounds. complete: the season is over, so every series is decided (early
 * seasons weren't all best-of-seven). For the current season, a series in the latest
 * round counts as decided once a team has 4 wins; earlier rounds are always finished.
 */
export function playoffRuns(bracket, { complete = true, totalRounds } = {}) {
  const runs = new Map();
  const listed = bracket?.length ?? 0;
  // An in-progress bracket only lists the rounds played so far; the final is round totalRounds.
  const rounds = totalRounds ?? listed;
  bracket?.forEach((series, i) => {
    for (const s of series) {
      const a = s.team1, b = s.team2;
      const decided = complete || i < listed - 1 || Math.max(a.wins, b.wins) >= 4;
      for (const [me, opp] of [[a, b], [b, a]]) {
        const won = decided && me.wins > opp.wins;
        const r = runs.get(me.id) ?? { round: 0, seriesWon: 0, champion: false, finalist: false, eliminatedBy: null };
        r.round = i + 1;
        if (won) r.seriesWon++;
        else if (decided) r.eliminatedBy = opp.abbr;
        r.lastSeries = { round: i + 1, opponent: opp.abbr, wins: me.wins, losses: opp.wins, decided };
        if (i === rounds - 1) { r.finalist = true; r.champion = won; }
        runs.set(me.id, r);
      }
    }
  });
  return { runs, rounds };
}

/** Short description of a playoff run: "Won the Challenge Cup", "Lost in final", "Lost in round 2". */
export function playoffResultText(run, rounds) {
  if (!run || !run.round) return 'Missed playoffs';
  if (run.champion) return 'Won the Challenge Cup';
  const s = run.lastSeries;
  if (!s.decided) return run.finalist ? 'In the final' : `In round ${run.round}`;
  if (run.finalist) return 'Lost in final';
  if (run.round === rounds - 1) return 'Lost in semifinal';
  return `Lost in round ${run.round}`;
}

/** Franchise trophy case from team-history rows (with po/pow/champ fields). */
export function franchiseTrophies(history, tid) {
  const mine = history.filter((r) => r.tid === tid).sort((a, b) => a.season - b.season);
  return {
    championships: mine.filter((r) => r.champ === 1).map((r) => r.season),
    finals: mine.filter((r) => r.po > 0 && r.po === r.rounds).map((r) => r.season),
    playoffs: mine.filter((r) => r.po > 0).length,
    seriesWon: mine.reduce((s, r) => s + (r.pow ?? 0), 0),
    firstPlace: mine.filter((r) => r.pos === 1).map((r) => r.season),
    seasons: mine.length,
  };
}

/** Playoff result for one team-history row, e.g. "Won the Challenge Cup · beat MIN 4–2". */
export function seasonPlayoffText(row, currentSeason) {
  if (!row.po) return row.season === currentSeason ? 'Season in progress' : 'Missed playoffs';
  const score = row.opp ? ` ${row.sw}–${row.sl}` : '';
  if (row.champ) return `Won the Challenge Cup · beat ${row.opp}${score}`;
  if (row.season === currentSeason && row.sw < 4 && row.sl < 4) return `In round ${row.po} vs ${row.opp}${score}`;
  if (row.po === row.rounds) return `Lost in final to ${row.opp}${score}`;
  if (row.po === row.rounds - 1) return `Lost in semifinal to ${row.opp}${score}`;
  return `Lost in round ${row.po} to ${row.opp}${score}`;
}
