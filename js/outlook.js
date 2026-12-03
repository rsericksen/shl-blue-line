// "Career outlook" section: production percentiles by SHL season, outcome
// probabilities, outcome mix, and SHL + NHL comps for one player.
import { renderPercentileColumns, renderProbabilityLines } from './chart.js';
import { fromColumns } from './history-format.js';
import {
  bestSeason, careerStage, nearestCareers, nearestSeasons, outcomePct, outcomeProbabilities, positionGroup,
  prepareLeague, productionPct, projectedLabel,
} from './comps.js';
import { attachShlResults, linkJuniorToShl, prospectComps, prospectProbabilities, styleProfile } from './prospect.js';

const ICONS = { star: '★', solid: '●', average: '◐', depth: '○', short: '×', developing: '↗' };
const pctFmt = (v) => `${Math.round(v * 100)}%`;
const r0 = (v) => Math.round(v);

let cache;
/** Shared, cached league data (comp config, SHL/NHL careers, search index). */
export async function loadData() {
  if (!cache) {
    const get = (u) => fetch(u).then((r) => { if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); }).then(fromColumns);
    cache = Promise.all([
      get('config/comps.json'), get('data/shl-history.json'), get('data/nhl-history.json'),
      get('data/search-index.json').catch(() => null),
    ]).then(([cfg, shlData, nhlData, search]) => ({
      cfg,
      shlData,
      nhlData,
      shl: prepareLeague(shlData, 'shl', cfg),
      nhl: prepareLeague(nhlData, 'nhl', cfg),
      search,
      pidByIndex: new Map((search?.players ?? []).filter((p) => p.shlIndexID != null).map((p) => [p.shlIndexID, p.pid])),
    }));
  }
  return cache;
}

