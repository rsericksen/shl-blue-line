// Teams a retired player can pick for his card's colors: every SHL franchise he played for,
// labelled with the team name he played under and his seasons there. Pure functions.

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
 * Returns [{tid, name, label, gp, seasons, colors}], most games first.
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
    return { tid: t.tid, name, label: `${name} (${seasonRanges(t.seasons)})`, gp: t.gp, seasons: [...new Set(t.seasons)].sort((a, b) => a - b), colors: fr?.colors ?? null };
  }).sort((a, b) => b.gp - a.gp || b.seasons.at(-1) - a.seasons.at(-1));
}

/**
 * The team whose colors a card uses. Active players: their current team (null here; the
 * card uses the live team). Retired: the `?cardTeam=` choice if it's one of his teams, else
 * the team he played the most games for.
 */
export function pickCardTeam(teams, param) {
  if (!teams.length) return null;
  const asked = param != null && param !== '' ? Number(param) : NaN;
  return teams.find((t) => t.tid === asked) ?? teams[0];
}
