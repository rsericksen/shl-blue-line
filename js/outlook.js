// "Career outlook" section: production percentiles by SHL season, outcome
// probabilities, outcome mix, and SHL + NHL comps for one player.
import { renderPercentileColumns, renderProbabilityLines } from './chart.js';
import {
  careerStage, nearestCareers, nearestSeasons, outcomeProbabilities, positionGroup,
  prepareLeague, productionPct, projectedLabel,
} from './comps.js';

const ICONS = { star: '★', solid: '●', average: '◐', depth: '○', short: '×', developing: '↗' };
const pctFmt = (v) => `${Math.round(v * 100)}%`;
const r0 = (v) => Math.round(v);

let cache;
/** Shared, cached league data (comp config, SHL/NHL careers, search index). */
export async function loadData() {
  if (!cache) {
    const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); });
    cache = Promise.all([
      get('config/comps.json'), get('data/shl-history.json'), get('data/nhl-history.json'),
      get('data/search-index.json').catch(() => null),
    ]).then(([cfg, shlData, nhlData, search]) => ({
      cfg,
      shlData,
      nhlData,
      shl: prepareLeague(shlData, 'shl', cfg),
      nhl: prepareLeague(nhlData, 'nhl', cfg),
      pidByIndex: new Map((search?.players ?? []).filter((p) => p.shlIndexID != null).map((p) => [p.shlIndexID, p.pid])),
    }));
  }
  return cache;
}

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

export function outcomeIcon(outcome, labels) {
  return h('i', {
    class: 'icon',
    role: 'img',
    'aria-label': labels[outcome],
    title: labels[outcome],
    style: { background: `var(--o-${outcome})`, color: `var(--o-${outcome}-ink)` },
  }, ICONS[outcome]);
}

function compList(items, labels) {
  return h('ul', { class: 'comp-list' }, items.map((it) => h('li', {},
    outcomeIcon(it.outcome, labels),
    h('span', { class: 'who' }, it.href ? h('a', { href: it.href }, it.name) : it.name),
    h('span', { class: 'sim', title: 'Similarity' }, `${r0(it.similarity)}%`),
    h('span', { class: 'detail' }, it.detail),
  )));
}

