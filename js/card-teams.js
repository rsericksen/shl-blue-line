// Teams a card can take its colors from. Retired players: every SHL franchise they played for,
// labelled with the team name they played under and their seasons there. SMJHL players: their
// junior team or the SHL team holding their rights. Pure functions.

/** "S60–S62, S70" from sorted season numbers. */
export function seasonRanges(seasons) {
  const out = [];
  for (const s of [...new Set(seasons)].sort((a, b) => a - b)) {
    const last = out.at(-1);
    if (last && s === last[1] + 1) last[1] = s; else out.push([s, s]);
  }
  return out.map(([a, b]) => (a === b ? `S${a}` : `S${a}–S${b}`)).join(', ');
}

/**
 * rows: the player's SHL season rows [{season, tid, gp}] (a traded player has several per season).
 * teamHistory: data/team-history.json ({fields, rows, franchises}). Franchise colors are the
 * franchise's current ones (relocated teams keep the new colors; null when unknown).
 * Returns [{key, tid, name, label, gp, seasons, colors}], most games first (key = String(tid)).
 */
export function careerTeams(rows, teamHistory) {
  const f = teamHistory.fields;
  const nameAt = new Map(teamHistory.rows.map((r) => [`${r[f.indexOf('season')]}|${r[f.indexOf('tid')]}`, r[f.indexOf('name')]]));
  const by = new Map();
  for (const r of rows) {
    if (r.tid == null) continue;
    const t = by.get(r.tid) ?? { tid: r.tid, gp: 0, seasons: [], lastSeason: -1 };
    t.gp += r.gp ?? 0;
    t.seasons.push(r.season);
    t.lastSeason = Math.max(t.lastSeason, r.season);
    by.set(r.tid, t);
  }
  return [...by.values()].map((t) => {
    const fr = teamHistory.franchises?.[t.tid];
    const name = nameAt.get(`${t.lastSeason}|${t.tid}`) ?? fr?.name ?? `Team ${t.tid}`;
    return { key: String(t.tid), tid: t.tid, name, label: `${name} (${seasonRanges(t.seasons)})`, gp: t.gp, seasons: [...new Set(t.seasons)].sort((a, b) => a - b), colors: fr?.colors ?? null };
  }).sort((a, b) => b.gp - a.gp || b.seasons.at(-1) - a.seasons.at(-1));
}

/**
 * SMJHL player's choices: the junior team (index teams?league=1 row: {name, colors}) and the SHL
 * franchise holding their rights (team-history franchises[rightsTid]). Either can be missing.
 * Keys are 'smjhl' and 'rights' so a shared ?cardTeam= link survives a trade.
 */
export function prospectTeams(smjhlTeam, rightsTid, franchises = {}) {
  const out = [];
  if (smjhlTeam) out.push({ key: 'smjhl', name: smjhlTeam.name, label: `${smjhlTeam.name} (SMJHL team)`, colors: smjhlTeam.colors ?? null });
  const fr = rightsTid != null ? franchises[rightsTid] : null;
  if (fr) out.push({ key: 'rights', tid: Number(rightsTid), name: fr.name, label: `${fr.name} (SHL rights)`, colors: fr.colors ?? null });
  return out;
}

/**
 * The team whose colors a card uses. Active SHL players: their current team (no choices; the
 * card uses the live team). Otherwise the `?cardTeam=` choice if it's one of the choices, else
 * the first (retired: most games; SMJHL: the junior team).
 */
export function pickCardTeam(teams, param) {
  if (!teams.length) return null;
  const asked = param != null && param !== '' ? String(param) : null;
  return teams.find((t) => t.key === asked) ?? teams[0];
}
