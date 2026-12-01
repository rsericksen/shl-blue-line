// Homepage snapshot: current-season leaders, milestone watch and reigning champions, built
// nightly into data/home.json from the league history files. Pure functions.
import { GOALIE_STATS, SKATER_STATS, entries, leaderboard } from './leaders.js';
import { careerTotals, nextMilestone } from './milestones.js';

const unpack = (fields, rows) => rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));

/** Longest schedule (max GP) of a season in a history file. */
export function seasonLength(dataset, season) {
  const gi = dataset.skaterFields.indexOf('gp');
  const si = dataset.skaterFields.indexOf('season');
  return Math.max(0, ...dataset.skaters.filter((r) => r[si] === season).map((r) => r[gi]));
}

export const LEADER_BOARDS = [
  { key: 'p', pos: 'skaters' }, { key: 'g', pos: 'skaters' }, { key: 'a', pos: 'skaters' },
  { key: 'w', pos: 'G' }, { key: 'svpct', pos: 'G' },
];

/** Top `n` of each board for one season. pidOf(indexID) links to player pages. */
export function seasonLeaders(dataset, season, pidOf, n = 5) {
  const lists = { skaters: entries(dataset, { season, pos: 'skaters' }), G: entries(dataset, { season, pos: 'G' }) };
  return LEADER_BOARDS.map(({ key, pos }) => {
    const stat = (pos === 'G' ? GOALIE_STATS : SKATER_STATS).find((s) => s.key === key);
    return {
      key, label: stat.label, fmt: stat.fmt ?? null,
      rows: leaderboard(lists[pos], stat, n).map((e) => ({
        rank: e.rank, name: e.name, pid: pidOf(e.id) ?? null, team: e.team, gp: e.gp, value: e.value,
      })),
    };
  });
}

const LABELS = { p: 'points', g: 'goals', a: 'assists', gp: 'games', w: 'wins', so: 'shutouts' };

/**
 * Career milestones for players in the current season.
 * reached: marks crossed this season (largest per player and stat).
 * upcoming: the next mark, when this season's pace (games left x per-game rate) gets there;
 * `games` = estimated games needed. marks: config/stats.json milestones {skater, goalie}.
 */
export function milestoneWatch(dataset, season, length, marks, pidOf, { limit = 8 } = {}) {
  const totals = careerTotals(dataset);
  const out = { reached: [], upcoming: [] };
  const groups = [
    ['skater', unpack(dataset.skaterFields, dataset.skaters), totals.skaters, (r) => ({ gp: r.gp, g: r.g, a: r.a, p: r.g + r.a })],
    ['goalie', unpack(dataset.goalieFields, dataset.goalies), totals.goalies, (r) => ({ gp: r.gp, w: r.w, so: r.so ?? 0 })],
  ];
  for (const [kind, rows, board, vals] of groups) {
    const now = new Map(); // id -> this season's totals (a traded player has several rows)
    for (const r of rows) {
      if (r.season !== season) continue;
      const e = now.get(r.id) ?? { id: r.id, team: dataset.seasonTeams?.[season]?.[r.tid] ?? '' };
      for (const [k, v] of Object.entries(vals(r))) e[k] = (e[k] ?? 0) + v;
      e.team = dataset.seasonTeams?.[season]?.[r.tid] ?? e.team; // latest team
      now.set(r.id, e);
    }
    for (const cur of now.values()) {
      const career = board.get(cur.id)?.total;
      if (!career) continue;
      const base = { name: dataset.names[cur.id] ?? String(cur.id), pid: pidOf(cur.id) ?? null, team: cur.team, kind };
      const left = Math.max(0, length - cur.gp);
      for (const [k, list] of Object.entries(marks[kind])) {
        const total = career[k] ?? 0;
        const before = total - (cur[k] ?? 0);
        const crossed = list.filter((m) => before < m && m <= total);
        // Past the configured list, marks continue in steps of the last gap.
        const beyond = nextMilestone(before, list);
        if (!crossed.length && beyond && beyond.mark <= total && beyond.mark > list.at(-1)) crossed.push(beyond.mark);
        if (crossed.length) out.reached.push({ ...base, stat: k, label: LABELS[k], mark: Math.max(...crossed), total });
        const next = nextMilestone(total, list);
        if (!next || cur.gp === 0) continue;
        const rate = k === 'gp' ? 1 : (cur[k] ?? 0) / cur.gp;
        if (rate <= 0 || next.more > rate * left) continue;
        out.upcoming.push({ ...base, stat: k, label: LABELS[k], mark: next.mark, total, more: next.more, games: Math.ceil(next.more / rate) });
      }
    }
  }
  // Bigger marks first; games are the least special, so they sort after other stats.
  const weight = (x) => (x.stat === 'gp' ? 0.5 : 1) * x.mark;
  out.reached.sort((a, b) => weight(b) - weight(a) || a.name.localeCompare(b.name));
  out.upcoming.sort((a, b) => a.games - b.games || weight(b) - weight(a) || a.name.localeCompare(b.name));
  out.reached = out.reached.slice(0, limit);
  out.upcoming = out.upcoming.slice(0, limit);
  return out;
}

/** Latest season with a champion (place 1) in champions.json for a league ID, with names. */
export function reigningChampion(champions, leagueId, dataset) {
  const seasons = champions.leagues?.[leagueId]?.seasons ?? {};
  const done = Object.entries(seasons).filter(([, p]) => Object.values(p).includes(1)).map(([s]) => Number(s));
  if (!done.length) return null;
  const season = Math.max(...done);
  const abbr = Object.entries(seasons[season]).find(([, v]) => v === 1)[0];
  const runnerUp = Object.entries(seasons[season]).find(([, v]) => v === 2)?.[0] ?? null;
  const tidOf = (a) => Object.entries(dataset.seasonTeams?.[season] ?? {}).find(([, x]) => x === a)?.[0];
  const nameOf = (a) => (a == null ? null : dataset.franchises?.[tidOf(a)]?.name ?? a);
  const tid = tidOf(abbr);
  return { season, abbr, name: nameOf(abbr), tid: tid == null ? null : Number(tid), runnerUp, runnerUpName: nameOf(runnerUp) };
}
