// Leaders page: top-10 cards per stat or a sortable table, for one season or all-time,
// the whole league or one franchise, SHL or SMJHL, by position; plus top TPE earners
// from the daily snapshots. Filters live in the URL so any view can be shared.
import { GOALIE_STATS, SKATER_STATS, entries, franchiseList, leaderboard, tpeGains } from './leaders.js';
import { fromColumns } from './history-format.js';

window.__blueLineStarted = true;
const $ = (id) => document.getElementById(id);
const FILES = { 0: 'data/shl-history.json', 1: 'data/smjhl-history.json' };
const LEAGUE_NAME = { 0: 'SHL', 1: 'SMJHL' };
const POSITIONS = [['skaters', 'Skaters'], ['F', 'Forwards'], ['D', 'Defense'], ['G', 'Goalies']];
const VIEWS = [['cards', 'Leaders'], ['table', 'Table']];

const FMT = {
  int: (v) => Math.round(v).toLocaleString('en-US'),
  dec2: (v) => Number(v).toFixed(2),
  sv: (v) => Number(v).toFixed(3).replace(/^0/, ''),
  signed: (v) => `${v > 0 ? '+' : ''}${Math.round(v)}`,
};
const fmt = (stat, v) => (v == null ? '–' : FMT[stat.fmt ?? 'int'](v));

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}

// ---------- state (mirrored in the URL) ----------
const params = new URLSearchParams(location.search);
const state = {
  league: params.get('league') === '1' ? 1 : 0,
  season: params.get('season') ?? null, // 'all' or a season number; default = current
  team: params.get('team') ?? '',
  pos: POSITIONS.some(([k]) => k === params.get('pos')) ? params.get('pos') : 'skaters',
  view: params.get('view') === 'table' ? 'table' : 'cards',
  window: params.get('window') === '30' ? 30 : 7,
  sort: null,
};
function syncUrl() {
  const u = new URL(location.href);
  for (const [k, v] of Object.entries({ league: state.league, season: state.season, team: state.team, pos: state.pos, view: state.view, window: state.window })) {
    if (v === '' || v == null) u.searchParams.delete(k); else u.searchParams.set(k, String(v));
  }
  history.replaceState(null, '', u);
}

