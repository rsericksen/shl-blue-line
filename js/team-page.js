// Team page: header + key numbers for a chosen season, then tabs for the team profile
// (percentile tiles + goal-differential trend), the player effectiveness grid, and
// franchise history. Season data loads live from the index API; history from data files.
import { divergingStep, renderLineChart } from './chart.js';
import { fromColumns } from './history-format.js';
import { LIVE_TIMEOUT_MS, showError, showLoading } from './live-status.js';
import { careerTotals } from './milestones.js';
import { setupTabs } from './tabs.js';
import { leagueContext, onTeam, projectLeague, teamTotals, tpeHistoryIndex } from './team-outlook.js';
import { loadTeamHistory } from './team-history.js';
import {
  franchiseLeaders, franchiseSeasons, franchiseTrophies, playerGrid, seasonPlayoffText, seasonTrend, teamContexts, teamTiles,
} from './team-model.js';

window.__blueLineStarted = true;
const INDEX = 'https://index.simulationhockey.com/api/v1';
const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const tid = Number(params.get('team'));

const FMT = {
  pct1: (v) => `${(v * 100).toFixed(1)}%`,
  pct1raw: (v) => `${Number(v).toFixed(1)}%`,
  dec1: (v) => Number(v).toFixed(1),
  dec2: (v) => Number(v).toFixed(2),
  signed1: (v) => `${v > 0 ? '+' : ''}${Number(v).toFixed(1)}`,
  signed2: (v) => `${v > 0 ? '+' : ''}${Number(v).toFixed(2)}`,
  sv: (v) => Number(v).toFixed(3).replace(/^0/, ''),
  int: (v) => Math.round(v).toLocaleString('en-US'),
};
const fmtVal = (f, v) => (v == null || Number.isNaN(v) ? '–' : FMT[f](v));
const ord = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'style') Object.assign(node.style, v);
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}
const fact = (label, value, sub) => h('div', {}, h('dt', {}, label), h('dd', {}, value, sub ? h('span', { class: 'sub' }, sub) : null));

function scaleLegend(target, text) {
  target.replaceChildren(
    h('span', {}, 'Worse'),
    h('span', { class: 'bar', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4, 5, 6].map((s) => h('i', { style: { background: `var(--dv-${s})` } }))),
    h('span', {}, 'Better'),
    h('span', {}, ` · ${text}`),
  );
}

// ---------- data ----------
const seasonCache = new Map();
async function getJSON(path) {
  const r = await fetch(`${INDEX}${path}`, { signal: AbortSignal.timeout(LIVE_TIMEOUT_MS) });
  if (!r.ok) throw new Error(`${r.status} from ${path}`);
  return r.json();
}
function loadSeason(season) {
  if (!seasonCache.has(season)) {
    const q = `league=0&season=${season}`;
    seasonCache.set(season, Promise.all([
      getJSON(`/teams?${q}`),
      season >= 66 ? getJSON(`/teams/stats?${q}`).catch(() => []) : [],
      getJSON(`/players/stats?${q}&type=regular`),
      getJSON(`/goalies/stats?${q}&type=regular`),
      season >= 53 ? getJSON(`/schedule?${q}`).catch(() => []) : [],
    ]).then(([teams, teamStats, skaters, goalies, schedule]) => ({ teams, teamStats, skaters, goalies, schedule }))
      .catch((err) => { seasonCache.delete(season); throw err; })); // a failed load isn't kept: Try again refetches
  }
  return seasonCache.get(season);
}
let shlHistory; // lazy: franchise leaders
const loadShlHistory = () => (shlHistory ??= fetch('data/shl-history.json').then((r) => r.json()).then(fromColumns));
let pidByIndex; // lazy: links to player pages
let retiredIndexIds = new Set(); // portal status "retired" (announced; may still be playing)
const loadPidMap = () => (pidByIndex ??= fetch('data/search-index.json').then((r) => r.json())
  .then((d) => {
    const players = d.players.filter((p) => p.shlIndexID != null);
    retiredIndexIds = new Set(players.filter((p) => p.status === 'retired').map((p) => p.shlIndexID));
    return new Map(players.map((p) => [p.shlIndexID, p.pid]));
  })
  .catch(() => new Map()));

