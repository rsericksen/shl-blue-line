// Leaderboards over a league history file (data/shl-history.json or smjhl-history.json):
// one season or all-time, whole league or one franchise, by position. Pure functions.

const unpack = (fields, rows) => rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));
const per = (a, b) => (b ? a / b : null);

/** Skater stats. `rate` stats need a minimum number of games; `better` defaults to high. */
export const SKATER_STATS = [
  { key: 'p', label: 'Points', get: (e) => e.g + e.a },
  { key: 'g', label: 'Goals', get: (e) => e.g },
  { key: 'a', label: 'Assists', get: (e) => e.a },
  { key: 'ppg', label: 'Points / game', get: (e) => per(e.g + e.a, e.gp), rate: true, fmt: 'dec2' },
  { key: 'pm', label: 'Plus/minus', get: (e) => e.pm, fmt: 'signed' },
  { key: 'shots', label: 'Shots', get: (e) => e.shots },
  { key: 'hits', label: 'Hits', get: (e) => e.hits },
  { key: 'blocks', label: 'Blocked shots', get: (e) => e.blocks },
  { key: 'pim', label: 'Penalty minutes', get: (e) => e.pim },
  { key: 'gp', label: 'Games', get: (e) => e.gp },
  { key: 'tpe', label: 'TPE', careerLabel: 'Peak TPE', get: (e) => e.tpe, from: 53 },
];
export const GOALIE_STATS = [
  { key: 'w', label: 'Wins', get: (e) => e.w },
  { key: 'so', label: 'Shutouts', get: (e) => e.so },
  { key: 'svpct', label: 'Save %', get: (e) => (e.sa ? 1 - e.ga / e.sa : null), rate: true, fmt: 'sv' },
  { key: 'gaa', label: 'Goals against avg.', get: (e) => (e.min ? (e.ga * 60) / e.min : null), rate: true, better: 'low', fmt: 'dec2' },
  { key: 'gp', label: 'Games', get: (e) => e.gp },
  { key: 'tpe', label: 'TPE', careerLabel: 'Peak TPE', get: (e) => e.tpe, from: 53 },
];

const groupOf = (pos) => (pos === 'D' || pos === 'LD' || pos === 'RD' ? 'D' : 'F');
const SKATER_SUM = ['gp', 'g', 'a', 'pm', 'pim', 'shots', 'hits', 'blocks', 'toi'];
const GOALIE_SUM = ['gp', 'min', 'sa', 'ga', 'w', 'so'];

/**
 * Player entries for a view. opts: { season | null (all-time), tid | null (whole league),
 * pos: 'skaters' | 'F' | 'D' | 'G' }. Each entry: { id, name, pos, team, seasons, ...totals,
 * qualified } where `qualified` gates rate stats (a share of the season's games, or a career
 * minimum all-time).
 */
export function entries(dataset, { season = null, tid = null, pos = 'skaters', minGpShare = 0.25, careerMinGp = { skater: 150, goalie: 80 } } = {}) {
  const goalie = pos === 'G';
  const rows = unpack(goalie ? dataset.goalieFields : dataset.skaterFields, goalie ? dataset.goalies : dataset.skaters)
    .filter((r) => (season == null || r.season === season) && (tid == null || r.tid === tid))
    .filter((r) => goalie || pos === 'skaters' || groupOf(r.pos) === pos);
  const teamAbbr = (r) => dataset.seasonTeams?.[r.season]?.[r.tid] ?? '';

  if (season != null) {
    // Season view: the season's longest schedule sets the games threshold for rate stats.
    const allSeason = unpack(dataset.skaterFields, dataset.skaters).filter((r) => r.season === season);
    const maxGp = Math.max(1, ...allSeason.map((r) => r.gp));
    return rows.map((r) => ({
      ...r,
      name: dataset.names[r.id] ?? String(r.id),
      pos: goalie ? 'G' : r.pos,
      team: teamAbbr(r),
      seasons: 1,
      qualified: r.gp >= minGpShare * maxGp,
    }));
  }

  // All-time: career totals (within the franchise when tid is set); TPE = career peak.
  const byId = new Map();
  for (const r of rows.sort((a, b) => a.season - b.season)) {
    if (!byId.has(r.id)) {
      byId.set(r.id, { id: r.id, name: dataset.names[r.id] ?? String(r.id), seasons: 0, tpe: null,
        ...Object.fromEntries((goalie ? GOALIE_SUM : SKATER_SUM).map((k) => [k, 0])) });
    }
    const e = byId.get(r.id);
    for (const k of goalie ? GOALIE_SUM : SKATER_SUM) e[k] += r[k] ?? 0;
    if (r.tpe != null) e.tpe = Math.max(e.tpe ?? 0, r.tpe);
    e.seasons++;
    e.pos = goalie ? 'G' : r.pos;
    e.team = teamAbbr(r); // latest team in scope
    e.first = e.first ?? r.season;
    e.last = r.season;
  }
  const min = goalie ? careerMinGp.goalie : careerMinGp.skater;
  return [...byId.values()].map((e) => ({ ...e, qualified: e.gp >= min }));
}

/** Top `n` for one stat. Ties share a rank. Rate stats only rank qualified players. */
export function leaderboard(list, stat, n = 10) {
  const better = stat.better === 'low' ? -1 : 1;
  const ranked = list
    .filter((e) => !stat.rate || e.qualified)
    .map((e) => ({ e, v: stat.get(e) }))
    .filter((x) => x.v != null && Number.isFinite(x.v) && (stat.rate || x.v !== 0))
    .sort((a, b) => better * (b.v - a.v) || a.e.name.localeCompare(b.e.name));
  const out = [];
  for (let i = 0; i < ranked.length && out.length < n; i++) {
    const tiedAbove = i > 0 && ranked[i].v === ranked[i - 1].v;
    out.push({ ...ranked[i].e, value: ranked[i].v, rank: tiedAbove ? out.at(-1).rank : i + 1 });
  }
  return out;
}

/** Franchises (ID, current name) that played in a league history file, by name. */
export function franchiseList(dataset) {
  const seen = new Set(dataset.skaters.map((r) => r[dataset.skaterFields.indexOf('tid')]));
  return [...seen].filter((t) => t != null).map((tid) => ({ tid, name: dataset.franchises?.[tid]?.name ?? `Team ${tid}` }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * TPE gained per player from daily snapshot files over the last `days` days (or since
 * tracking started when history is shorter). Returns [{pid, gain, from, to}] and the
 * actual window used.
 */
export function tpeGains(files, days) {
  const dates = [...new Set(files.flatMap((f) => Object.keys(f.days)))].sort();
  if (dates.length < 2) return { rows: [], from: dates[0] ?? null, to: dates[0] ?? null };
  const to = dates.at(-1);
  const cutoff = Date.parse(`${to}T00:00:00Z`) - days * 86400000;
  const from = [...dates].reverse().find((d) => Date.parse(`${d}T00:00:00Z`) <= cutoff) ?? dates[0];
  const valueOn = (date) => {
    const m = new Map();
    for (const f of files) {
      const arr = f.days[date];
      if (arr) f.pids.forEach((pid, i) => { if (arr[i] != null) m.set(pid, arr[i]); });
    }
    return m;
  };
  const a = valueOn(from);
  const b = valueOn(to);
  const rows = [];
  for (const [pid, v] of b) if (a.has(pid)) rows.push({ pid, gain: v - a.get(pid), from, to });
  return { rows, from, to };
}
