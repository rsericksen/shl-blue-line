// Career totals, all-time and franchise ranks, and next milestones from the SHL
// history dataset (regular season, S1+). Pure functions.

const SKATER_STATS = ['p', 'g', 'a', 'gp'];
const GOALIE_STATS = ['w', 'so', 'gp'];

const unpack = (fields, rows) => rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));

/** Per-player career totals, overall and per franchise (team ID). */
export function careerTotals(dataset) {
  const add = (map, id, tid, vals) => {
    if (!map.has(id)) map.set(id, { id, total: {}, byTid: new Map() });
    const e = map.get(id);
    for (const [k, v] of Object.entries(vals)) e.total[k] = (e.total[k] ?? 0) + v;
    if (tid != null) {
      if (!e.byTid.has(tid)) e.byTid.set(tid, {});
      const t = e.byTid.get(tid);
      for (const [k, v] of Object.entries(vals)) t[k] = (t[k] ?? 0) + v;
    }
  };
  const skaters = new Map();
  for (const r of unpack(dataset.skaterFields, dataset.skaters)) {
    add(skaters, r.id, r.tid, { gp: r.gp, g: r.g, a: r.a, p: r.g + r.a });
  }
  const goalies = new Map();
  for (const r of unpack(dataset.goalieFields, dataset.goalies)) {
    add(goalies, r.id, r.tid, { gp: r.gp, w: r.w, so: r.so ?? 0 });
  }
  return { skaters, goalies };
}

/**
 * Rank of `value` for `stat` among `totals` (Map from careerTotals), optionally within
 * one franchise. The player's own entry (playerId) is replaced by `value`, so live
 * stats can be ranked against the daily history file. Ties share a rank.
 */
export function rankFor(totals, stat, playerId, value, { tid = null, names = {}, ahead = 1 } = {}) {
  const others = [];
  for (const e of totals.values()) {
    if (e.id === playerId) continue;
    const v = tid == null ? e.total[stat] : e.byTid.get(tid)?.[stat];
    if (v) others.push({ id: e.id, name: names[e.id] ?? String(e.id), value: v });
  }
  const above = others.filter((o) => o.value > value).sort((a, b) => a.value - b.value);
  const rank = above.length + 1;
  return {
    rank,
    of: others.length + (value > 0 ? 1 : 0),
    // Closest players above: how many more it takes to pass each (strictly more).
    next: above.slice(0, ahead).map((o) => ({
      ...o,
      rank: 1 + others.filter((x) => x.value > o.value).length,
      toPass: o.value - value + 1,
      tiedWith: others.filter((x) => x.value === o.value).length - 1, // others at the same total
    })),
  };
}

/** First milestone above `value`; past the list, continue in steps of the last gap. */
export function nextMilestone(value, marks) {
  for (const m of marks) if (m > value) return { mark: m, more: m - value };
  if (!marks.length) return null;
  const step = marks.length > 1 ? marks.at(-1) - marks.at(-2) : marks[0];
  const mark = Math.floor(value / step) * step + step;
  return { mark, more: mark - value };
}

export const statsFor = (goalie) => (goalie ? GOALIE_STATS : SKATER_STATS);
