// Homepage: league snapshot (live standings, season leaders), milestone watch and
// reigning champions. Leaders/milestones/champions come from data/home.json (nightly);
// standings are fetched live so they match the league site.
import { fetchConferenceStandings, LEAGUES } from './api.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => n.toLocaleString('en-US');
const STORE = 'blue-line:home-league';

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}

const playerLink = (name, pid) => (pid != null ? h('a', { href: `player.html?pid=${pid}` }, name) : name);
const value = (v, f) => (f === 'sv' ? v.toFixed(3).replace(/^0/, '') : f === 'dec2' ? v.toFixed(2) : fmt(v));

let home = null;
const standings = new Map(); // league key -> promise

function loadStandings(key) {
  if (!standings.has(key)) {
    // A failed load isn't kept, so switching leagues tries again.
    standings.set(key, fetchConferenceStandings(key === 'shl' ? LEAGUES.SHL : LEAGUES.SMJHL)
      .catch((err) => { standings.delete(key); throw err; }));
  }
  return standings.get(key);
}

function standingsTable(conf, key) {
  const show = 8;
  const rows = conf.teams.map((t, i) => h('tr', { class: i >= show ? 'extra' : '' },
    h('td', { class: 'num' }, String(t.position)),
    h('th', { scope: 'row' }, key === 'shl'
      ? h('a', { href: `team.html?team=${t.id}`, title: t.name }, t.abbreviation)
      : h('span', { title: t.name }, t.abbreviation),
    h('span', { class: 'team-name' }, ` ${t.location ?? ''}`)),
    h('td', { class: 'num' }, String(t.gp)),
    h('td', { class: 'num' }, `${t.wins}-${t.losses}-${t.OTL}`),
    h('td', { class: 'num strong' }, String(t.points)),
    h('td', { class: 'num' }, t.goalDiff > 0 ? `+${t.goalDiff}` : String(t.goalDiff)),
  ));
  const table = h('table', { class: 'standings-table' },
    h('caption', {}, conf.name),
    h('thead', {}, h('tr', {},
      h('th', { scope: 'col', class: 'num' }, h('span', { class: 'sr-only' }, 'Rank'), '#'),
      h('th', { scope: 'col' }, 'Team'),
      h('th', { scope: 'col', class: 'num' }, 'GP'),
      h('th', { scope: 'col', class: 'num' }, h('abbr', { title: 'Wins-Losses-Overtime losses' }, 'W-L-OT')),
      h('th', { scope: 'col', class: 'num' }, 'PTS'),
      h('th', { scope: 'col', class: 'num' }, h('abbr', { title: 'Goal differential' }, 'DIFF')))),
    h('tbody', {}, rows));
  const wrap = h('div', { class: 'conf collapsed' }, table);
  if (conf.teams.length > show) {
    const more = h('button', { type: 'button', class: 'link-button', 'aria-expanded': 'false' }, `Show all ${conf.teams.length}`);
    more.addEventListener('click', () => {
      const open = wrap.classList.toggle('collapsed') === false;
      more.setAttribute('aria-expanded', String(open));
      more.textContent = open ? 'Show fewer' : `Show all ${conf.teams.length}`;
    });
    wrap.append(more);
  }
  return wrap;
}

async function renderStandings(key) {
  const box = $('standings');
  box.replaceChildren(h('p', { class: 'small muted' }, 'Loading standings…'));
  try {
    const confs = await loadStandings(key);
    if (current !== key) return;
    box.replaceChildren(...confs.map((c) => standingsTable(c, key)));
    const gp = Math.max(0, ...confs.flatMap((c) => c.teams.map((t) => t.gp)));
    const L = home?.[key];
    $('season-progress').textContent = L
      ? `S${L.season} · ${gp ? `${gp} of ${L.length} games played` : 'season starting'} · standings live from the league site`
      : '';
  } catch (err) {
    if (current !== key) return;
    box.replaceChildren(h('p', { class: 'error' }, `Could not load standings from the league site (${err.name === 'TimeoutError' ? 'it took too long' : err.message}). Try again later.`));
  }
}

function renderLeaders(key) {
  const L = home?.[key];
  const box = $('leaders');
  if (!L) { box.replaceChildren(h('p', { class: 'small muted' }, 'Leaders unavailable.')); return; }
  box.replaceChildren(...L.leaders.map((b) => h('div', { class: 'leader-board' },
    h('h4', {}, b.label),
    b.rows.length
      ? h('ol', {}, b.rows.map((r) => h('li', {},
        h('span', { class: 'who' }, playerLink(r.name, r.pid), h('span', { class: 'small muted' }, ` ${r.team}`)),
        h('span', { class: 'val' }, value(r.value, b.fmt)))))
      : h('p', { class: 'small muted' }, 'No qualified players yet.'))));
  $('leaders-link').href = `leaders.html?league=${key === 'shl' ? 0 : 1}&season=${L.season}`;
}

