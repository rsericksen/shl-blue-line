window.__blueLineStarted = true;
// Name search over the prebuilt data/search-index.json.
const q = document.getElementById('q');
const results = document.getElementById('results');
const status = document.getElementById('status');

const MAX_RESULTS = 25;
let players = [];

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function playerLink(pid) {
  return `player.html?pid=${encodeURIComponent(pid)}`;
}

function render(list, query) {
  results.replaceChildren();
  for (const p of list) {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = playerLink(p.pid);
    const name = document.createElement('span');
    name.textContent = p.name;
    const meta = document.createElement('span');
    meta.className = 'meta';
    const where = p.status === 'retired' ? 'Retired' : [p.league, p.team].filter(Boolean).join(' ') || 'Unassigned';
    meta.textContent = `${p.pos} · ${where} · ${p.tpe.toLocaleString('en-US')} TPE`;
    a.append(name, meta);
    li.appendChild(a);
    results.appendChild(li);
  }
  if (!query) status.textContent = `${players.length.toLocaleString('en-US')} players indexed.`;
  else if (list.length === 0) status.textContent = 'No matches.';
  else status.textContent = list.length === MAX_RESULTS ? `Top ${MAX_RESULTS} matches.` : `${list.length} match${list.length === 1 ? '' : 'es'}.`;
}

function search() {
  const raw = q.value.trim();
  if (/^\d+$/.test(raw)) {
    const hit = players.find((p) => p.pid === Number(raw));
    results.replaceChildren();
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = playerLink(raw);
    a.textContent = hit ? `${hit.name} (pid ${raw})` : `Open portal player ${raw}`;
    li.appendChild(a);
    results.appendChild(li);
    status.textContent = 'Press Enter to open.';
    return;
  }
  const query = norm(raw);
  if (!query) return render([], '');
  const terms = query.split(/\s+/);
  const scored = [];
  for (const p of players) {
    const n = p._n;
    if (!terms.every((t) => n.includes(t))) continue;
    // Prefer prefix matches, then active players, then higher TPE.
    const score = (n.startsWith(query) ? 0 : n.split(' ').some((w) => w.startsWith(terms[0])) ? 1 : 2) * 1e6
      + (p.status === 'active' ? 0 : 5e5) - p.tpe;
    scored.push([score, p]);
  }
  scored.sort((a, b) => a[0] - b[0]);
  render(scored.slice(0, MAX_RESULTS).map((s) => s[1]), query);
}

q.addEventListener('input', search);
q.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const first = results.querySelector('a');
  if (first) location.href = first.href;
});

status.textContent = 'Loading player index…';
try {
  const res = await fetch('data/search-index.json');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  players = data.players.map((p) => ({ ...p, _n: norm(p.name) }));
  render([], '');
  status.textContent += ` Updated ${new Date(data.generated).toLocaleDateString()}.`;
  if (q.value) search();
} catch (err) {
  status.textContent = `Could not load the player index (${err.message}). You can still enter a portal ID.`;
  status.classList.add('error');
}
