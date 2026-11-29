// Teams list: every current franchise in standings order, filterable by current or past names.
import { loadTeamHistory } from './team-history.js';

window.__blueLineStarted = true;
const status = document.getElementById('status');
const list = document.getElementById('teams');
const q = document.getElementById('q');

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

try {
  const h = await loadTeamHistory();
  const season = h.currentSeason;
  const current = h.rows.filter((r) => r.season === season).sort((a, b) => a.pos - b.pos);
  const pastNames = new Map();
  for (const r of h.rows) {
    if (!pastNames.has(r.tid)) pastNames.set(r.tid, new Set());
    pastNames.get(r.tid).add(`${r.name} ${r.abbr}`);
  }
  const items = current.map((r) => {
    const f = h.franchises[r.tid] ?? {};
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = `team.html?team=${r.tid}`;
    const sw = document.createElement('i');
    sw.className = 'sw';
    sw.style.background = f.colors?.primary ?? 'var(--axis)';
    const body = document.createElement('span');
    const nm = document.createElement('div');
    nm.className = 'nm';
    nm.textContent = r.name;
    const meta = document.createElement('div');
    meta.className = 'meta';
    const titles = h.rows.filter((x) => x.tid === r.tid && x.champ === 1).length;
    meta.textContent = `#${r.pos} · ${r.w}-${r.l}-${r.otl} · ${r.pts} pts${titles ? ` · ★ ${titles} Cup${titles > 1 ? 's' : ''}` : ''}`;
    body.append(nm, meta);
    a.append(sw, body);
    li.appendChild(a);
    const formerly = [...pastNames.get(r.tid)].filter((n) => !n.startsWith(r.name));
    if (formerly.length) a.title = `Formerly: ${formerly.map((n) => n.replace(/ [A-Z]{2,4}$/, '')).join(', ')}`;
    return { li, key: norm([...pastNames.get(r.tid)].join(' ')) };
  });
  const render = () => {
    const terms = norm(q.value.trim()).split(/\s+/).filter(Boolean);
    const shown = items.filter((it) => terms.every((t) => it.key.includes(t)));
    list.replaceChildren(...shown.map((it) => it.li));
    status.textContent = terms.length
      ? `${shown.length} of ${items.length} teams`
      : `S${season} standings order · ${items.length} teams`;
  };
  q.addEventListener('input', render);
  q.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { const a = list.querySelector('a'); if (a) location.href = a.href; }
  });
  render();
} catch (err) {
  status.textContent = `Could not load teams (${err.message}).`;
  status.className = 'error';
}