// ---------- state ----------
let hist;
let season;
let current; // { standing, data, contexts, abbr }
let gridMode = 'pct';
let gridSort = { table: 'skaters', key: null, dir: -1 };

async function selectSeason(s, { push = true } = {}) {
  season = s;
  $('season').value = String(s);
  if (push) {
    const u = new URL(location.href);
    u.searchParams.set('season', String(s));
    history.replaceState(null, '', u);
  }
  const standing = hist.rows.find((r) => r.season === s && r.tid === tid);
  renderHeader(standing);
  // Overview tiles/trend and the Players grid need this season live from the league site;
  // the header, Future and History use Blue Line's own files and don't wait for it.
  current = null;
  const liveBoxes = [$('tiles'), $('grid-skaters')];
  $('trend').replaceChildren();
  $('trend-note').textContent = '';
  $('grid-goalies').replaceChildren();
  $('grid-mode').replaceChildren();
  $('grid-note').textContent = '';
  const stop = showLoading(liveBoxes, `S${s} from the league site`);
  renderVisible();
  let data;
  try {
    data = await loadSeason(s);
  } catch (err) {
    stop();
    if (season !== s) return;
    for (const box of liveBoxes) showError(box, err, () => selectSeason(s, { push: false }));
    return;
  }
  stop();
  if (season !== s) return; // a newer selection won
  const standings = hist.rows.filter((r) => r.season === s);
  const contexts = teamContexts({ standings, teams: data.teams, teamStats: Array.isArray(data.teamStats) ? data.teamStats : [], skaters: data.skaters, goalies: data.goalies });
  const abbr = contexts.find((c) => c.tid === tid)?.abbr ?? standing.abbr;
  current = { standing, data, contexts, abbr };
  renderTiles();
  renderVisible();
}

function renderHeader(st) {
  const f = hist.franchises[tid];
  document.title = `${st.name} S${st.season} · Blue Line`;
  $('name').textContent = st.name;
  $('swatch').style.background = f?.colors?.primary ?? 'var(--axis)';
  const formerly = [...new Set(hist.rows.filter((r) => r.tid === tid && r.name !== st.name).map((r) => r.name))];
  $('subtitle').textContent = `S${st.season}${formerly.length ? ` · franchise also played as ${formerly.join(', ')}` : ''}`;
  const pct = st.pts / (2 * st.gp);
  const diff = st.gf - st.ga;
  $('facts').replaceChildren(
    fact('Record', `${st.w}-${st.l}-${st.otl}`, `${st.gp} games`),
    fact('Points', String(st.pts), `${(pct * 100).toFixed(1)}% of possible`),
    fact('League rank', `${ord(st.pos)}`, `of ${st.teams} teams`),
    fact('Goals for–against', `${st.gf}–${st.ga}`, `${(st.gf / st.gp).toFixed(2)}–${(st.ga / st.gp).toFixed(2)} per game`),
    fact('Goal differential', `${diff > 0 ? '+' : ''}${diff}`, `${diff > 0 ? '+' : ''}${(diff / st.gp).toFixed(2)} per game`),
    fact('Playoffs', ...playoffFact(st)),
  );
  renderTrophies();
}

/** [headline, detail] for the key-numbers Playoffs fact. */
function playoffFact(st) {
  const series = st.opp ? `${st.opp} ${st.sw}–${st.sl}` : '';
  if (st.champ) return ['★ Champions', `Won the Challenge Cup · beat ${series}`];
  if (!st.po) return st.season === hist.currentSeason ? ['In progress', 'regular season'] : ['Missed', `${ord(st.pos)} in the standings`];
  if (st.season === hist.currentSeason && st.sw < 4 && st.sl < 4) return [`Round ${st.po}`, `vs ${series}`];
  if (st.po === st.rounds) return ['Lost in final', `to ${series}`];
  if (st.po === st.rounds - 1) return ['Lost in semifinal', `to ${series}`];
  return [`Out in round ${st.po}`, `to ${series}`];
}

