// "Recent TPE" card: the player's daily total TPE from data/tpe snapshots, gains over the
// last 7 and 30 days, and the recent pace next to the projection's earn rate.
import { renderLineChart } from './chart.js';
import { dailyPace, gainOver, playerSeries } from './tpe-snapshots.js';

let cache;
async function loadSnapshots() {
  cache ??= (async () => {
    const index = await fetch('data/tpe/index.json').then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); });
    // Two most recent months cover any 30-day window.
    const months = index.months.slice(-2);
    const files = await Promise.all(months.map((m) => fetch(`data/tpe/${m}.json`).then((r) => r.json())));
    return { index, files };
  })();
  return cache;
}

const fmtDate = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const signed = (n) => `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('en-US')}`;

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}
const fact = (label, value, sub) => h('div', {}, h('dt', {}, label), h('dd', {}, value, sub ? h('span', { class: 'sub' }, sub) : null));

/** Renders into `root`. ratePerSeason/daysPerSeason: the projection's earn rate, for comparison. */
export async function renderRecentTpe(root, { pid, ratePerSeason, daysPerSeason, visible, careerStatus = 'active' }) {
  // Only active players are recorded; a retired player has no recent TPE to show.
  if (careerStatus === 'retired') { root.closest('section').hidden = true; return null; }
  let data;
  try {
    data = await loadSnapshots();
  } catch {
    root.replaceChildren(h('p', { class: 'muted' }, 'Daily TPE history is not available yet.'));
    return;
  }
  const series = playerSeries(data.files, Number(pid));
  const started = fmtDate(data.index.first);
  if (series.length < 2) {
    root.replaceChildren(h('p', { class: 'muted' },
      `Daily TPE tracking started on ${started}. Gains over the last week and month appear here once there are a few days of history`
      + `${series.length ? ` (${fmtDate(series[0].date)}: ${series[0].tpe.toLocaleString('en-US')} TPE)` : ''}.`));
    return;
  }
  const week = gainOver(series, 7);
  const month = gainOver(series, 30);
  const pace = dailyPace(series);
  const spanDays = (Date.parse(`${series.at(-1).date}T00:00:00Z`) - Date.parse(`${series[0].date}T00:00:00Z`)) / 86400000;
  const projectedWeek = (ratePerSeason / daysPerSeason) * 7;
  const chart = h('div', { class: 'chart-wrap' });
  root.replaceChildren(
    h('dl', { class: 'facts' },
      fact('Last 7 days', week ? signed(week.gain) : '–', week ? `since ${fmtDate(week.from)}` : 'needs a week of history'),
      fact('Last 30 days', month ? signed(month.gain) : '–', month ? `since ${fmtDate(month.from)}` : 'needs a month of history'),
      // A day or two of earning extrapolated to a week is noise: wait for a week of history.
      spanDays >= 7 && pace != null
        ? fact('Recent pace', `${(pace * 7).toFixed(0)} / week`, `since ${fmtDate(series[0].date)}`)
        : fact('Recent pace', '–', 'needs a week of history'),
      fact('Projection assumes', `${projectedWeek.toFixed(0)} / week`, `${Math.round(ratePerSeason)} per season`)),
    chart,
    h('p', { class: 'small muted' }, `Total TPE recorded once a day since ${started}. The league API only shows current TPE, so history starts when tracking began.`),
  );
  const first = Date.parse(`${series[0].date}T00:00:00Z`);
  const pts = series.map((p) => ({ ...p, x: Math.round((Date.parse(`${p.date}T00:00:00Z`) - first) / 86400000), y: p.tpe }));
  const draw = () => renderLineChart(chart, pts, {
    ariaLabel: 'Total TPE by day',
    height: 200,
    yDomain: [Math.min(...pts.map((p) => p.y)) - 10, Math.max(...pts.map((p) => p.y)) + 10],
    xLabel: (v) => fmtDate(new Date(first + v * 86400000).toISOString().slice(0, 10)),
    yFormat: (v) => Math.round(v).toLocaleString('en-US'),
    endLabel: (p) => `${p.tpe.toLocaleString('en-US')} TPE`,
    title: (p) => fmtDate(p.date),
    describe: (p) => [[p.tpe.toLocaleString('en-US'), 'total TPE']],
  });
  if (visible()) draw();
  return draw;
}
