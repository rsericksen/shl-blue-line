// Player name matching for the search box: partial words, any word order, accents ignored,
// and small typos forgiven ("jager eriksen" finds Jagger Eriksson). Pure functions.

export const normalize = (s) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Optimal string alignment distance (Levenshtein plus swapped neighbors), stopping early past `max`. */
export function editDistance(a, b, max = 2) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const prev2 = new Array(b.length + 1).fill(0);
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur.push(v);
      rowMin = Math.min(rowMin, v);
    }
    if (rowMin > max) return max + 1;
    for (let j = 0; j <= b.length; j++) prev2[j] = prev[j];
    prev = cur;
  }
  return prev[b.length];
}

/** Typos allowed for a query word: none for short words, 1 from 4 letters, 2 from 7. */
const allowed = (term) => (term.length >= 7 ? 2 : term.length >= 4 ? 1 : 0);

/**
 * How well one query word matches one name word (lower is better), or null.
 * 0 whole word, 1 prefix, 2 inside the word, 3 + typos for a fuzzy whole word or prefix.
 */
export function termCost(term, word) {
  if (word === term) return 0;
  if (word.startsWith(term)) return 1;
  if (term.length >= 3 && word.includes(term)) return 2;
  const max = allowed(term);
  if (!max) return null;
  // Whole word ("eriksen" ~ "eriksson") or the start of a longer word ("jager" ~ "jagger...").
  const d = Math.min(editDistance(term, word, max), editDistance(term, word.slice(0, term.length), max));
  return d <= max ? 3 + d : null;
}

/**
 * Match cost of a query against a name (lower is better), or null when some query word
 * matches no name word. Each name word is used once. `words` = normalize(name).split(' ').
 */
export function matchCost(terms, words, full) {
  let total = 0;
  const used = new Set();
  for (const t of terms) {
    let best = null, bestIdx = -1;
    words.forEach((w, i) => {
      if (used.has(i)) return;
      const c = termCost(t, w);
      if (c != null && (best == null || c < best)) { best = c; bestIdx = i; }
    });
    if (best == null) {
      // Multi-word names typed without the space ("vanapeldoorn").
      if (t.length >= 6 && full.replace(/ /g, '').includes(t)) { total += 2; continue; }
      return null;
    }
    used.add(bestIdx);
    total += best;
  }
  return total;
}

/**
 * Ranked matches for a query. players: [{name, status, tpe, ...}] with `_words`/`_full` from
 * prepare(). Exact and prefix matches beat fuzzy ones; then the whole name starting with the
 * query, players still playing (active or in a final season), and higher TPE.
 */
export function searchPlayers(players, query, limit = 25) {
  const q = normalize(query);
  if (!q) return [];
  const terms = q.split(' ');
  const out = [];
  for (const p of players) {
    const cost = matchCost(terms, p._words, p._full);
    if (cost == null) continue;
    const startsWhole = p._full.startsWith(q) ? 0 : 1;
    const playing = p.status === 'active' || (p.status === 'retired' && p.team); // final season counts as playing
    out.push({ p, key: [cost, startsWhole, playing ? 0 : 1, -(p.tpe ?? 0)] });
  }
  out.sort((a, b) => { for (let i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i]; return 0; });
  return out.slice(0, limit).map((x) => x.p);
}

/** Adds the normalized fields searchPlayers needs. */
export function prepare(players) {
  return players.map((p) => { const full = normalize(p.name); return { ...p, _full: full, _words: full.split(' ') }; });
}
