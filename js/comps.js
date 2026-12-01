// Comp engine: percentile profiles, career outcomes, nearest-neighbor comps and
// outcome probabilities. Pure functions over the compact history datasets
// (data/shl-history.json, data/nhl-history.json). Settings: config/comps.json.

// gr = the sim's overall game rating; cfrel = CF% relative to the team (SHL, S53+ only).
const SKATER_STATS = ['g', 'a', 'p', 'shots', 'hits', 'blocks', 'pim', 'toi', 'pm', 'gr', 'cfrel'];
const GOALIE_STATS = ['svpct', 'gaa', 'wpg', 'gpShare', 'gr'];

export function positionGroup(pos) {
  if (!pos) return 'F';
  const p = pos.toUpperCase();
  if (p === 'G' || p.startsWith('GOAL')) return 'G';
  if (p === 'D' || p === 'LD' || p === 'RD' || p.includes('DEF')) return 'D';
  return 'F';
}

/** Mid-rank percentile (0-100) of each value within its list. */
export function percentileRanks(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  const lower = (v) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; sorted[m] < v ? (lo = m + 1) : (hi = m); } return lo; };
  const upper = (v) => { let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi) >> 1; sorted[m] <= v ? (lo = m + 1) : (hi = m); } return lo; };
  return values.map((v) => (100 * (lower(v) + 0.5 * (upper(v) - lower(v)))) / n);
}

const unpack = (fields, rows) => rows.map((r) => Object.fromEntries(fields.map((f, i) => [f, r[i]])));

/**
 * Turn a history dataset into careers with per-season percentile profiles.
 * league: 'shl' | 'smjhl' | 'nhl'. Returns Map id -> career.
 */
