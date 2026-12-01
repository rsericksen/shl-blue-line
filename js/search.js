// Player search on the homepage: forgiving name matching (js/search-match.js), arrow-key
// navigation through the results, and recently viewed players when the box is empty.
import { prepare, searchPlayers } from './search-match.js';
import { readRecent } from './recent-players.js';

const q = document.getElementById('q');
const results = document.getElementById('results');
const status = document.getElementById('status');

const MAX_RESULTS = 25;
let players = [];
let byPid = new Map();
let indexNote = '';

const POS = { 'center': 'C', 'left wing': 'LW', 'right wing': 'RW', 'left defense': 'LD', 'right defense': 'RD', 'defense': 'D', 'goalie': 'G' };
const posAbbr = (p) => POS[String(p ?? '').toLowerCase()] ?? p ?? '';
const playerLink = (pid) => `player.html?pid=${encodeURIComponent(pid)}`;

function row(p) {
  const li = document.createElement('li');
  const a = document.createElement('a');
  a.href = playerLink(p.pid);
  const name = document.createElement('span');
  name.className = 'name';
  name.textContent = p.name;
  // The portal marks a player retired once it's announced; one still on a team is in his final season.
  const final = p.status === 'retired' && p.team;
  if (p.status === 'retired') {
    const tag = document.createElement('span');
    tag.className = 'tag';
    tag.textContent = final ? 'Final season' : 'Retired';
    name.append(' ', tag);
  }
  const meta = document.createElement('span');
  meta.className = 'meta';
  const where = p.status === 'retired' && !final ? '' : [p.league, p.team].filter(Boolean).join(' ') || 'Unassigned';
  meta.textContent = [posAbbr(p.pos), where, p.tpe != null ? `${p.tpe.toLocaleString('en-US')} TPE` : ''].filter(Boolean).join(' · ');
  a.append(name, meta);
  li.append(a);
  return li;
}

function show(list, heading = null) {
  results.replaceChildren();
  if (heading) {
    const h = document.createElement('li');
    h.className = 'results-heading';
    h.textContent = heading;
    results.append(h);
  }
  for (const p of list) results.append(row(p));
}

function renderRecent() {
  const recent = readRecent().map((r) => byPid.get(r.pid) ?? r).slice(0, 6);
  show(recent, recent.length ? 'Recently viewed' : null);
  status.textContent = indexNote;
}

function search() {
  const raw = q.value.trim();
  if (!raw) return renderRecent();
  if (/^\d+$/.test(raw)) {
    const hit = byPid.get(Number(raw));
    if (hit) show([hit]);
    else {
      results.replaceChildren();
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = playerLink(raw);
      a.textContent = `Open portal player ${raw}`;
      li.append(a);
      results.append(li);
    }
    status.textContent = 'Press Enter to open.';
    return;
  }
  const list = searchPlayers(players, raw, MAX_RESULTS);
  show(list);
  status.textContent = list.length === 0
    ? 'No matches. Try part of the first or last name, or the portal ID.'
    : list.length === MAX_RESULTS ? `Top ${MAX_RESULTS} matches.` : `${list.length} match${list.length === 1 ? '' : 'es'}.`;
}

// Keyboard: Enter opens the top result; arrows move through results; Escape clears/returns.
const links = () => [...results.querySelectorAll('a')];
q.addEventListener('input', search);
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    const first = links()[0];
    if (first) location.href = first.href;
  } else if (e.key === 'ArrowDown') {
    const first = links()[0];
    if (first) { e.preventDefault(); first.focus(); }
  } else if (e.key === 'Escape' && q.value) {
    q.value = '';
    search();
  }
});
results.addEventListener('keydown', (e) => {
  const all = links();
  const i = all.indexOf(document.activeElement);
  if (i < 0) return;
  if (e.key === 'ArrowDown') { e.preventDefault(); all[Math.min(i + 1, all.length - 1)].focus(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); if (i === 0) q.focus(); else all[i - 1].focus(); }
  else if (e.key === 'Escape') { e.preventDefault(); q.focus(); }
  else if (e.key === 'Home') { e.preventDefault(); all[0].focus(); }
  else if (e.key === 'End') { e.preventDefault(); all.at(-1).focus(); }
});

renderRecent(); // from storage, before the index arrives
status.textContent = 'Loading player index…';
try {
  const res = await fetch('data/search-index.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  players = prepare(data.players);
  byPid = new Map(players.map((p) => [p.pid, p]));
  indexNote = `${players.length.toLocaleString('en-US')} players indexed. Updated ${new Date(data.generated).toLocaleDateString()}.`;
  search();
} catch (err) {
  status.textContent = `Could not load the player index (${err.message}). You can still enter a portal ID.`;
  status.classList.add('error');
}
