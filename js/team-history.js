// Shared loader for data/team-history.json (records for every team-season).
let cache;
export function loadTeamHistory() {
  cache ??= fetch('data/team-history.json').then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r.json();
  }).then((d) => ({
    ...d,
    rows: d.rows.map((r) => Object.fromEntries(d.fields.map((f, i) => [f, r[i]]))),
  }));
  return cache;
}
