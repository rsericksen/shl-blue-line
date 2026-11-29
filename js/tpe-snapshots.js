// Daily TPE snapshots: one file per month, data/tpe/YYYY-MM.json
//   { month, pids: [pid, ...], days: { "YYYY-MM-DD": [totalTPE aligned with pids, ...] } }
// A day's array can be shorter than pids (players added later in the month): missing = null.
// data/tpe/index.json lists the months: { months: ["2026-11", ...], first, last }.
// Pure functions; the build script and the player page share them.

/** Add (or replace) one day's snapshot in a month file. entries: [{pid, tpe}]. */
export function mergeSnapshot(file, month, date, entries) {
  const out = file ? { ...file, pids: [...file.pids], days: { ...file.days } } : { month, pids: [], days: {} };
  const pos = new Map(out.pids.map((p, i) => [p, i]));
  for (const { pid } of entries) {
    if (!pos.has(pid)) { pos.set(pid, out.pids.length); out.pids.push(pid); }
  }
  const day = new Array(out.pids.length).fill(null);
  for (const { pid, tpe } of entries) day[pos.get(pid)] = tpe;
  // Trim trailing nulls to keep files small.
  let end = day.length;
  while (end > 0 && day[end - 1] == null) end--;
  out.days[date] = day.slice(0, end);
  return out;
}

/** Update the months index after writing a snapshot for `date`. */
export function updateIndex(index, month, date) {
  const months = new Set(index?.months ?? []);
  months.add(month);
  const sorted = [...months].sort();
  return {
    months: sorted,
    first: index?.first && index.first < date ? index.first : date,
    last: index?.last && index.last > date ? index.last : date,
  };
}

/** One player's daily series across month files, oldest first: [{date, tpe}]. */
export function playerSeries(files, pid) {
  const out = [];
  for (const f of files) {
    const i = f.pids.indexOf(pid);
    if (i < 0) continue;
    for (const [date, arr] of Object.entries(f.days)) {
      const v = arr[i];
      if (v != null) out.push({ date, tpe: v });
    }
  }
  return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

const DAY_MS = 86400000;
const toMs = (d) => Date.parse(`${d}T00:00:00Z`);

/**
 * TPE gained over the last `days` days: latest value minus the value on or before
 * (latest date - days). Returns null when the series doesn't reach back that far.
 */
export function gainOver(series, days) {
  if (series.length < 2) return null;
  const last = series.at(-1);
  const cutoff = toMs(last.date) - days * DAY_MS;
  let base = null;
  for (const p of series) if (toMs(p.date) <= cutoff) base = p;
  if (!base) return null;
  return { gain: last.tpe - base.tpe, from: base.date, to: last.date, days: (toMs(last.date) - toMs(base.date)) / DAY_MS };
}

/** Average TPE per day across the whole series (null with under 2 days of history). */
export function dailyPace(series) {
  if (series.length < 2) return null;
  const span = (toMs(series.at(-1).date) - toMs(series[0].date)) / DAY_MS;
  return span > 0 ? (series.at(-1).tpe - series[0].tpe) / span : null;
}

/** ISO week key, e.g. "2026-W48" (weeks start Monday, UTC). */
export function isoWeek(date) {
  const d = new Date(`${date}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  d.setUTCDate(d.getUTCDate() - day + 3); // Thursday of this week decides the year
  const year = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const week = 1 + Math.round(((d - jan4) / 86400000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/**
 * Thin a month file to one snapshot per ISO week (the latest day of each week in the
 * month) plus the month's last recorded day. History can't be re-fetched, so old months
 * are thinned rather than deleted. Marks the file `resolution: "weekly"`.
 */
export function compactMonth(file) {
  if (file.resolution === 'weekly') return file;
  const dates = Object.keys(file.days).sort();
  const keep = new Set(dates.length ? [dates.at(-1)] : []);
  const lastOfWeek = new Map();
  for (const d of dates) lastOfWeek.set(isoWeek(d), d); // sorted, so the last write wins
  for (const d of lastOfWeek.values()) keep.add(d);
  return { ...file, resolution: 'weekly', days: Object.fromEntries(dates.filter((d) => keep.has(d)).map((d) => [d, file.days[d]])) };
}

/** Months (YYYY-MM) that are `keepDailyMonths` or more months before `month`. */
export function monthsToCompact(months, month, keepDailyMonths) {
  const n = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  return months.filter((m) => n(month) - n(m) >= keepDailyMonths);
}
