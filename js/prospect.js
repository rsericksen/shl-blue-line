// Prospect outlook: SMJHL careers matched to past junior careers whose SHL outcome is
// known, plus NHL style comps. Pure functions over prepared careers (comps.js
// prepareLeague) so the browser and Node share them. Settings: config/comps.json `prospect`.
import { percentileRanks, similarity, trajectory, trajectoryParts } from './comps.js';

const norm = (n) => (n ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/**
 * Junior index ID -> SHL index ID. Portal pairs win (pairs: [[smjhlID, shlID]]); otherwise
 * a unique same-name SHL career that starts no earlier than the junior career and within
 * `maxGap` seasons of its end. (Checked 2026-11-30: name links agree with the portal
 * in 1,052 of 1,053 overlapping cases.)
 */
export function linkJuniorToShl(jr, shl, pairs, maxGap = 3) {
  const link = new Map();
  for (const [j, s] of pairs) if (j != null && s != null && jr.has(j) && shl.has(s)) link.set(j, s);
  const byName = new Map();
  for (const c of shl.values()) {
    const n = norm(c.name);
    if (n) (byName.get(n) ?? byName.set(n, []).get(n)).push(c);
  }
  const taken = new Set(link.values());
  for (const c of jr.values()) {
    if (link.has(c.id)) continue;
    const hits = (byName.get(norm(c.name)) ?? []).filter((s) => !taken.has(s.id)
      && s.rows[0].season >= c.rows[0].season && s.rows[0].season <= c.last + maxGap);
    if (hits.length === 1) { link.set(c.id, hits[0].id); taken.add(hits[0].id); }
  }
  return link;
}

/**
 * TPE at SHL debut -> percentile among SHL rookies of nearby seasons.
 * Debuts = first SHL season with TPE, from S(firstSeason+1) (everyone was "new" in the first ratings season).
 */
export function debutTpeScale(shl, p) {
  const debuts = [];
  for (const c of shl.values()) {
    const r = c.rows[0];
    if (r.season > p.juniorFromSeason && r.tpe != null) debuts.push({ season: r.season, tpe: r.tpe });
  }
  debuts.sort((a, b) => a.season - b.season);
  return (tpe, season) => {
    if (tpe == null || !debuts.length) return null;
    let pool = debuts.filter((x) => Math.abs(x.season - season) <= p.debutWindow);
    if (pool.length < p.debutMinPool) {
      pool = [...debuts].sort((a, b) => Math.abs(a.season - season) - Math.abs(b.season - season)).slice(0, p.debutMinPool);
    }
    return percentileRanks([...pool.map((x) => x.tpe), tpe]).at(-1);
  };
}

/**
 * Give each junior career its SHL result: {shl, outcome, debutTpe, debutPct}.
 * outcome is the SHL career's outcome once that career is finished; 'short' when the
 * player never reached the SHL and has been out of junior for `neverReachedAfter` seasons;
 * null (unresolved) otherwise. debutTpe for a player who never reached the SHL is the
 * applied TPE he left junior with. Also renumbers junior years (see below).
 */
export function attachShlResults(jr, shl, link, currentSeason, p) {
  const pct = debutTpeScale(shl, p);
  for (const c of jr.values()) {
    // Junior years count from the first season with enough games: a few-game cameo
    // (created mid-season) would otherwise shift every year and break the matching.
    const fq = c.rows.find((r) => r.qualified)?.season;
    for (const r of c.rows) r.no = fq == null ? null : r.season - fq + 1;
    const s = link.has(c.id) ? shl.get(link.get(c.id)) : null;
    c.shl = s;
    if (s) {
      const d = s.rows[0];
      c.outcome = s.done ? s.outcome : null;
      c.debutTpe = d.tpe ?? null;
      c.debutPct = pct(d.tpe, d.season);
    } else {
      const reached = c.last <= currentSeason - p.neverReachedAfter;
      c.outcome = c.done && reached ? 'short' : null;
      const lastTpe = c.rows.map((r) => r.tpe).filter((v) => v != null).at(-1) ?? null;
      c.debutTpe = lastTpe;
      c.debutPct = pct(lastTpe, c.last + 1);
    }
  }
  return pct;
}

function weightsFor(group, cfg) {
  const p = cfg.prospect;
  return group === 'G' ? { ...cfg.features.goalie, tpe: p.juniorTpeWeight } : { ...cfg.features.skater, tpe: p.juniorTpeWeight };
}

/**
 * Nearest resolved junior careers to `target` over its first k SMJHL years, also matching
 * TPE at SHL debut (target: projected, as a percentile; null skips that part).
 */
export function prospectComps(target, k, targetDebutPct, jr, cfg, opts = {}) {
  const p = cfg.prospect;
  const t = trajectory(target, k);
  const w = weightsFor(target.group, cfg);
  const out = [];
  for (const c of jr.values()) {
    if (c.id === target.id || c.group !== target.group || !c.outcome || c.rows[0].season < p.juniorFromSeason) continue;
    const parts = trajectoryParts(t, trajectory(c, k), w, cfg);
    if (!parts) continue;
    let { num, den } = parts;
    if (targetDebutPct != null && c.debutPct != null) {
      num += p.debutTpeWeight * (targetDebutPct - c.debutPct) ** 2;
      den += p.debutTpeWeight;
    }
    const gap = Math.sqrt(num / den);
    out.push({ career: c, gap, similarity: similarity(gap) });
  }
  out.sort((a, b) => a.gap - b.gap);
  return opts.limit ? out.slice(0, opts.limit) : out;
}

/** SHL outcome shares among the nearest resolved junior careers, at each SMJHL year 1..k. */
export function prospectProbabilities(target, k, targetDebutPct, jr, cfg) {
  const stages = [];
  for (let j = 1; j <= k; j++) {
    if (!trajectory(target, j)[j - 1]) { stages.push({ stage: j, n: 0, shares: null }); continue; }
    const near = prospectComps(target, j, targetDebutPct, jr, cfg, { limit: cfg.neighbors });
    const counts = Object.fromEntries(cfg.outcomes.order.map((o) => [o, 0]));
    for (const n of near) counts[n.career.outcome]++;
    const shares = Object.fromEntries(Object.entries(counts).map(([o, c]) => [o, near.length ? c / near.length : 0]));
    stages.push({ stage: j, n: near.length, shares });
  }
  return stages;
}

/**
 * One style profile from a career's qualified seasons: the mean of each percentile,
 * the latest season counting latestSeasonWeight times. TPE is left out (style only).
 */
export function styleProfile(career, cfg) {
  const rows = career.rows.filter((r) => r.qualified);
  const sums = {}, wts = {};
  rows.forEach((r, i) => {
    const w = i === rows.length - 1 ? cfg.latestSeasonWeight : 1;
    for (const [f, v] of Object.entries(r.pct)) {
      if (f === 'tpe' || v == null) continue;
      sums[f] = (sums[f] ?? 0) + w * v;
      wts[f] = (wts[f] ?? 0) + w;
    }
  });
  return Object.fromEntries(Object.keys(sums).map((f) => [f, sums[f] / wts[f]]));
}
