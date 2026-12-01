// Fill index IDs the portal is missing. A player's portal record lists his index IDs per league
// (indexRecords), but call-ups often lack the SHL one for a while (41 of 410 current SHL players
// on 2026-11-30, e.g. Julie Kim, SHL index 5731). Without it, pages can't link or load his stats.
// Pure: used by scripts/build-search-index.mjs.

export const normName = (n) => (n ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

/** Careers in a history file: Map id -> {id, name, first, last}. */
export function careerSpans(dataset) {
  const spans = new Map();
  for (const [rows, fields] of [[dataset.skaters, dataset.skaterFields], [dataset.goalies, dataset.goalieFields]]) {
    const ii = fields.indexOf('id'), si = fields.indexOf('season');
    for (const r of rows) {
      const id = r[ii], s = r[si];
      const c = spans.get(id) ?? { id, name: dataset.names?.[id] ?? null, first: s, last: s };
      c.first = Math.min(c.first, s);
      c.last = Math.max(c.last, s);
      spans.set(id, c);
    }
  }
  return spans;
}

/**
 * Set rows[i][key] (e.g. 'shlIndexID') where it is null, from a history file's careers.
 * A career matches when its name is the row's name, it isn't claimed by another row, and
 * it started no earlier than `minFirst(row)` (so an old player with the same name, or an
 * ID reused by a different player, can't match). Only a single match is used.
 * Returns the number of IDs filled.
 */
export function fillIndexIds(rows, key, dataset, minFirst) {
  const spans = careerSpans(dataset);
  const claimed = new Set(rows.map((r) => r[key]).filter((v) => v != null));
  const byName = new Map();
  for (const c of spans.values()) {
    if (c.id < 0 || claimed.has(c.id)) continue; // negative = split-off older career (names.js)
    const n = normName(c.name);
    if (n) (byName.get(n) ?? byName.set(n, []).get(n)).push(c);
  }
  // Two rows with the same name can't share a career: leave both alone.
  const rowsByName = new Map();
  for (const r of rows) {
    if (r[key] != null) continue;
    const n = normName(r.name);
    rowsByName.set(n, (rowsByName.get(n) ?? 0) + 1);
  }
  let filled = 0;
  for (const r of rows) {
    if (r[key] != null) continue;
    const n = normName(r.name);
    if (rowsByName.get(n) !== 1) continue;
    const hits = (byName.get(n) ?? []).filter((c) => r.draft == null || c.first >= minFirst(r));
    if (hits.length !== 1) continue;
    r[key] = hits[0].id;
    claimed.add(hits[0].id);
    filled++;
  }
  return filled;
}