export async function renderOutlook(root, { player, shlIndexID }) {
  root.replaceChildren(h('p', { class: 'muted' }, 'Loading comps…'));
  let d;
  try {
    d = await loadData();
  } catch (err) {
    root.replaceChildren(h('p', { class: 'error' }, `Could not load comp data (${err.message}).`));
    return { draw() {}, summary: { status: 'error' } };
  }
  const { cfg, shl, nhl, shlData } = d;
  const L = cfg.outcomes.labels;
  const target = shlIndexID != null ? shl.get(shlIndexID) : null;
  const k = target ? careerStage(target) : 0;
  if (!target || k === 0) {
    root.replaceChildren(h('p', { class: 'muted' }, 'The career outlook appears once the player has an SHL season with enough games.'));
    return { draw() {}, summary: { status: 'none' }, labels: L };
  }

  const group = positionGroup(player.position);
  const prodName = group === 'G' ? 'Save % percentile' : 'Points/GP percentile';
  const shlOpts = { excludeId: target.id, withTpe: true, minDebut: cfg.shlCompsFromSeason };
  const probs = outcomeProbabilities(target, k, shl, cfg, shlOpts);
  const latest = probs.at(-1);
  const label = projectedLabel(latest.shares, cfg);
  const shlComps = nearestCareers(target, k, shl, cfg, { ...shlOpts, limit: cfg.showComps });
  const nhlComps = nearestCareers(target, k, nhl, cfg, { minDebut: cfg.nhlCompsFromSeason, limit: cfg.showComps });
  const latestRow = target.rows.filter((r) => r.qualified).at(-1);
  const playsLike = nearestSeasons(latestRow, nhl, cfg, 3);

  // Header
  // A finished career has an actual outcome; the chances show how it looked along the way.
  const finished = target.done;
  const summary = finished
    ? { status: 'final', outcome: target.outcome, stage: k }
    : { status: 'projected', outcome: label, stage: k, n: latest.n, shares: latest.shares };
  const head = h('div', { class: 'outlook-head' },
    summary.outcome
      ? h('span', { class: 'outcome-pill' }, outcomeIcon(summary.outcome, L),
        finished ? `Career outcome: ${L[summary.outcome]}` : `Projected ${L[summary.outcome]}`)
      : null,
    h('span', { class: 'muted small' }, finished
      ? `${k} SHL years · chances below show how the career looked at each stage`
      : `SHL year ${k} · from the ${latest.n} most similar completed SHL careers (S${cfg.shlCompsFromSeason}+) at the same stage`),
  );

  // Production columns
  const byNo = new Map(target.rows.map((r) => [r.no, r]));
  const bars = [];
  for (let j = 1; j <= k; j++) {
    const r = byNo.get(j);
    const inProgress = r && r.season === shlData.currentSeason;
    const value = r && r.qualified ? productionPct(r) : null;
    const rows = [];
    if (r) {
      if (value != null) rows.push([String(r0(value)), prodName]);
      if (group === 'G') {
        if (r.raw.svpct != null) rows.push([r.raw.svpct.toFixed(3), 'save %']);
      } else {
        rows.push([`${r.g}G ${r.a}A`, `${r.gp} GP${inProgress ? ', in progress' : ''}`]);
      }
      if (r.pct.tpe != null) rows.push([String(r0(r.pct.tpe)), 'TPE percentile']);
    } else {
      rows.push(['–', 'no SHL games']);
    }
    bars.push({
      label: `Y${j}`, sublabel: r ? `S${r.season}` : '', value, partial: inProgress,
      title: `SHL year ${j}${r ? ` · S${r.season}` : ''}`, rows,
    });
  }
  const colWrap = h('div', { class: 'chart-wrap' });
  const lineWrap = h('div', { class: 'chart-wrap' });

  // Outcome mix (tall segmented bar) at the latest stage
  const mixOrder = cfg.outcomes.order.filter((o) => o !== 'developing');
  const mix = h('div', { class: 'mix', role: 'img', 'aria-label': mixOrder.map((o) => `${L[o]} ${pctFmt(latest.shares[o])}`).join(', ') },
    mixOrder.filter((o) => latest.shares[o] > 0).map((o) => h('div', {
      title: `${L[o]}: ${pctFmt(latest.shares[o])}`,
      style: { flex: `${latest.shares[o]} 1 0`, background: `var(--o-${o})`, color: `var(--o-${o}-ink)` },
    }, latest.shares[o] >= 0.1 ? pctFmt(latest.shares[o]) : '')),
  );
  const legend = h('ul', { class: 'legend' }, cfg.outcomes.order.map((o) => h('li', {}, outcomeIcon(o, L), L[o])));

  // Comps
  const shlItems = shlComps.map((n) => ({
    name: n.career.name,
    href: d.pidByIndex.has(n.career.id) ? `player.html?pid=${d.pidByIndex.get(n.career.id)}` : null,
    similarity: n.similarity,
    outcome: n.career.outcome,
    detail: `S${n.career.first}–S${n.career.last} · ${n.career.rows.length} seasons${n.career.peakTpe ? ` · peak ${n.career.peakTpe.toLocaleString('en-US')} TPE` : ''}`,
  }));
  const nhlItems = nhlComps.map((n) => ({
    name: n.career.name,
    similarity: n.similarity,
    outcome: n.career.outcome,
    detail: `${n.career.first}–${n.career.done ? n.career.last + 1 : 'now'} · ${n.career.totalGp.toLocaleString('en-US')} GP`,
  }));
  const likeItems = playsLike.map((n) => {
    const r = n.row;
    const season = `${r.season}-${String(r.season + 1).slice(2)}`;
    const line = group === 'G'
      ? `${(1 - r.ga / r.sa).toFixed(3)} sv% in ${r.gp} GP`
      : `${r.g}G ${r.a}A in ${r.gp} GP`;
    return { name: n.career.name, similarity: n.similarity, outcome: n.career.outcome, detail: `${season} · ${line}` };
  });

  const t = cfg.outcomes.productionThresholds;
  const footnote = h('p', { class: 'small muted' },
    `Method: each season is turned into percentiles within its league, season and position group (${group === 'G' ? 'goalies' : group === 'D' ? 'defense' : 'forwards'}), `
    + `among players with at least ${r0(cfg.minGpShare * 100)}% of the season's max games. Similarity = 100 minus the weighted RMS percentile gap `
    + `over SHL years 1–${k} (latest year counts double; SHL comps also use TPE percentile). Probabilities = outcome shares among the ${cfg.neighbors} nearest completed SHL careers. `
    + `Outcomes use each career's second-best ${group === 'G' ? 'save %' : 'points/GP'} percentile: Star ≥ ${t.star}, Solid ≥ ${t.solid}, Average ≥ ${t.average}, Depth below; `
    + `Short career = under ${cfg.outcomes.shortCareer.shlSeasons} SHL seasons or ${cfg.outcomes.shortCareer.nhlGames} NHL games. `
    + `NHL comps: regular seasons ${cfg.nhlCompsFromSeason}-${String(cfg.nhlCompsFromSeason + 1).slice(2)} to ${d.nhlData.lastSeason}-${String(d.nhlData.lastSeason + 1).slice(2)}, matched by career year. `
    + `These are the most similar statistical profiles, not a forecast.`);

  root.replaceChildren(
    head,
    h('div', { class: 'grid-2' },
      h('div', {}, h('h3', {}, `${prodName} by SHL year`), colWrap,
        h('p', { class: 'small muted' }, 'Faded column = season in progress. 50 = league median for the position.')),
      h('div', {}, h('h3', {}, 'Chance of outcome, recomputed each year'), lineWrap),
    ),
    h('div', { style: { marginTop: '16px' } },
      h('h3', {}, `Outcome mix of the ${latest.n} nearest completed careers`), mix, legend),
    h('div', { class: 'comps' },
      h('div', {}, h('h3', {}, 'SHL comps'), h('p', { class: 'small muted' }, `Closest first ${k} SHL years since S${cfg.shlCompsFromSeason}`), compList(shlItems, L)),
      h('div', {}, h('h3', {}, 'NHL comps'), h('p', { class: 'small muted' }, `Closest first ${k} NHL seasons, debuts ${cfg.nhlCompsFromSeason}+`), compList(nhlItems, L),
        h('h3', { style: { marginTop: '16px' } }, `S${latestRow.season}${latestRow.season === shlData.currentSeason ? ' so far' : ''} plays like`), compList(likeItems, L)),
    ),
    footnote,
  );

  const draw = () => {
    renderPercentileColumns(colWrap, bars, { ariaLabel: `${prodName} by SHL year` });
    const xs = probs.map((p) => ({ label: `Y${p.stage}`, sublabel: byNo.get(p.stage) ? `S${byNo.get(p.stage).season}` : '' }));
    renderProbabilityLines(lineWrap, xs, [
      { name: 'Solid+', color: 'var(--series-1)', values: probs.map((p) => (p.shares ? p.shares.star + p.shares.solid : null)) },
      { name: 'Star', color: 'var(--series-2)', values: probs.map((p) => (p.shares ? p.shares.star : null)) },
    ], { ariaLabel: 'Chance of Star and Solid-or-better outcome by SHL year', title: (i) => `SHL year ${probs[i].stage} · ${probs[i].n} comps` });
  };
  // Numbers the shareable card reuses, so the card always matches this page.
  const card = {
    stage: k,
    prodName,
    bars: bars.map((b) => ({ label: b.label, season: b.sublabel, value: b.value, partial: b.partial })),
    shlComps: shlItems.slice(0, 3).map((x) => ({ name: x.name, similarity: x.similarity, outcome: x.outcome, detail: x.detail })),
    nhlComps: nhlItems.slice(0, 3).map((x) => ({ name: x.name, similarity: x.similarity, outcome: x.outcome, detail: x.detail })),
    playsLike: likeItems.slice(0, 1).map((x) => ({ name: x.name, similarity: x.similarity, detail: x.detail })),
    shares: latest.shares,
  };
  return { draw, summary, labels: L, card };
}