// ---------- trophies ----------
function renderTrophies() {
  const t = franchiseTrophies(hist.rows, tid);
  const box = $('trophies');
  const badge = (text, title, strong) => h('span', { class: `badge${strong ? ' trophy' : ''}`, title }, text);
  const list = (seasons) => seasons.map((x) => `S${x}`).join(', ');
  box.replaceChildren(
    t.championships.length
      ? badge(`★ ${t.championships.length} Challenge Cup${t.championships.length > 1 ? 's' : ''}`, `Challenge Cup wins: ${list(t.championships)}`, true)
      : badge('No Challenge Cups yet', 'This franchise has not won the Challenge Cup'),
    h('span', { class: 'traits' }, [
      `${t.finals.length} final${t.finals.length === 1 ? '' : 's'}`,
      `${t.playoffs} playoff appearance${t.playoffs === 1 ? '' : 's'} in ${t.seasons} seasons`,
      `${t.firstPlace.length} first-place finish${t.firstPlace.length === 1 ? '' : 'es'}`,
    ].join(' · ')),
  );
}

function renderTrophyCase() {
  const t = franchiseTrophies(hist.rows, tid);
  const rowsBy = new Map(hist.rows.filter((r) => r.tid === tid).map((r) => [r.season, r]));
  const lostFinals = t.finals.filter((s) => !t.championships.includes(s));
  const section = (title, seasons, describe, empty) => h('div', {},
    h('h3', { class: 'small', style: { margin: '0 0 4px' } }, `${title} (${seasons.length})`),
    seasons.length
      ? h('ul', { class: 'trophy-list' }, [...seasons].reverse().map((s) => {
        const r = rowsBy.get(s);
        return h('li', {}, h('strong', {}, `S${s}`), ` ${r.name} · ${describe(r)}`);
      }))
      : h('p', { class: 'muted small' }, empty));
  $('trophy-case').replaceChildren(h('div', { class: 'leaders' },
    section('★ Challenge Cups', t.championships, (r) => `beat ${r.opp} ${r.sw}–${r.sl} in the final · ${r.w}-${r.l}-${r.otl} season`, 'None yet.'),
    section('Lost in the final', lostFinals, (r) => `to ${r.opp} ${r.sw}–${r.sl}`, 'None.'),
    section('First place in the regular season', t.firstPlace, (r) => { const t = seasonPlayoffText(r, hist.currentSeason).split(' · ')[0]; return `${r.pts} pts · ${t[0].toLowerCase()}${t.slice(1)}`; }, 'None.'),
  ), h('p', { class: 'small muted' }, `Playoffs: ${t.playoffs} appearances in ${t.seasons} seasons, ${t.seriesWon} series won. `
    + 'Individual awards (MVP and others) aren\'t available from the league API.'));
}

// ---------- overview ----------
function renderTiles() {
  const tiles = teamTiles(current.contexts, tid, season);
  const groups = [...new Set(tiles.map((t) => t.group))];
  $('tiles').replaceChildren(...groups.map((g) => h('div', { class: 'tile-group' },
    h('h3', {}, g),
    h('div', { class: 'tiles' }, tiles.filter((t) => t.group === g).map((t) => {
      const step = divergingStep(t.pct);
      return h('div', {
        class: 'tile',
        style: { background: `var(--dv-${step})`, color: `var(--dv-${step}-ink)` },
        title: `${t.label}: ${fmtVal(t.fmt, t.value)} (league average ${fmtVal(t.fmt, t.leagueAvg)}). Ranked ${ord(t.rank)} of ${t.of}${t.better === 'low' ? '; lower is better' : ''}.`,
      },
      h('span', { class: 't-label' }, t.label),
      h('span', { class: 't-pct' }, String(Math.round(t.pct))),
      h('span', { class: 't-sub' }, `${fmtVal(t.fmt, t.value)} · ${ord(t.rank)} of ${t.of}`));
    })))));
  const missing = [];
  if (season < 53) missing.push('Corsi (from S53)');
  if (season < 66) missing.push('special teams and faceoffs (from S66)');
  $('tiles-note').textContent = `Big number = percentile among the ${current.contexts.length} teams in S${season} (100 = best; for goals and shots against, fewer is better). `
    + `Small text = the team's value and rank.${missing.length ? ` Not available this season: ${missing.join(', ')}.` : ''}`;
  scaleLegend($('scale-overview'), 'percentile vs. the league that season');
}