// ---------- data ----------
const cache = new Map();
const getJSON = (url) => {
  if (!cache.has(url)) cache.set(url, fetch(url).then((r) => { if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`); return r.json(); }).then(fromColumns));
  return cache.get(url);
};
let pidMaps; // league -> Map(indexID -> pid), plus pid -> search row
async function loadPidMaps() {
  if (!pidMaps) {
    const si = await getJSON('data/search-index.json').catch(() => ({ players: [] }));
    pidMaps = {
      0: new Map(si.players.filter((p) => p.shlIndexID != null).map((p) => [p.shlIndexID, p.pid])),
      1: new Map(si.players.filter((p) => p.smjhlIndexID != null).map((p) => [p.smjhlIndexID, p.pid])),
      byPid: new Map(si.players.map((p) => [p.pid, p])),
    };
  }
  return pidMaps;
}

// ---------- filters ----------
function segmented(el, options, current, onPick) {
  el.replaceChildren(...options.map(([value, label]) => {
    const b = h('button', { type: 'button', 'aria-pressed': String(String(current) === String(value)) }, label);
    b.addEventListener('click', () => onPick(value));
    return b;
  }));
}

async function renderFilters(data) {
  const seasons = [...new Set(data.skaters.map((r) => r[1]))].sort((a, b) => b - a);
  const current = seasons[0];
  if (state.season == null) state.season = String(current);
  if (state.season !== 'all' && !seasons.includes(Number(state.season))) state.season = String(current);
  $('f-league').value = String(state.league);
  $('f-season').replaceChildren(
    h('option', { value: 'all' }, 'All-time'),
    ...seasons.map((s) => h('option', { value: String(s) }, `S${s}${s === current ? ' (current)' : ''}`)),
  );
  $('f-season').value = state.season;
  const teams = franchiseList(data);
  if (state.team && !teams.some((t) => String(t.tid) === state.team)) state.team = '';
  $('f-team').replaceChildren(h('option', { value: '' }, 'Whole league'), ...teams.map((t) => h('option', { value: String(t.tid) }, t.name)));
  $('f-team').value = state.team;
  segmented($('f-pos'), POSITIONS, state.pos, (v) => { state.pos = v; state.sort = null; refresh(); });
  segmented($('f-view'), VIEWS, state.view, (v) => { state.view = v; refresh(); });
  return current;
}

// ---------- leaderboards ----------
function statsFor(league, pos, season) {
  const list = pos === 'G' ? GOALIE_STATS : SKATER_STATS;
  // Junior applied TPE is capped, so a TPE leaderboard would mislead in the SMJHL.
  return list.filter((s) => !(s.key === 'tpe' && (league === 1 || (season !== 'all' && Number(season) < s.from))));
}

function playerLink(e, pids) {
  const pid = e.id > 0 ? pids[state.league].get(e.id) : null;
  return pid ? h('a', { href: `player.html?pid=${pid}` }, e.name) : e.name;
}

function renderCards(list, stats, pids, allTime) {
  const label = (s) => (allTime && s.careerLabel) || s.label;
  return h('div', { class: 'board-grid' }, stats.map((s) => {
    const top = leaderboard(list, s, 10);
    return h('div', { class: 'board' },
      h('h3', {}, label(s)),
      top.length
        ? h('ol', {}, top.map((e) => h('li', {},
          h('span', { class: 'rk' }, String(e.rank)),
          h('span', { class: 'who' }, playerLink(e, pids),
            h('span', { class: 'muted' }, ` ${e.pos ?? ''}${e.team ? ` · ${e.team}` : ''}${allTime && e.first ? ` · S${e.first}–S${e.last}` : ''}`)),
          h('span', { class: 'val' }, fmt(s, e.value)))))
        : h('p', { class: 'muted small' }, 'No qualifying players.'));
  }));
}

function renderTable(list, stats, pids, allTime) {
  const sortStat = stats.find((s) => s.key === state.sort) ?? stats[0];
  const rows = leaderboard(list.map((e) => ({ ...e })), sortStat, 100);
  const head = ['#', 'Player', 'Pos', allTime ? 'Last team' : 'Team', ...(allTime ? ['Seasons'] : []), ...stats.map((s) => (allTime && s.careerLabel) || s.label)];
  const th = (text, s) => {
    if (!s) return h('th', { scope: 'col' }, text);
    const on = s === sortStat;
    const cell = h('th', { scope: 'col', tabindex: '0', class: 'sortable', ...(on ? { 'aria-sort': s.better === 'low' ? 'ascending' : 'descending' } : {}) }, `${text}${on ? ' ↓' : ''}`);
    const act = () => { state.sort = s.key; refresh(); };
    cell.addEventListener('click', act);
    cell.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); act(); } });
    return cell;
  };
  return h('div', { class: 'table-scroll' }, h('table', { class: 'leaders-table' },
    h('thead', {}, h('tr', {}, head.slice(0, allTime ? 5 : 4).map((t) => th(t)), stats.map((s) => th((allTime && s.careerLabel) || s.label, s)))),
    h('tbody', {}, rows.map((e) => h('tr', {},
      h('td', {}, String(e.rank)), h('td', {}, playerLink(e, pids)), h('td', {}, e.pos ?? ''), h('td', {}, e.team ?? ''),
      allTime ? h('td', {}, String(e.seasons)) : null,
      stats.map((s) => h('td', { class: s === sortStat ? 'sorted' : '' }, s.rate && !e.qualified ? '–' : fmt(s, s.get(e)))))))));
}

// ---------- TPE earners ----------
async function renderEarners() {
  const box = $('earners');
  segmented($('f-window'), [[7, 'Last 7 days'], [30, 'Last 30 days']], state.window, (v) => { state.window = Number(v); syncUrl(); renderEarners(); });
  let index, files;
  try {
    index = await getJSON('data/tpe/index.json');
    files = await Promise.all(index.months.slice(-2).map((m) => getJSON(`data/tpe/${m}.json`)));
  } catch {
    box.replaceChildren(h('p', { class: 'muted' }, 'Daily TPE history is not available yet.'));
    return;
  }
  const { rows, from, to } = tpeGains(files, state.window);
  const since = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
  if (!rows.length) {
    box.replaceChildren(h('p', { class: 'muted' }, `Daily TPE tracking started on ${since(index.first)}. Earners appear here once there are at least two days of history.`));
    return;
  }
  const { byPid } = await loadPidMaps();
  const league = LEAGUE_NAME[state.league];
  const teamAbbr = state.team ? (await getJSON(FILES[state.league])).franchises?.[state.team]?.abbr : null;
  const posGroup = (p) => (/goal/i.test(p) ? 'G' : /def/i.test(p) ? 'D' : 'F');
  const shown = rows
    .map((r) => ({ ...r, p: byPid.get(r.pid) }))
    .filter((r) => r.p && r.p.league === league && (!teamAbbr || r.p.team === teamAbbr))
    .filter((r) => state.pos === 'skaters' ? posGroup(r.p.pos) !== 'G' : posGroup(r.p.pos) === state.pos)
    .sort((a, b) => b.gain - a.gain || a.p.name.localeCompare(b.p.name))
    .slice(0, 10);
  const actualDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  box.replaceChildren(
    shown.length
      ? h('ol', { class: 'board earners' }, shown.map((r, i) => h('li', {},
        h('span', { class: 'rk' }, String(i + 1)),
        h('span', { class: 'who' }, h('a', { href: `player.html?pid=${r.pid}` }, r.p.name), h('span', { class: 'muted' }, ` ${r.p.pos}${r.p.team ? ` · ${r.p.team}` : ''}`)),
        h('span', { class: 'val' }, `+${r.gain.toLocaleString('en-US')}`))))
      : h('p', { class: 'muted' }, 'No players match these filters.'),
    h('p', { class: 'small muted' }, `Total TPE gained from ${since(from)} to ${since(to)}${actualDays < state.window ? ` (only ${actualDays} day${actualDays === 1 ? '' : 's'} of history so far)` : ''}. `
      + `Current ${league} players${teamAbbr ? ` on ${teamAbbr}` : ''}; the Season filter doesn't apply here.`),
  );
}

// ---------- main ----------
async function refresh() {
  syncUrl();
  let data;
  try {
    data = await getJSON(FILES[state.league]);
  } catch (err) {
    $('boards').replaceChildren(h('p', { class: 'error' }, `Could not load ${LEAGUE_NAME[state.league]} history (${err.message}).`));
    return;
  }
  const current = await renderFilters(data);
  syncUrl();
  const pids = await loadPidMaps();
  const allTime = state.season === 'all';
  const season = allTime ? null : Number(state.season);
  const tid = state.team ? Number(state.team) : null;
  const list = entries(data, { season, tid, pos: state.pos });
  const stats = statsFor(state.league, state.pos, state.season);
  const teamName = tid != null ? data.franchises?.[tid]?.name ?? `Team ${tid}` : null;
  const posName = POSITIONS.find(([k]) => k === state.pos)[1].toLowerCase();
  $('board-title').textContent = `${teamName ?? LEAGUE_NAME[state.league]} ${posName} · ${allTime ? 'all-time' : `S${season}${season === current ? ' (current)' : ''}`}`;
  $('board-note').textContent = (allTime
    ? `Career regular-season totals${teamName ? ` with this franchise (including former names and cities)` : ''}. Rate stats need ${state.pos === 'G' ? 80 : 150}+ games.`
    : `Regular season. Rate stats need at least a quarter of the season's games.`)
    + (state.league === 1 ? ' TPE is left out for the SMJHL because junior applied TPE is capped.' : '')
    + (state.view === 'table' ? ' Click a column to sort; showing the top 100.' : '');
  $('boards').replaceChildren(state.view === 'table' ? renderTable(list, stats, pids, allTime) : renderCards(list, stats, pids, allTime));
  renderEarners();
}

async function main() {
  $('f-league').addEventListener('change', (e) => { state.league = Number(e.target.value); state.team = ''; state.sort = null; refresh(); });
  $('f-season').addEventListener('change', (e) => { state.season = e.target.value; refresh(); });
  $('f-team').addEventListener('change', (e) => { state.team = e.target.value; refresh(); });
  $('status').hidden = true;
  $('content').hidden = false;
  await refresh();
}

main();
