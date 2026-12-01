// History files (data/shl-history.json, smjhl-history.json, nhl-history.json) are stored by
// column ({layout: 'columns', skaters: [[...ids], [...seasons], ...]}): about a quarter
// smaller compressed than row arrays, since each column's values look alike. Code works on
// rows ([[id, season, ...], ...] matching skaterFields), so every reader decodes first.

/** Rows -> columns, for writing. */
export function toColumns(data) {
  if (data.layout === 'columns') return data;
  const cols = (fields, rows) => fields.map((_, i) => rows.map((r) => r[i]));
  return { ...data, layout: 'columns', skaters: cols(data.skaterFields, data.skaters), goalies: cols(data.goalieFields, data.goalies) };
}

/** Columns -> rows (the in-memory form everything uses). Row-layout files pass through. */
export function fromColumns(data) {
  if (!data || data.layout !== 'columns') return data;
  const rows = (cols) => {
    const n = cols[0]?.length ?? 0;
    const out = new Array(n);
    for (let j = 0; j < n; j++) out[j] = cols.map((c) => c[j]);
    return out;
  };
  const { layout, ...rest } = data;
  return { ...rest, skaters: rows(data.skaters), goalies: rows(data.goalies) };
}

/** Fetch and decode a history file in the browser. */
export async function fetchHistory(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return fromColumns(await res.json());
}