export function prepareLeague(dataset, league, cfg) {
  const skaters = unpack(dataset.skaterFields, dataset.skaters).map((r) => ({ ...r, group: positionGroup(r.pos) }));
  const goalies = unpack(dataset.goalieFields, dataset.goalies).map((r) => ({ ...r, group: 'G' }));
  const all = [...skaters, ...goalies];

  const maxGp = new Map();
  for (const r of all) maxGp.set(r.season, Math.max(maxGp.get(r.season) || 0, r.gp));

  for (const r of skaters) {
    r.raw = {
      g: r.g / r.gp, a: r.a / r.gp, p: (r.g + r.a) / r.gp, shots: r.shots / r.gp,
      hits: r.hits == null ? null : r.hits / r.gp, blocks: r.blocks == null ? null : r.blocks / r.gp,
      pim: r.pim / r.gp, toi: r.toi / r.gp / 60, pm: r.pm / r.gp,
      gr: r.gr ?? null, cfrel: r.cfrel ?? null,
    };
  }
  for (const r of goalies) {
    r.raw = {
      svpct: r.sa > 0 ? 1 - r.ga / r.sa : null,
      gaa: r.min > 0 ? (r.ga * 60) / r.min : null,
      wpg: r.w / r.gp,
      gpShare: r.gp / maxGp.get(r.season),
      gr: r.gr ?? null,
    };
  }

  // Percentiles within (season, group) among qualified rows.
  const cells = new Map();
  for (const r of all) {
    r.qualified = r.gp >= cfg.minGpShare * maxGp.get(r.season);
    r.pct = {};
    if (!r.qualified) continue;
    const key = `${r.season}|${r.group}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(r);
  }
  for (const rows of cells.values()) {
    const stats = rows[0].group === 'G' ? GOALIE_STATS : SKATER_STATS;
    for (const s of stats) {
      const have = rows.filter((r) => r.raw[s] != null);
      // Lower GAA is better: rank its negative so 100 = best.
      const ranks = percentileRanks(have.map((r) => (s === 'gaa' ? -r.raw[s] : r.raw[s])));
      have.forEach((r, i) => { r.pct[s] = ranks[i]; });
    }
    if (league !== 'nhl') { // SHL and SMJHL ratings carry TPE (S53+)
      const have = rows.filter((r) => r.tpe != null);
      const ranks = percentileRanks(have.map((r) => r.tpe));
      have.forEach((r, i) => { r.pct.tpe = ranks[i]; });
    }
    // Overall value: a weighted blend of percentiles (whatever the season tracked), ranked
    // again within the cell so it is a percentile too (Star still means about the top 10%).
    const kind = rows[0].group === 'G' ? 'goalie' : 'skater';
    const vw = cfg.value?.[league]?.[kind] ?? cfg.value?.[kind]; // per-league weights override
    if (vw) {
      const blend = rows.map((r) => {
        let num = 0, den = 0;
        for (const [f, w] of Object.entries(vw)) if (r.pct[f] != null) { num += w * r.pct[f]; den += w; }
        return den ? num / den : null;
      });
      const have = rows.filter((_, i) => blend[i] != null);
      const ranks = percentileRanks(blend.filter((b) => b != null));
      have.forEach((r, i) => { r.pct.value = ranks[i]; });
    }
  }

  // Careers
  const careers = new Map();
  for (const r of all) {
    if (!careers.has(r.id)) careers.set(r.id, { id: r.id, name: dataset.names[r.id] ?? String(r.id), league, rows: [] });
    careers.get(r.id).rows.push(r);
  }
  const lastSeason = league === 'nhl' ? dataset.lastSeason : dataset.currentSeason;
  for (const c of careers.values()) {
    c.rows.sort((a, b) => a.season - b.season);
    const latest = c.rows.at(-1);
    c.group = latest.group;
    c.first = league === 'nhl' ? dataset.debut?.[c.id] ?? null : c.rows[0].season;
    c.last = latest.season;
    // Season number: first season of the career is 1.
    for (const r of c.rows) r.no = c.first == null ? null : r.season - c.first + 1;
    // Finished: no row in the league's latest season (SHL: current, NHL: last completed).
    c.done = c.last < lastSeason;
    c.totalGp = c.rows.reduce((s, r) => s + r.gp, 0);
    const tp = c.rows.map((r) => r.tpe).filter((v) => v != null);
    c.peakTpe = tp.length ? Math.max(...tp) : null;
    c.outcome = classifyOutcome(c, cfg);
  }
  if (league === 'shl') {
    const scale = peakTpeScale(careers, cfg, lastSeason);
    for (const c of careers.values()) c.peakPct = c.done && c.peakTpe != null ? scale(c.peakTpe, c.first) : null;
    careers.peakTpePct = scale;
  }
  return careers;
}

/**
 * Peak TPE -> percentile among completed careers that debuted within cfg.peakTpe.window
 * seasons (TPE levels drift over time), centered no later than currentSeason - maturedAfter.
 * Used to match a player's projected peak to comps.
 */
export function peakTpeScale(careers, cfg, currentSeason) {
  const win = cfg.peakTpe?.window ?? 5;
  const matured = currentSeason - (cfg.peakTpe?.maturedAfter ?? 12);
  const done = [...careers.values()].filter((c) => c.done && c.peakTpe != null && c.first != null && c.first > (cfg.shlCompsFromSeason ?? 53));
  return (tpe, season) => {
    if (tpe == null) return null;
    // Recent debuts that are already finished are mostly short careers (low peaks), so the era
    // window never centers later than seasons whose careers have had time to play out.
    const center = Math.min(season, matured);
    const pool = done.filter((c) => Math.abs(c.first - center) <= win).map((c) => c.peakTpe);
    return pool.length ? percentileRanks([...pool, tpe]).at(-1) : null;
  };
}

/** Production percentile of one season: points/GP for skaters, save % for goalies. */
export function productionPct(row) {
  return row.group === 'G' ? row.pct.svpct ?? null : row.pct.p ?? null;
}

/** The season score outcomes are built from (cfg.outcomes.metric): 'production', 'value', or 'best' of the two. */
export function outcomePct(row, cfg) {
  const prod = productionPct(row);
  const value = row.pct.value ?? prod;
  if (cfg.outcomes.metric === 'value') return value;
  // 'best': either track counts, so a pure scorer keeps his level and a two-way player gets credit.
  if (cfg.outcomes.metric === 'best') return prod == null ? value : Math.max(prod, value ?? prod);
  return prod;
}

/**
 * A career's best qualified season by season score (outcomePct); ties go to more games.
 * Used for finished careers, whose last season is often a decline year.
 */
export function bestSeason(career, cfg) {
  let best = null, bestScore = -1;
  for (const r of career.rows) {
    if (!r.qualified) continue;
    const v = outcomePct(r, cfg);
    if (v == null) continue;
    if (v > bestScore || (v === bestScore && r.gp > best.gp)) { best = r; bestScore = v; }
  }
  return best;
}

/** Outcome category from second-best qualified season score (outcomePct) and career length. */
export function classifyOutcome(career, cfg) {
  const t = cfg.outcomes.productionThresholds;
  const prods = career.rows.filter((r) => r.qualified).map((r) => outcomePct(r, cfg)).filter((v) => v != null).sort((a, b) => b - a);
  const score = prods.length >= 2 ? prods[1] : prods[0] ?? 0;
  const level = score >= t.star ? 'star' : score >= t.solid ? 'solid' : score >= t.average ? 'average' : 'depth';
  career.outcomeScore = score;
  if (!career.done) {
    // Active: stars and established players keep their level; others are still developing.
    const seasons = career.rows.at(-1).no ?? career.rows.length;
    if (level === 'star' && prods.length >= 2) return 'star';
    return seasons >= cfg.outcomes.establishedAfterSeasons[career.league] ? level : 'developing';
  }
  const short = career.league !== 'nhl'
    ? career.rows.length < cfg.outcomes.shortCareer.shlSeasons
    : career.totalGp < cfg.outcomes.shortCareer.nhlGames;
  return short ? 'short' : level;
}

function featureWeights(group, cfg, withTpe) {
  const base = group === 'G' ? cfg.features.goalie : cfg.features.skater;
  return withTpe ? { ...base, ...cfg.features.shlOnly } : base;
}

/** Profile of seasons 1..k: array indexed by season number - 1 (null when not qualified). */
export function trajectory(career, k) {
  const out = Array(k).fill(null);
  for (const r of career.rows) {
    if (r.no != null && r.no >= 1 && r.no <= k && r.qualified) out[r.no - 1] = r.pct;
  }
  return out;
}

/**
 * Weighted squared percentile gaps between two trajectories over seasons 1..k:
 * {num, den} (gap = sqrt(num/den)). The latest season counts latestSeasonWeight times.
 * Returns null when the candidate is missing more than (1 - minOverlapShare) of the
 * target's seasons, or the target's latest season.
 */
export function trajectoryParts(target, cand, weights, cfg) {
  const k = target.length;
  let num = 0, den = 0, need = 0, overlap = 0;
  for (let j = 0; j < k; j++) {
    if (!target[j]) continue;
    need++;
    if (!cand[j]) continue;
    overlap++;
    const wj = j === k - 1 ? cfg.latestSeasonWeight : 1;
    for (const [f, wf] of Object.entries(weights)) {
      const a = target[j][f], b = cand[j][f];
      if (a == null || b == null) continue;
      num += wj * wf * (a - b) ** 2;
      den += wj * wf;
    }
  }
  if (need === 0 || den === 0 || overlap / need < cfg.minOverlapShare || !cand[k - 1]) return null;
  return { num, den };
}

/** Weighted RMS percentile gap over seasons 1..k (see trajectoryParts), or null. */
export function trajectoryGap(target, cand, weights, cfg) {
  const p = trajectoryParts(target, cand, weights, cfg);
  return p ? Math.sqrt(p.num / p.den) : null;
}

export const similarity = (gap) => Math.max(0, 100 - gap);

/**
 * Nearest careers to `target` over its first k seasons.
 * opts: {completedOnly, withTpe, excludeId, limit, minDebut, targetPeakPct}
 * targetPeakPct (the target's projected peak TPE as a percentile, see peakTpeScale) adds a
 * peak-TPE term with weight cfg.peakTpe.weight against candidates with a known peak.
 */
export function nearestCareers(target, k, candidates, cfg, opts = {}) {
  const t = trajectory(target, k);
  const weights = featureWeights(target.group, cfg, opts.withTpe);
  const pw = opts.targetPeakPct != null ? cfg.peakTpe?.weight ?? 0 : 0;
  const out = [];
  for (const c of candidates.values()) {
    if (c.id === opts.excludeId || c.group !== target.group || c.first == null) continue;
    if (opts.completedOnly && !c.done) continue;
    if (opts.minDebut != null && c.first < opts.minDebut) continue;
    const parts = trajectoryParts(t, trajectory(c, k), weights, cfg);
    if (!parts) continue;
    let { num, den } = parts;
    if (pw && c.peakPct != null) { num += pw * (opts.targetPeakPct - c.peakPct) ** 2; den += pw; }
    const gap = Math.sqrt(num / den);
    out.push({ career: c, gap, similarity: similarity(gap) });
  }
  out.sort((a, b) => a.gap - b.gap);
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** Single-season match: which candidate player-seasons look most like `row`. One per player. */
export function nearestSeasons(row, candidates, cfg, limit) {
  const weights = featureWeights(row.group, cfg, false);
  const best = new Map();
  for (const c of candidates.values()) {
    if (c.group !== row.group) continue;
    for (const r of c.rows) {
      if (!r.qualified) continue;
      const gap = trajectoryGap([row.pct], [r.pct], weights, cfg);
      if (gap == null) continue;
      const prev = best.get(c.id);
      if (!prev || gap < prev.gap) best.set(c.id, { career: c, row: r, gap, similarity: similarity(gap) });
    }
  }
  return [...best.values()].sort((a, b) => a.gap - b.gap).slice(0, limit);
}

/** Outcome shares among the K nearest completed careers at each stage 1..k. */
export function outcomeProbabilities(target, k, candidates, cfg, opts = {}) {
  const stages = [];
  for (let j = 1; j <= k; j++) {
    if (!trajectory(target, j)[j - 1]) { stages.push({ stage: j, n: 0, shares: null }); continue; }
    const near = nearestCareers(target, j, candidates, cfg, { ...opts, completedOnly: true, limit: cfg.neighbors });
    const counts = Object.fromEntries(cfg.outcomes.order.map((o) => [o, 0]));
    for (const n of near) counts[n.career.outcome]++;
    const shares = Object.fromEntries(Object.entries(counts).map(([o, c]) => [o, near.length ? c / near.length : 0]));
    stages.push({ stage: j, n: near.length, shares });
  }
  return stages;
}

/** One-word projected outcome from the latest stage's shares. */
export function projectedLabel(shares, cfg) {
  if (!shares) return null;
  const p = cfg.projectedLabel;
  const solidPlus = shares.star + shares.solid;
  if (shares.star >= p.starShare) return 'star';
  if (solidPlus >= p.solidPlusShare) return 'solid';
  if (solidPlus + shares.average >= p.averagePlusShare) return 'average';
  return 'depth';
}

/** The target's own career from a prepared league, by index ID. */
export function careerFor(careers, id) {
  return careers.get(id) ?? null;
}

/** Number of seasons (1..k) the target has, counting the in-progress season if it qualifies. */
export function careerStage(career) {
  const qualified = career.rows.filter((r) => r.qualified && r.no != null);
  return qualified.length ? Math.max(...qualified.map((r) => r.no)) : 0;
}