function drawTrend() {
  const trend = seasonTrend(current.data.schedule, tid);
  $('trend-card').hidden = !trend.length && season < 53;
  if (!trend.length) {
    $('trend-note').textContent = season < 53 ? 'Game-by-game results start in S53.' : 'No games played yet.';
    $('trend').replaceChildren();
    return;
  }
  const abbrOf = new Map(current.data.teams.map((t) => [t.id, t.abbreviation]));
  const st = current.standing;
  $('trend-note').textContent = `Running goal differential after each of ${trend.length} games. Hover for the game.`;
  renderLineChart($('trend'), trend.map((g) => ({ ...g, x: g.n, y: g.gd })), {
    ariaLabel: `${st.name} running goal differential by game, S${season}`,
    xLabel: (v) => `G${v}`,
    yFormat: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`,
    endLabel: (p) => `${p.gd > 0 ? '+' : ''}${p.gd} after ${p.n}`,
    title: (p) => `Game ${p.n} · ${p.home ? 'vs' : '@'} ${abbrOf.get(p.opponent) ?? p.opponent}`,
    describe: (p) => [
      [`${p.result} ${p.gf}–${p.ga}${p.ot ? ` (${p.ot})` : ''}`, 'result'],
      [`${p.gd > 0 ? '+' : ''}${p.gd}`, 'goal differential'],
      [p.record, `record · ${p.pts} pts`],
    ],
  });
}

// ---------- players ----------
async function renderGrid() {
  const grid = playerGrid({ skaters: current.data.skaters, goalies: current.data.goalies, abbr: current.abbr, season });
  const pids = await loadPidMap();
  const seg = $('grid-mode');
  seg.replaceChildren(...[['pct', 'Percentiles'], ['val', 'Values']].map(([id, label]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(gridMode === id) }, label);
    b.addEventListener('click', () => { gridMode = id; renderGrid(); });
    return b;
  }));
  const table = (which, g) => {
    if (!g.rows.length) return h('p', { class: 'muted' }, 'No players.');
    const rows = [...g.rows];
    if (gridSort.table === which && gridSort.key) {
      const val = (r) => (gridSort.key === 'name' ? r.name : r.cells.find((c) => c.key === gridSort.key)?.pct ?? -1);
      rows.sort((a, b) => (gridSort.key === 'name' ? a.name.localeCompare(b.name) * -gridSort.dir : (val(a) - val(b)) * gridSort.dir));
    }
    const th = (key, label, title) => {
      const sorted = gridSort.table === which && gridSort.key === key;
      const cell = h('th', { scope: 'col', title: title ?? '', tabindex: '0', ...(sorted ? { 'aria-sort': gridSort.dir === -1 ? 'descending' : 'ascending' } : {}) }, label + (sorted ? (gridSort.dir === -1 ? ' ↓' : ' ↑') : ''));
      const act = () => {
        gridSort = { table: which, key, dir: sorted ? -gridSort.dir : (key === 'name' ? 1 : -1) };
        renderGrid();
      };
      cell.addEventListener('click', act);
      cell.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); act(); } });
      return cell;
    };
    return h('table', { class: 'heatmap' },
      h('thead', {}, h('tr', {}, th('name', 'Player'), h('th', { scope: 'col' }, 'GP'), g.columns.map((c) => th(c.key, c.label, c.title)))),
      h('tbody', {}, rows.map((r) => {
        const pid = pids.get(r.id);
        // Current season only: a roster player the portal lists as retired has announced
        // his retirement and is playing his final season.
        const final = season === hist.currentSeason && retiredIndexIds.has(r.id);
        const who = h('td', { class: 'who', title: `${r.name} · ${r.position}${final ? ' · final season (retirement announced)' : ''}` },
          final ? h('span', { class: 'badge final mini', title: 'Final season: retirement announced' }, 'Final') : null,
          pid ? h('a', { href: `player.html?pid=${pid}` }, r.name) : r.name,
          h('span', { class: 'muted' }, r.position));
        return h('tr', { class: r.qualified ? '' : 'unq' }, who, h('td', { class: 'plain' }, String(r.gp)),
          r.cells.map((c, i) => {
            const col = g.columns[i];
            if (c.pct == null) return h('td', { class: 'plain', title: `${col.title}: no data` }, '–');
            const step = divergingStep(c.pct);
            return h('td', {
              class: 'cell',
              style: { background: `var(--dv-${step})`, color: `var(--dv-${step}-ink)` },
              title: `${r.name} · ${col.title}: ${fmtVal(col.fmt, c.value)} (${ord(Math.round(c.pct))} percentile${col.better === 'low' ? '; lower is better' : ''})`,
            }, gridMode === 'pct' ? String(Math.round(c.pct)) : fmtVal(col.fmt, c.value));
          }));
      })));
  };
  $('grid-skaters').replaceChildren(table('skaters', grid.skaters));
  $('grid-goalies').replaceChildren(table('goalies', grid.goalies));
  $('grid-note').textContent = `Each cell is the player's percentile against every SHL player at the same position (forwards, defensemen, goalies) with at least a quarter of the games in S${season}. `
    + `100 = best; for GA/60 and GAA, lower is better. Faded names played fewer games.${season === hist.currentSeason ? ' "Final" marks a player in his final season (retirement announced).' : ''} Click a column to sort; hover a cell for the raw value.`
    + (season < 53 ? ' Corsi, on-ice goals and sim ratings start in S53.' : '');
  scaleLegend($('scale-players'), 'percentile vs. league position group');
}

// ---------- history ----------
let historyRendered = false;
async function renderHistory() {
  const seasons = franchiseSeasons(hist.rows, tid);
  const chartPts = [...seasons].reverse().map((r) => ({ x: r.season, y: (100 * r.pts) / (2 * r.gp), r }));
  renderLineChart($('history-chart'), chartPts, {
    ariaLabel: 'Franchise points percentage by season',
    yDomain: [0, 100],
    xLabel: (v) => `S${v}`,
    yFormat: (v) => `${Math.round(v)}%`,
    dots: chartPts.length <= 60,
    endLabel: (p) => `${p.y.toFixed(0)}% in S${p.x}`,
    title: (p) => `S${p.x} · ${p.r.name}`,
    highlight: (p) => p.r.champ === 1,
    describe: (p) => [[`${p.y.toFixed(1)}%`, 'points %'], [`${p.r.w}-${p.r.l}-${p.r.otl}`, `${p.r.pts} pts`], [`${ord(p.r.pos)} of ${p.r.teams}`, 'league rank'],
      [seasonPlayoffText(p.r, hist.currentSeason).replace(/ · .*/, ''), 'playoffs']],
  });
  if (historyRendered) return;
  historyRendered = true;
  renderTrophyCase();
  $('history-table').replaceChildren(h('table', {},
    h('thead', {}, h('tr', {}, ['Season', 'Team', 'GP', 'Record', 'Pts', 'GF', 'GA', 'Diff', 'Rank', 'Playoffs'].map((c) => h('th', { scope: 'col' }, c)))),
    h('tbody', {}, seasons.map((r) => {
      const tr = h('tr', { class: `clickable${r.season === season ? ' is-selected' : ''}`, tabindex: '0', title: `View S${r.season}` },
        [`S${r.season}${r.champ ? ' ★' : ''}`, r.name, r.gp, `${r.w}-${r.l}-${r.otl}`, r.pts, r.gf, r.ga, `${r.gf - r.ga > 0 ? '+' : ''}${r.gf - r.ga}`, `${r.pos} / ${r.teams}`,
          seasonPlayoffText(r, hist.currentSeason).replace('Won the Challenge Cup · ', '★ Challenge Cup · ')]
          .map((c) => h('td', {}, String(c))));
      const go = () => { selectSeason(r.season); tabs.show('overview'); window.scrollTo({ top: 0, behavior: 'smooth' }); };
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
      return tr;
    }))));
  $('leaders').replaceChildren(h('p', { class: 'muted' }, 'Loading leaders…'));
  try {
    const d = await loadShlHistory();
    const L = franchiseLeaders(careerTotals(d), tid, d.names);
    const pids = await loadPidMap();
    const list = (title, items) => h('div', {}, h('h3', { class: 'small', style: { margin: 0 } }, title),
      items.length ? h('ol', {}, items.map((x) => h('li', {},
        pids.get(x.id) ? h('a', { href: `player.html?pid=${pids.get(x.id)}` }, x.name) : x.name,
        h('span', {}, x.value.toLocaleString('en-US'))))) : h('p', { class: 'muted small' }, 'None'));
    $('leaders').replaceChildren(list('Points', L.p), list('Goals', L.g), list('Assists', L.a), list('Games', L.gp), list('Goalie wins', L.w), list('Shutouts', L.so));
  } catch (err) {
    $('leaders').replaceChildren(h('p', { class: 'error' }, `Could not load leaders (${err.message}).`));
  }
}

// ---------- future outlook ----------
let outlookCache; // the whole league is projected once per page view
async function loadOutlook() {
  outlookCache ??= (async () => {
    const [rules, si, sh] = await Promise.all([
      fetch('config/rules.json').then((r) => r.json()),
      fetch('data/search-index.json').then((r) => r.json()),
      loadShlHistory(),
    ]);
    const cur = hist.currentSeason;
    const curRows = hist.rows.filter((r) => r.season === cur);
    const elapsedFraction = Math.min(1, Math.max(...curRows.map((r) => r.gp)) / 66);
    const abbrToTid = new Map(Object.entries(hist.franchises).map(([t, f]) => [f.abbr, Number(t)]));
    const byTeam = projectLeague({ players: si.players, abbrToTid, historyIndex: tpeHistoryIndex(sh), currentSeason: cur, elapsedFraction, rules });
    const seasons = [0, 1, 2, 3, 4, 5].map((k) => cur + k);
    return { byTeam, seasons, totals: teamTotals(byTeam, seasons, 20), rules };
  })();
  return outlookCache;
}

function deltaStep(d) {
  if (d == null) return null;
  const cuts = [-200, -80, -15, 15, 80, 150];
  let st = 0;
  while (st < cuts.length && d >= cuts[st]) st++;
  return st;
}

async function renderFuture() {
  const { byTeam, seasons, totals } = await loadOutlook();
  const cur = hist.currentSeason;
  const name = hist.franchises[tid]?.name ?? hist.rows.filter((r) => r.tid === tid).at(-1)?.name ?? 'this team';
  const list = byTeam.get(tid) ?? [];
  const ctxRows = leagueContext(totals, tid, seasons);
  const k = (v) => `${(v / 1000).toFixed(1)}k`;
  $('future-note').textContent = `Projected from today (S${cur})${season !== cur ? `, whichever season is selected above` : ''}: every current player and every SMJHL prospect whose SHL rights ${name} holds, `
    + 'at their usual earn rate, with regression. It assumes no trades, signings or future draft picks; prospects debut after 4 SMJHL seasons.';

  const best = ctxRows.reduce((b, r) => (r.rank < b.rank || (r.rank === b.rank && r.total > b.total) ? r : b), ctxRows[0]);
  const regNext = list.filter((e) => e.kind === 'roster' && !e.final && e.regressionStart === cur + 1);
  const regNow = list.filter((e) => e.kind === 'roster' && !e.final && e.regressionStart <= cur);
  const finals = list.filter((e) => e.final);
  const arriving = list.filter((e) => e.kind === 'prospect' && e.debut <= cur + 3);
  const names = (arr) => arr.map((e) => e.player.name).join(', ');
  $('future-facts').replaceChildren(
    fact('Top-20 TPE now', k(ctxRows[0].total), `${ord(ctxRows[0].rank)} of ${ctxRows[0].of}`),
    fact('Best projected season', `S${best.season}`, `${ord(best.rank)} of ${best.of} · ${k(best.total)}`),
    fact(`In S${cur + 5}`, `${ord(ctxRows.at(-1).rank)}`, `of ${ctxRows.at(-1).of} · ${k(ctxRows.at(-1).total)}`),
    h('div', { title: names(regNext) }, h('dt', {}, 'Start regressing next season'), h('dd', {}, String(regNext.length), h('span', { class: 'sub' }, `${regNow.length} already regressing`))),
    h('div', { title: names(finals) }, h('dt', {}, 'Final seasons'), h('dd', {}, String(finals.length), h('span', { class: 'sub' }, finals.length ? 'leaving after this season' : 'none announced'))),
    h('div', { title: names(arriving) }, h('dt', {}, 'Prospects arriving'), h('dd', {}, String(arriving.length), h('span', { class: 'sub' }, `by S${cur + 3} · ${list.filter((e) => e.kind === 'prospect').length} held`))),
  );

  $('future-key-team').textContent = name;
  renderLineChart($('future-chart'), ctxRows.map((r) => ({ ...r, x: r.season, y: r.total })), {
    ariaLabel: `${name} projected top-20 TPE by season against the league average`,
    compare: { points: ctxRows.map((r) => ({ x: r.season, y: r.avg })), label: 'League average' },
    xLabel: (v) => `S${v}`,
    yFormat: (v) => `${Math.round(v / 1000)}k`,
    dots: true,
    endLabel: (p) => `${ord(p.rank)} of ${p.of}`,
    title: (p) => `S${p.season}${p.season === cur ? ' (end of season)' : ''}`,
    describe: (p) => [[p.total.toLocaleString('en-US', { maximumFractionDigits: 0 }), 'top-20 TPE'], [`${ord(p.rank)} of ${p.of}`, 'league rank'], [Math.round(p.avg).toLocaleString('en-US'), 'league average']],
  });

  // Roster timeline: current roster by TPE, then prospects.
  const pids = await loadPidMap();
  const rows = [...list].sort((a, b) => (a.kind === b.kind ? b.player.tpe - a.player.tpe : a.kind === 'roster' ? -1 : 1));
  const posAbbr = (p) => ({ center: 'C', 'left wing': 'LW', 'right wing': 'RW', 'left defense': 'LD', 'right defense': 'RD', goalie: 'G' })[String(p).toLowerCase()] ?? p;
  const cell = (e, s, i) => {
    if (e.kind === 'prospect' && s < e.debut) return h('td', { class: 'plain', title: `${e.player.name}: in the SMJHL in S${s}` }, 'SMJHL');
    if (!onTeam(e, s)) return h('td', { class: 'plain', title: `${e.player.name}: retired by S${s}` }, '–');
    const v = e.tpeBySeason.get(s);
    const prev = i === 0 ? e.player.tpe : e.tpeBySeason.get(seasons[i - 1]);
    const d = e.kind === 'prospect' && s === e.debut ? null : v - (prev ?? v);
    const step = d == null ? 3 : deltaStep(d);
    const marks = [
      e.kind === 'roster' && s === e.regressionStart ? 'R' : null,
      e.final && s === cur ? 'F' : null,
      e.kind === 'prospect' && s === e.debut ? 'D' : null,
    ].filter(Boolean);
    return h('td', {
      class: 'cell',
      style: { background: `var(--dv-${step})`, color: `var(--dv-${step}-ink)` },
      title: `${e.player.name}, S${s}: ${Math.round(v).toLocaleString('en-US')} TPE`
        + (d != null ? ` (${d >= 0 ? '+' : ''}${Math.round(d)} from ${i === 0 ? 'today' : `S${seasons[i - 1]}`})` : '')
        + (marks.includes('R') ? ' · first regression season' : '') + (marks.includes('F') ? ' · final season' : '') + (marks.includes('D') ? ' · SHL debut' : ''),
    }, Math.round(v).toLocaleString('en-US'), ...marks.map((m) => h('sup', { class: 'mark' }, m)));
  };
  const tr = (e) => {
    const pid = e.player.pid;
    return h('tr', {},
      h('td', { class: 'who', title: e.player.name }, pids && pid ? h('a', { href: `player.html?pid=${pid}` }, e.player.name) : e.player.name,
        h('span', { class: 'muted' }, `${posAbbr(e.player.pos)}${e.kind === 'prospect' ? ` · ${e.player.team ?? 'SMJHL'}` : ''}`)),
      h('td', { class: 'plain' }, Math.round(e.player.tpe).toLocaleString('en-US')),
      seasons.map((s, i) => cell(e, s, i)));
  };
  const roster = rows.filter((e) => e.kind === 'roster');
  const prospects = rows.filter((e) => e.kind === 'prospect');
  $('future-grid').replaceChildren(h('table', { class: 'heatmap future' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Player'), h('th', { scope: 'col' }, 'Now'), seasons.map((s) => h('th', { scope: 'col' }, s === cur ? `S${s} end` : `S${s}`)))),
    h('tbody', {}, roster.map(tr),
      prospects.length ? h('tr', {}, h('th', { scope: 'rowgroup', colspan: String(seasons.length + 2), class: 'group-row' }, `Prospects (${name} holds their SHL rights)`)) : null,
      prospects.map(tr))));
  $('scale-future').replaceChildren(
    h('span', {}, 'Regression'),
    h('span', { class: 'bar', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4, 5, 6].map((st) => h('i', { style: { background: `var(--dv-${st})` } }))),
    h('span', {}, 'Growth'),
    h('span', {}, ' · change in TPE from the season before'),
  );
}

// ---------- tabs + boot ----------
let tabs;
function renderVisible() {
  // Live-data views wait for `current`; Future and History only need our own files.
  if (current && !$('panel-overview').hidden) drawTrend();
  if (!$('panel-future').hidden) renderFuture().catch((err) => $('future-facts').replaceChildren(h('p', { class: 'error' }, `Could not build the outlook (${err.message}).`)));
  if (current && !$('panel-players').hidden) renderGrid();
  if (!$('panel-history').hidden) {
    renderHistory();
    for (const tr of document.querySelectorAll('#history-table tbody tr')) {
      tr.classList.toggle('is-selected', tr.title === `View S${season}`);
    }
  }
}

async function main() {
  if (!Number.isInteger(tid) || !params.get('team')) {
    $('status').innerHTML = 'No team selected. <a href="teams.html">Pick a team</a>.';
    return;
  }
  try {
    hist = await loadTeamHistory();
  } catch (err) {
    $('status').textContent = `Could not load team data (${err.message}).`;
    $('status').className = 'error';
    return;
  }
  const seasons = hist.rows.filter((r) => r.tid === tid).map((r) => r.season).sort((a, b) => b - a);
  if (!seasons.length) {
    $('status').innerHTML = 'Unknown team. <a href="teams.html">Pick a team</a>.';
    return;
  }
  const wanted = Number(params.get('season'));
  const start = seasons.includes(wanted) ? wanted : seasons[0];
  $('season').replaceChildren(...seasons.map((s) => {
    const r = hist.rows.find((x) => x.season === s && x.tid === tid);
    return h('option', { value: String(s) }, `S${s}${r.name !== hist.franchises[tid]?.name ? ` (${r.abbr})` : ''}`);
  }));
  $('season').addEventListener('change', (e) => selectSeason(Number(e.target.value)));

  $('status').hidden = true;
  $('content').hidden = false;
  tabs = setupTabs($('tabs'), { defaultTab: 'overview', storageKey: 'blue-line:team-tab', onShow: () => renderVisible() });
  await selectSeason(start, { push: false });

  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(renderVisible, 150); });
}

main();
