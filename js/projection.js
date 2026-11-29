// TPE projection model. Pure functions, no I/O: runs in the browser and in Node.
// All league rules come from config/rules.json (passed in as `rules`).

/** Career season number: the draft season is season 1. */
export function careerSeason(season, draftSeason) {
  return season - draftSeason + 1;
}

/** Fraction of TPE lost to regression at the start of a given career season. */
export function regressionPct(careerSeasonNo, rules) {
  let pct = 0;
  for (const step of rules.regression.schedule) {
    if (careerSeasonNo >= step.fromCareerSeason) pct = step.pct;
  }
  return pct;
}

export function regressionLoss(tpe, careerSeasonNo, rules) {
  return Math.round(tpe * regressionPct(careerSeasonNo, rules));
}

/** First league season in which the player regresses. */
export function regressionStartSeason(draftSeason, rules) {
  const first = Math.min(...rules.regression.schedule.map((s) => s.fromCareerSeason));
  return draftSeason + first - 1;
}

/**
 * Estimate a per-season earn rate.
 *
 * history: [{season, tpe}] end-of-season SHL TPE (index appliedTPE). Junior
 *   history must NOT be passed: SMJHL applied TPE is capped, so it hides earning.
 * Uses the mean of the last few completed, regression-adjusted season gains when
 * enough exist; otherwise falls back to a career average from the portal total.
 */
export function estimateEarnRate(
  { history, currentSeason, currentTotal, draftSeason, firstSeason, elapsedFraction = 0.5, creationDate, now },
  rules,
) {
  const p = rules.projection;
  const completed = history
    .filter((h) => h.season < currentSeason)
    .sort((a, b) => a.season - b.season);

  const gains = [];
  for (let i = 1; i < completed.length; i++) {
    const prev = completed[i - 1];
    const cur = completed[i];
    if (cur.season !== prev.season + 1) continue;
    const loss = regressionLoss(prev.tpe, careerSeason(cur.season, draftSeason), rules);
    gains.push({ season: cur.season, gain: cur.tpe - prev.tpe + loss });
  }

  if (gains.length >= p.minCompletedGainsForRecentRate) {
    const recent = gains.slice(-p.recentSeasonsForRate);
    const rate = recent.reduce((s, g) => s + g.gain, 0) / recent.length;
    return {
      rate: Math.round(Math.min(Math.max(rate, 0), rules.earnRate.maxSeasonRate)),
      method: 'recent',
      samples: recent,
      rawRate: Math.round(rate),
      capped: rate > rules.earnRate.maxSeasonRate,
    };
  }

  // Career average. Time elapsed is the longer of the season-based estimate and the
  // time since the portal account was created: a new player's first weeks hold
  // one-time TPE, and dividing by a fraction of a season inflates the rate.
  const er = rules.earnRate;
  const bySeason = currentSeason - firstSeason + elapsedFraction;
  const byCreation = creationDate && now
    ? (new Date(now) - new Date(creationDate)) / 86400000 / er.daysPerSeason
    : 0;
  const seasonsElapsed = Math.max(bySeason, byCreation, 0.25);
  const rawRate = Math.max(0, (currentTotal - rules.startingTPE) / seasonsElapsed);
  // Blend toward the league-typical rate; little history means mostly typical.
  const w = seasonsElapsed;
  const k = er.priorWeightSeasons;
  const blended = (rawRate * w + er.typicalSeasonRate * k) / (w + k);
  return {
    rate: Math.round(Math.min(blended, er.maxSeasonRate)),
    method: 'career',
    samples: gains,
    seasonsElapsed,
    rawRate: Math.round(rawRate),
    capped: blended > er.maxSeasonRate,
  };
}

/** Scenario rates never exceed the realistic per-season maximum. */
export function scenarioRate(baseRate, multiplier, rules) {
  return Math.min(Math.round(baseRate * multiplier), rules.earnRate.maxSeasonRate);
}

/**
 * Project TPE season by season.
 *
 * Rows for seasons before `currentSeason` are actual (from history). The current
 * season ends at currentTotal plus the share of the earn rate still ahead
 * (regression for it has already been applied). Each later season regresses the
 * previous end total, then adds a season of earning.
 */
export function projectCareer(
  { history, currentSeason, currentTotal, draftSeason, elapsedFraction = 0.5, rate },
  rules,
) {
  const rows = [];
  for (const h of [...history].sort((a, b) => a.season - b.season)) {
    if (h.season >= currentSeason) continue;
    rows.push({
      season: h.season,
      careerSeason: careerSeason(h.season, draftSeason),
      tpe: h.tpe,
      kind: 'actual',
    });
  }

  const remaining = Math.min(Math.max(1 - elapsedFraction, 0), 1);
  let tpe = Math.round(currentTotal + rate * remaining);
  rows.push({
    season: currentSeason,
    careerSeason: careerSeason(currentSeason, draftSeason),
    tpe,
    earned: tpe - currentTotal,
    kind: 'current',
  });

  let autoRetireSeason = null;
  const lastSeason = draftSeason + rules.projection.horizonCareerSeason - 1;
  for (let season = currentSeason + 1; season <= lastSeason; season++) {
    const cs = careerSeason(season, draftSeason);
    const loss = regressionLoss(tpe, cs, rules);
    const afterLoss = tpe - loss;
    if (loss > 0 && afterLoss < rules.autoRetireBelowTPE) {
      autoRetireSeason = season;
      break;
    }
    tpe = Math.round(afterLoss + rate);
    rows.push({
      season,
      careerSeason: cs,
      tpe,
      regressionLoss: loss,
      regressionPct: regressionPct(cs, rules),
      earned: Math.round(rate),
      kind: 'projected',
    });
  }

  const peak = rows.reduce((best, r) => (r.tpe > best.tpe ? r : best), rows[0]);
  return {
    rows,
    peak: { season: peak.season, tpe: peak.tpe, kind: peak.kind },
    regressionStartSeason: regressionStartSeason(draftSeason, rules),
    autoRetireSeason,
    lastSeason: rows[rows.length - 1].season,
  };
}

/** Run projectCareer for each named scenario multiplier, plus an optional custom rate. */
export function projectScenarios(input, baseRate, rules, customRate) {
  const out = {};
  for (const [name, mult] of Object.entries(rules.scenarios)) {
    const rate = scenarioRate(baseRate, mult, rules);
    out[name] = { rate, ...projectCareer({ ...input, rate }, rules) };
  }
  if (customRate != null) {
    out.custom = { rate: customRate, ...projectCareer({ ...input, rate: customRate }, rules) };
  }
  return out;
}
