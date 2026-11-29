// Stat projection: per-game production ranges from the most similar past SHL seasons.
// Pure functions over careers from comps.prepareLeague. Settings: config/stats.json.

/** Production measure used for "last season's form": points/GP, or save % for goalies. */
export const formStat = (group) => (group === 'G' ? 'svpct' : 'p');

export function quantile(sorted, q) {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Training seasons per group from the last `windowSeasons` completed seasons
 * before `currentSeason` (or before `beforeSeason`, for back-testing).
 */
export function buildStatModel(careers, cfg, currentSeason, beforeSeason = currentSeason) {
  const maxGp = new Map();
  for (const c of careers.values()) {
    for (const r of c.rows) maxGp.set(r.season, Math.max(maxGp.get(r.season) || 0, r.gp));
  }
  const from = beforeSeason - cfg.windowSeasons;
  const model = { F: [], D: [], G: [], from, to: beforeSeason - 1 };
  for (const c of careers.values()) {
    const bySeason = new Map(c.rows.map((r) => [r.season, r]));
    for (const r of c.rows) {
      if (r.season < from || r.season >= beforeSeason || r.season >= currentSeason) continue;
      if (r.tpe == null || r.gp < cfg.minGpShare * maxGp.get(r.season)) continue;
      const prev = bySeason.get(r.season - 1);
      const fs = formStat(r.group);
      model[r.group].push({
        id: c.id,
        season: r.season,
        tpe: r.tpe,
        prev: prev && prev.gp >= cfg.minGpShare * maxGp.get(prev.season) ? prev.raw[fs] : null,
        raw: r.raw,
      });
    }
  }
  for (const g of ['F', 'D', 'G']) {
    const rows = model[g];
    const sd = (vals) => {
      const m = vals.reduce((s, v) => s + v, 0) / vals.length;
      return Math.sqrt(vals.reduce((s, v) => s + (v - m) ** 2, 0) / vals.length) || 1;
    };
    model[`${g}sd`] = {
      tpe: rows.length ? sd(rows.map((r) => r.tpe)) : 1,
      prev: rows.some((r) => r.prev != null) ? sd(rows.filter((r) => r.prev != null).map((r) => r.prev)) : 1,
    };
  }
  return model;
}

/**
 * Per-game quantiles for one season at TPE `tpe`. When `prev` (last season's form)
 * is given, neighbors are matched on both TPE and form.
 */
export function projectRates(model, group, tpe, prev, cfg, formWeight = 1) {
  const sd = model[`${group}sd`];
  const usePrev = prev != null && formWeight > 0;
  const pool = usePrev ? model[group].filter((r) => r.prev != null) : model[group];
  const near = pool
    .map((r) => ({
      r,
      d: ((r.tpe - tpe) / sd.tpe) ** 2 + (usePrev ? formWeight * ((r.prev - prev) / sd.prev) ** 2 : 0),
    }))
    .sort((a, b) => a.d - b.d)
    .slice(0, cfg.neighbors)
    .map((x) => x.r);
  const stats = {};
  for (const s of cfg.projectStats[group]) {
    const vals = near.map((r) => r.raw[s]).filter((v) => v != null).sort((a, b) => a - b);
    stats[s] = Object.fromEntries(cfg.quantiles.map((q) => [`p${Math.round(q * 100)}`, quantile(vals, q)]));
  }
  const tpes = near.map((r) => r.tpe).sort((a, b) => a - b);
  return { n: near.length, usesForm: usePrev, tpeRange: [tpes[0], tpes.at(-1)], stats };
}

/**
 * Project each future season. seasons: [{season, tpe, games, remainingOf?}] where games is
 * the games to project (remaining games for the in-progress season). The first
 * cfg.formSeasons entries match on TPE and `prev` form; after that the form weight
 * fades by cfg.formDecay per season.
 */
export function projectStatSeasons(model, group, seasons, prev, cfg) {
  return seasons.map((s, i) => {
    // Full form weight for the first formSeasons, then it fades by formDecay per season,
    // so a player who out- or under-performs his TPE regresses toward typical gradually.
    const fs = cfg.formSeasons ?? 1;
    const w = i < fs ? 1 : (cfg.formDecay ?? 0) ** (i - fs + 1);
    const rates = projectRates(model, group, s.tpe, w > 0.02 ? prev : null, cfg, w);
    const totals = {};
    for (const [stat, q] of Object.entries(rates.stats)) {
      if (stat === 'svpct' || stat === 'gaa' || stat === 'toi' || stat === 'pm') continue; // rates, not counts
      totals[stat] = Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v == null ? null : v * s.games]));
    }
    if (group === 'G') totals.w = Object.fromEntries(Object.entries(rates.stats.wpg).map(([k, v]) => [k, v * s.games]));
    return { ...s, rates, totals };
  });
}

/**
 * When career totals cross each milestone. actual: current career total per stat.
 * projected: output of projectStatSeasons. Uses p90 path for earliest, p10 for latest.
 */
export function milestoneTimeline(actual, projected, thresholds) {
  const out = [];
  for (const [stat, marks] of Object.entries(thresholds)) {
    const have = actual[stat] ?? 0;
    const next = marks.filter((m) => m > have).slice(0, 2);
    for (const m of next) {
      const when = {};
      for (const q of ['p10', 'p50', 'p90']) {
        let total = have;
        when[q] = null;
        for (const s of projected) {
          total += stat === 'gp' ? s.games : s.totals[stat]?.[q] ?? 0;
          if (total >= m) { when[q] = s.season; break; }
        }
      }
      out.push({ stat, mark: m, have, likely: when.p50, earliest: when.p90, latest: when.p10 });
    }
  }
  return out;
}