let jrCache;
/** SMJHL careers linked to their SHL results (loaded only for prospects). */
export async function loadProspectData() {
  jrCache ??= Promise.all([loadData(), fetch('data/smjhl-history.json').then((r) => {
    if (!r.ok) throw new Error(`data/smjhl-history.json: HTTP ${r.status}`);
    return r.json().then(fromColumns);
  })]).then(([d, jrData]) => {
    const jr = prepareLeague(jrData, 'smjhl', d.cfg);
    const players = d.search?.players ?? [];
    const link = linkJuniorToShl(jr, d.shl, players.map((p) => [p.smjhlIndexID, p.shlIndexID]));
    const debutPct = attachShlResults(jr, d.shl, link, jrData.currentSeason, d.cfg.prospect);
    const pidByJr = new Map(players.filter((p) => p.smjhlIndexID != null).map((p) => [p.smjhlIndexID, p.pid]));
    return { ...d, jrData, jr, debutPct, pidByJr };
  });
  return jrCache;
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

export async function renderOutlook(root, { player, shlIndexID, smjhlIndexID = null, debut = null, retired = false, projectedPeak = null }) {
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
  if ((!target || k === 0) && !retired && (smjhlIndexID != null || player.currentLeague === 'SMJHL')) {
    return renderProspect(root, { player, smjhlIndexID, debut });
  }
  if (!target || k === 0) {
    root.replaceChildren(h('p', { class: 'muted' }, 'The career outlook appears once the player has an SHL season with enough games.'));
    return { draw() {}, summary: { status: 'none' }, labels: L };
  }

  const group = positionGroup(player.position);
  const prodName = 'Season score';
  const prodShort = group === 'G' ? 'save %' : 'points/GP';
  // Active players: comps also match the projected peak TPE (average projection). Finished
  // careers skip it, so the chances below show how the career looked at the time.
  const finishedCareer = target.done;
  const peakPct = !finishedCareer && projectedPeak?.tpe != null ? shl.peakTpePct?.(projectedPeak.tpe, target.first) ?? null : null;
  const shlOpts = { excludeId: target.id, withTpe: true, minDebut: cfg.shlCompsFromSeason, targetPeakPct: peakPct };
  const probs = outcomeProbabilities(target, k, shl, cfg, shlOpts);
  const latest = probs.at(-1);
  const label = projectedLabel(latest.shares, cfg);
  // A finished career is matched with every season counting the same (its last season is
  // usually a decline year), and "plays like" uses its best season instead of its last.
  const compCfg = finishedCareer ? { ...cfg, latestSeasonWeight: 1 } : cfg;
  const shlComps = nearestCareers(target, k, shl, compCfg, { ...shlOpts, limit: cfg.showComps });
  const nhlComps = nearestCareers(target, k, nhl, compCfg, { minDebut: cfg.nhlCompsFromSeason, limit: cfg.showComps });
  const latestRow = finishedCareer ? bestSeason(target, cfg) : target.rows.filter((r) => r.qualified).at(-1);
  const playsLike = nearestSeasons(latestRow, nhl, cfg, 3);
  const playsLikeTitle = finishedCareer
    ? `Best season (S${latestRow.season}, season score ${r0(outcomePct(latestRow, cfg))}) plays like`
    : `S${latestRow.season}${latestRow.season === shlData.currentSeason ? ' so far' : ''} plays like`;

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
  const ord = (n) => { const v = Math.round(n); const sf = ['th', 'st', 'nd', 'rd'], m = v % 100; return `${v}${sf[(m - 20) % 10] || sf[m] || sf[0]}`; };
  const peakNote = peakPct != null
    ? h('p', { class: 'prospect-tpe' }, projectedPeak.reached ? 'Comps also match the peak TPE: ' : 'Comps also match the projected peak: ',
      h('strong', {}, `${Math.round(projectedPeak.tpe).toLocaleString('en-US')} TPE`),
      projectedPeak.reached ? ` (reached S${projectedPeak.season}), ` : ' (average pace), ',
      h('strong', {}, `${ord(Math.min(99, peakPct))} percentile`), ' of completed careers from the same era.')
    : null;

  // Production columns
  const byNo = new Map(target.rows.map((r) => [r.no, r]));
  const bars = [];
  for (let j = 1; j <= k; j++) {
    const r = byNo.get(j);
    const inProgress = r && r.season === shlData.currentSeason;
    const value = r && r.qualified ? outcomePct(r, cfg) : null;
    const rows = [];
    if (r) {
      if (value != null) rows.push([String(r0(value)), 'season score']);
      // What the score is made of (percentiles vs the position that season).
      const parts = group === 'G'
        ? [['svpct', 'save %'], ['gr', 'game rating'], ['tpe', 'TPE'], ['gpShare', 'workload']]
        : [['p', 'points/GP'], ['gr', 'game rating'], ['toi', 'ice time'], ['cfrel', 'CF% rel'], ['tpe', 'TPE']];
      for (const [f, lbl] of parts) if (r.pct[f] != null) rows.push([String(r0(r.pct[f])), `${lbl} pct`]);
      if (r.pct.value != null) rows.push([String(r0(r.pct.value)), 'overall value pct']);
      if (group === 'G') {
        if (r.raw.svpct != null) rows.push([r.raw.svpct.toFixed(3), `save %, ${r.gp} GP${inProgress ? ', in progress' : ''}`]);
      } else {
        rows.push([`${r.g}G ${r.a}A`, `${r.gp} GP${inProgress ? ', in progress' : ''}`]);
      }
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
    + `over SHL years 1–${k} (${finishedCareer ? 'every year counts the same for a finished career' : 'latest year counts double'}; SHL comps also use TPE percentile${peakPct != null ? ` and projected peak TPE (weight ${cfg.peakTpe.weight})` : ''}). Probabilities = outcome shares among the ${cfg.neighbors} nearest completed SHL careers. `
    + `Season score = the higher of the ${prodShort} percentile and an overall value percentile (${group === 'G' ? 'save %, game rating, TPE and workload' : 'game rating, points/GP, TPE, ice time and CF% relative to the team'}, weighted, then ranked again). `
    + `Outcomes use each career's second-best season score: Star ≥ ${t.star}, Solid ≥ ${t.solid}, Average ≥ ${t.average}, Depth below (cutoffs set so each label keeps its historical share); `
    + `Short career = under ${cfg.outcomes.shortCareer.shlSeasons} SHL seasons or ${cfg.outcomes.shortCareer.nhlGames} NHL games. `
    + `NHL comps: regular seasons ${cfg.nhlCompsFromSeason}-${String(cfg.nhlCompsFromSeason + 1).slice(2)} to ${d.nhlData.lastSeason}-${String(d.nhlData.lastSeason + 1).slice(2)}, matched by career year. `
    + `These are the most similar statistical profiles, not a forecast.`);

  root.replaceChildren(
    head,
    peakNote,
    h('div', { class: 'grid-2' },
      h('div', {}, h('h3', {}, `${prodName} by SHL year`), colWrap,
        h('p', { class: 'small muted' }, `Higher of ${prodShort} and overall value (hover a column for the parts). Faded = season in progress. 50 = league median for the position.`)),
      h('div', {}, h('h3', {}, 'Chance of outcome, recomputed each year'), lineWrap),
    ),
    h('div', { style: { marginTop: '16px' } },
      h('h3', {}, `Outcome mix of the ${latest.n} nearest completed careers`), mix, legend),
    h('div', { class: 'comps' },
      h('div', {}, h('h3', {}, 'SHL comps'), h('p', { class: 'small muted' }, `Closest first ${k} SHL years since S${cfg.shlCompsFromSeason}`), compList(shlItems, L)),
      h('div', {}, h('h3', {}, 'NHL comps'), h('p', { class: 'small muted' }, `Closest first ${k} NHL seasons, debuts ${cfg.nhlCompsFromSeason}+`), compList(nhlItems, L),
        h('h3', { style: { marginTop: '16px' } }, playsLikeTitle), compList(likeItems, L)),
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
    playsLikeLabel: finishedCareer ? `Best season (S${latestRow.season}) plays like` : 'This season plays like',
    shares: latest.shares,
  };
  return { draw, summary, labels: L, card };
}

const ord = (n) => { const v = Math.round(n); const s = ['th', 'st', 'nd', 'rd'], m = v % 100; return `${v}${s[(m - 20) % 10] || s[m] || s[0]}`; };
const seasonSpan = (a, b) => (a === b ? `S${a}` : `S${a}–S${b}`);

/**
 * Prospect outlook for a player without a qualified SHL season: his SMJHL years matched to
 * past junior careers (with junior TPE and TPE at SHL debut), their SHL outcomes, and NHL
 * players with a similar style. debut: {season, tpe} from the average projection, or null.
 */
async function renderProspect(root, { player, smjhlIndexID, debut }) {
  let d;
  try {
    d = await loadProspectData();
  } catch (err) {
    root.replaceChildren(h('p', { class: 'error' }, `Could not load junior data (${err.message}).`));
    return { draw() {}, summary: { status: 'error' } };
  }
  const { cfg, jr, jrData, nhl } = d;
  const L = cfg.outcomes.labels;
  const p = cfg.prospect;
  // New players can be missing their portal index link: fall back to a unique name in this season.
  const nameKey = (n) => (n ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const byName = smjhlIndexID == null
    ? [...jr.values()].filter((c) => c.last === jrData.currentSeason && nameKey(c.name) === nameKey(player.name))
    : [];
  const target = smjhlIndexID != null ? jr.get(smjhlIndexID) : byName.length === 1 ? byName[0] : null;
  const k = target ? careerStage(target) : 0;
  if (!target || k === 0) {
    root.replaceChildren(h('p', { class: 'muted' }, 'The prospect outlook appears once the player has played enough SMJHL games this season.'));
    return { draw() {}, summary: { status: 'none' }, labels: L };
  }

  const group = positionGroup(player.position);
  const prodName = group === 'G' ? 'Save % percentile' : 'Points/GP percentile';
  const debutPct = debut ? d.debutPct(debut.tpe, debut.season) : null;
  const probs = prospectProbabilities(target, k, debutPct, jr, cfg);
  const latest = probs.at(-1);
  const label = projectedLabel(latest.shares, cfg);
  const comps = prospectComps(target, k, debutPct, jr, cfg, { limit: cfg.showComps });
  const profile = styleProfile(target, cfg);
  const style = nearestSeasons({ group, pct: profile }, nhl, cfg, p.showPlaysLike);
  const summary = { status: 'prospect', outcome: label, stage: k, n: latest.n, shares: latest.shares };

  const head = h('div', { class: 'outlook-head' },
    label ? h('span', { class: 'outcome-pill' }, outcomeIcon(label, L), `Projected ${L[label]}`) : null,
    h('span', { class: 'muted small' }, `SMJHL year ${k} · SHL outcomes of the ${latest.n} most similar junior careers (S${p.juniorFromSeason}+) at the same stage`),
  );

  // TPE growth: projected TPE at SHL debut against SHL rookies.
  const tpeLine = debut && debutPct != null
    ? h('p', { class: 'prospect-tpe' },
      h('strong', {}, `${Math.round(debut.tpe).toLocaleString('en-US')} TPE`),
      ` projected at SHL debut (S${debut.season}, average pace): `,
      h('strong', {}, `${ord(Math.min(99, debutPct))} percentile`),
      ` of SHL rookies in nearby seasons. TPE growth counts as much as stats when picking comps.`)
    : h('p', { class: 'small muted' }, 'No TPE projection available: comps use junior stats and junior TPE only.');

  // Production columns by SMJHL year
  const byNo = new Map(target.rows.map((r) => [r.no, r]));
  const bars = [];
  for (let j = 1; j <= k; j++) {
    const r = byNo.get(j);
    const inProgress = r && r.season === jrData.currentSeason;
    // (rows before the first full junior season have no year number and aren't shown)
    const value = r && r.qualified ? productionPct(r) : null;
    const rows = [];
    if (r) {
      if (value != null) rows.push([String(r0(value)), prodName]);
      if (group === 'G') {
        if (r.raw.svpct != null) rows.push([r.raw.svpct.toFixed(3), 'save %']);
      } else {
        rows.push([`${r.g}G ${r.a}A`, `${r.gp} GP${inProgress ? ', in progress' : ''}`]);
      }
      if (r.pct.tpe != null) rows.push([String(r0(r.pct.tpe)), 'junior TPE percentile']);
    } else {
      rows.push(['–', 'no SMJHL games']);
    }
    bars.push({ label: `J${j}`, sublabel: r ? `S${r.season}` : '', value, partial: inProgress, title: `SMJHL year ${j}${r ? ` · S${r.season}` : ''}`, rows });
  }
  const colWrap = h('div', { class: 'chart-wrap' });
  const lineWrap = h('div', { class: 'chart-wrap' });

  const mixOrder = cfg.outcomes.order.filter((o) => o !== 'developing');
  const mix = h('div', { class: 'mix', role: 'img', 'aria-label': mixOrder.map((o) => `${L[o]} ${pctFmt(latest.shares[o])}`).join(', ') },
    mixOrder.filter((o) => latest.shares[o] > 0).map((o) => h('div', {
      title: `${L[o]}: ${pctFmt(latest.shares[o])}`,
      style: { flex: `${latest.shares[o]} 1 0`, background: `var(--o-${o})`, color: `var(--o-${o}-ink)` },
    }, latest.shares[o] >= 0.1 ? pctFmt(latest.shares[o]) : '')),
  );
  const legend = h('ul', { class: 'legend' }, cfg.outcomes.order.filter((o) => o !== 'developing').map((o) => h('li', {}, outcomeIcon(o, L), L[o])));

  const compItems = comps.map((n) => {
    const c = n.career;
    const pid = d.pidByJr.get(c.id) ?? (c.shl ? d.pidByIndex.get(c.shl.id) : undefined);
    const jrSpan = `SMJHL ${seasonSpan(c.rows[0].season, c.last)}`;
    const shlPart = c.shl
      ? `SHL ${seasonSpan(c.shl.rows[0].season, c.shl.last)} · ${c.shl.rows.length} seasons${c.debutTpe ? ` · debut ${c.debutTpe.toLocaleString('en-US')} TPE` : ''}`
      : 'didn’t reach the SHL';
    return { name: c.name, href: pid != null ? `player.html?pid=${pid}` : null, similarity: n.similarity, outcome: c.outcome, detail: `${jrSpan} · ${shlPart}` };
  });
  const styleItems = style.map((n) => {
    const r = n.row;
    const season = `${r.season}-${String(r.season + 1).slice(2)}`;
    const line = group === 'G' ? `${(1 - r.ga / r.sa).toFixed(3)} sv% in ${r.gp} GP` : `${r.g}G ${r.a}A in ${r.gp} GP`;
    return { name: n.career.name, similarity: n.similarity, outcome: n.career.outcome, detail: `closest: ${season} · ${line} · ${n.career.totalGp.toLocaleString('en-US')} career GP` };
  });

  const t = cfg.outcomes.productionThresholds;
  const footnote = h('p', { class: 'small muted' },
    `Method: each SMJHL season becomes percentiles within its season and position group, among players with at least ${r0(cfg.minGpShare * 100)}% of the season's max games, `
    + `plus junior TPE percentile. Comps are junior careers since S${p.juniorFromSeason} whose SHL story is finished: a completed SHL career, or no SHL games ${p.neverReachedAfter}+ seasons after junior (counted as Short career). `
    + `Similarity = 100 minus the weighted RMS percentile gap over SMJHL years 1–${k} (latest year counts double) and TPE at SHL debut as a percentile of rookies within ${p.debutWindow} seasons `
    + `(this player: average projection; comps who never reached the SHL: the TPE they left junior with). Probabilities = SHL outcome shares among the ${cfg.neighbors} nearest. `
    + `Outcomes: Star ≥ ${t.star}, Solid ≥ ${t.solid}, Average ≥ ${t.average} second-best ${group === 'G' ? 'save %' : 'points/GP'} percentile in the SHL; Short career = under ${cfg.outcomes.shortCareer.shlSeasons} SHL seasons, including none. `
    + `In a back-test on junior careers from S70–S80, adding debut TPE cut the error on Solid-or-better chances by about a third. `
    + `NHL style: the NHL seasons (${cfg.nhlCompsFromSeason}-${String(cfg.nhlCompsFromSeason + 1).slice(2)} on) closest to this player's average junior percentile profile, like a draft-prospect comparison; it describes style, not level. `
    + `These are similar profiles, not a forecast.`);

  root.replaceChildren(
    head,
    tpeLine,
    h('div', { class: 'grid-2' },
      h('div', {}, h('h3', {}, `${prodName} by SMJHL year`), colWrap,
        h('p', { class: 'small muted' }, 'Faded column = season in progress. 50 = SMJHL median for the position.')),
      h('div', {}, h('h3', {}, 'Chance of SHL outcome, recomputed each junior year'), lineWrap),
    ),
    h('div', { style: { marginTop: '16px' } },
      h('h3', {}, `SHL outcomes of the ${latest.n} nearest junior careers`), mix, legend),
    h('div', { class: 'comps' },
      h('div', {}, h('h3', {}, 'Junior comps'), h('p', { class: 'small muted' }, `Closest first ${k} SMJHL year${k === 1 ? '' : 's'} and debut TPE; icon = how their SHL career went`), compList(compItems, L)),
      h('div', {}, h('h3', {}, 'NHL style comps'), h('p', { class: 'small muted' }, 'NHL players whose seasons look most like this junior profile'), compList(styleItems, L)),
    ),
    footnote,
  );

  const draw = () => {
    renderPercentileColumns(colWrap, bars, { ariaLabel: `${prodName} by SMJHL year` });
    const xs = probs.map((q) => ({ label: `J${q.stage}`, sublabel: byNo.get(q.stage) ? `S${byNo.get(q.stage).season}` : '' }));
    renderProbabilityLines(lineWrap, xs, [
      { name: 'Solid+', color: 'var(--series-1)', values: probs.map((q) => (q.shares ? q.shares.star + q.shares.solid : null)) },
      { name: 'Star', color: 'var(--series-2)', values: probs.map((q) => (q.shares ? q.shares.star : null)) },
    ], { ariaLabel: 'Chance of Star and Solid-or-better SHL outcome by SMJHL year', title: (i) => `SMJHL year ${probs[i].stage} · ${probs[i].n} comps` });
  };
  const card = {
    stage: k,
    unit: 'SMJHL',
    prodName,
    compTitles: ['Junior comps', 'NHL style'],
    bars: bars.map((b) => ({ label: b.label, season: b.sublabel, value: b.value, partial: b.partial })),
    shlComps: compItems.slice(0, 3).map((x) => ({ name: x.name, similarity: x.similarity, outcome: x.outcome, detail: x.detail })),
    nhlComps: styleItems.slice(0, 3).map((x) => ({ name: x.name, similarity: x.similarity, outcome: x.outcome, detail: x.detail })),
    playsLike: [],
    shares: latest.shares,
    jrId: target.id, // the card's SMJHL totals and tiles
    debut,
  };
  return { draw, summary, labels: L, card };
}
