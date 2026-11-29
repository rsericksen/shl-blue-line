// Player archetype: the closest named role profile to a player's recent per-game
// percentiles (within position group). Settings: config/archetypes.json.

const POSITION_ABBR = {
  center: 'C', 'left wing': 'LW', 'right wing': 'RW',
  'left defense': 'LD', 'right defense': 'RD', goalie: 'G',
};

export function positionAbbr(position) {
  return POSITION_ABBR[String(position ?? '').toLowerCase()] ?? position ?? '';
}

/** GP-weighted mean percentile per stat over the last N qualified seasons. */
export function recentProfile(career, n) {
  const rows = career.rows.filter((r) => r.qualified).slice(-n);
  if (!rows.length) return null;
  const sums = {}, weights = {};
  for (const r of rows) {
    for (const [k, v] of Object.entries(r.pct)) {
      if (v == null || k === 'tpe' || k === 'p') continue;
      sums[k] = (sums[k] ?? 0) + v * r.gp;
      weights[k] = (weights[k] ?? 0) + r.gp;
    }
  }
  const profile = Object.fromEntries(Object.keys(sums).map((k) => [k, sums[k] / weights[k]]));
  return { profile, seasons: rows.map((r) => r.season), group: rows.at(-1).group };
}

/**
 * Returns {id, name, blurb, fit, traits: [{stat, label, pct}], seasons, runnerUp}
 * or the prospect archetype when there is no qualified SHL season.
 */
export function classifyArchetype(career, cfg) {
  const recent = career ? recentProfile(career, cfg.recentSeasons) : null;
  if (!recent) return { id: 'prospect', ...cfg.prospect, traits: [], seasons: [] };
  const weights = recent.group === 'G' ? cfg.weights.goalie : cfg.weights.skater;
  const stats = Object.keys(weights).filter((k) => recent.profile[k] != null);
  const wmean = (prof) => stats.reduce((s, k) => s + weights[k] * prof[k], 0) / stats.reduce((s, k) => s + weights[k], 0);
  const pm = wmean(recent.profile);
  const scored = cfg.archetypes[recent.group].map((a) => {
    const am = wmean(a.profile);
    let num = 0, den = 0;
    for (const k of stats) {
      num += weights[k] * ((recent.profile[k] - pm) - (a.profile[k] - am)) ** 2;
      den += weights[k];
    }
    const gap2 = (den ? num / den : Infinity) + cfg.levelWeight * (pm - am) ** 2;
    return { a, gap: Math.sqrt(gap2) };
  }).sort((x, y) => x.gap - y.gap);

  const best = scored[0];
  // Strengths shown on the badge: stats the archetype is built on (profile >= 60) where the
  // player is at least league average; otherwise the player's relatively strongest stats.
  const trait = (k) => ({ stat: k, label: cfg.traitLabels[k] ?? k, pct: recent.profile[k] });
  let traits = stats
    .filter((k) => best.a.profile[k] >= 60 && recent.profile[k] >= 50)
    .sort((x, y) => recent.profile[y] - recent.profile[x])
    .slice(0, 3)
    .map(trait);
  if (!traits.length) {
    traits = [...stats].sort((x, y) => recent.profile[y] - recent.profile[x]).slice(0, 2).map(trait);
  }
  return {
    id: best.a.id,
    name: best.a.name,
    blurb: best.a.blurb,
    fit: Math.max(0, 100 - best.gap),
    traits,
    seasons: recent.seasons,
    runnerUp: scored[1] ? { id: scored[1].a.id, name: scored[1].a.name, fit: Math.max(0, 100 - scored[1].gap) } : null,
  };
}
