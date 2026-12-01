// Recently viewed players (this browser only), shown under the empty search box.
const KEY = 'blue-line:recent-players';
const MAX = 8;

export function readRecent() {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((r) => r && Number.isFinite(r.pid) && r.name) : [];
  } catch { return []; }
}

/** Remember a visit, newest first. entry: {pid, name, pos, league, team, status, tpe}. */
export function rememberPlayer(entry) {
  try {
    const list = [entry, ...readRecent().filter((r) => r.pid !== entry.pid)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch { /* storage blocked: nothing to remember */ }
}