function renderMilestones() {
  const M = home?.shl?.milestones;
  const box = $('milestones');
  if (!M) { box.replaceChildren(h('p', { class: 'small muted' }, 'Unavailable.')); return; }
  // Phones show 5 per list (CSS); a button reveals the rest.
  const list = (items) => {
    const ul = h('ul', { class: 'milestone-list' }, items);
    if (items.length <= 5) return ul;
    const more = h('button', { type: 'button', class: 'link-button milestone-more', 'aria-expanded': 'false' }, `Show all ${items.length}`);
    more.addEventListener('click', () => {
      const open = ul.classList.toggle('all');
      more.setAttribute('aria-expanded', String(open));
      more.textContent = open ? 'Show fewer' : `Show all ${items.length}`;
    });
    return h('div', {}, ul, more);
  };
  const item = (m, text) => h('li', {}, h('span', { class: 'who' }, playerLink(m.name, m.pid), h('span', { class: 'small muted' }, ` ${m.team}`)), h('span', { class: 'what' }, text));
  box.replaceChildren(
    h('div', { class: 'milestone-cols' },
      h('div', {},
        h('h3', {}, 'Coming up'),
        M.upcoming.length
          ? list(M.upcoming.map((m) => item(m,
            `${fmt(m.more)} ${m.more === 1 ? m.label.replace(/s$/, '') : m.label} from ${fmt(m.mark)} ${m.label} · ~${m.games} game${m.games === 1 ? '' : 's'}`)))
          : h('p', { class: 'small muted' }, 'Nobody is on pace for a milestone this season.')),
      h('div', {},
        h('h3', {}, `Reached in S${home.shl.season}`),
        M.reached.length
          ? list(M.reached.map((m) => item(m, `${fmt(m.mark)} career ${m.label} (${fmt(m.total)} now)`)))
          : h('p', { class: 'small muted' }, 'None yet this season.'))),
    h('p', { class: 'small muted' }, `SHL regular-season careers through ${new Date(home.generated).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} (updated daily, so a milestone may already have happened). "Coming up" = reachable this season at the current pace; games are an estimate.`),
  );
}

function renderChampions() {
  const box = $('champions');
  const rows = [['shl', 'Challenge Cup'], ['smjhl', 'Four Star Cup']].map(([k, cup]) => {
    const c = home?.[k]?.champion;
    if (!c) return null;
    const team = k === 'shl' && c.tid != null ? h('a', { href: `team.html?team=${c.tid}` }, c.name) : c.name;
    return h('div', { class: `champ card ${k}` },
      h('span', { class: `badge trophy${k === 'shl' ? '' : ' junior'}` }, `${cup} · S${c.season}`),
      h('p', {}, h('strong', {}, team), c.runnerUpName ? h('span', { class: 'small muted' }, ` beat ${c.runnerUpName} in the final`) : null));
  }).filter(Boolean);
  box.replaceChildren(...(rows.length ? rows : [h('p', { class: 'small muted' }, 'Unavailable.')]));
}

let current = 'shl';
function setLeague(key) {
  current = key;
  for (const b of document.querySelectorAll('[data-league]')) b.setAttribute('aria-pressed', String(b.dataset.league === key));
  try { localStorage.setItem(STORE, key); } catch { /* storage blocked */ }
  renderStandings(key);
  renderLeaders(key);
}

for (const b of document.querySelectorAll('[data-league]')) b.addEventListener('click', () => setLeague(b.dataset.league));
// ?league=smjhl (shareable) wins over the remembered choice.
const asked = new URLSearchParams(location.search).get('league');
if (asked === 'smjhl' || asked === 'shl') current = asked;
else try { if (localStorage.getItem(STORE) === 'smjhl') current = 'smjhl'; } catch { /* storage blocked */ }

setLeague(current); // standings start loading while home.json arrives
try {
  const res = await fetch('data/home.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  home = await res.json();
  $('home-updated').textContent = `Leaders, milestones and champions updated ${new Date(home.generated).toLocaleString()}.`;
} catch (err) {
  $('home-updated').textContent = `Could not load the league snapshot (${err.message}).`;
}
renderLeaders(current);
renderMilestones();
renderChampions();
renderStandings(current);
