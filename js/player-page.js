import { renderTpeChart } from './chart.js';
import { classifyArchetype, positionAbbr } from './archetype.js';
import { indexIdFor } from './api.js';
import { MEDALS, groupHonors, groupLabel, honorName } from './awards.js';
import { loadPlayerHonors } from './honors.js';
import { loadData, outcomeIcon, renderOutlook } from './outlook.js';
import { loadPlayerProjectionInput, loadSearchRow } from './player-data.js';
import { projectScenarios } from './projection.js';
import { createCardTab } from './card-tab.js';
import { rememberPlayer } from './recent-players.js';
import { renderRecentTpe } from './recent-tpe.js';
import { createStatsTab } from './stats-tab.js';
import { setupTabs } from './tabs.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const pct = (p) => `${Math.round(p * 100)}%`;
const SCENARIO_LABELS = { conservative: 'Conservative', average: 'Average', optimistic: 'Optimistic', custom: 'Custom' };

window.__blueLineStarted = true;
const pid = new URLSearchParams(location.search).get('pid');
const state = { scenario: 'average', customRate: null, outlook: null, sel: null, archetype: null };
let ctx;
let statsTab = null; // created when the Stats tab is first opened
let drawRecent = null; // redraws the Recent TPE chart once its data has loaded
const isVisible = (panelId) => !$(panelId).hidden;

function fail(message) {
  $('status').textContent = message;
  $('status').classList.add('error');
  $('status-detail').textContent = '';
}

// ---------- loading: preview from our own data, live data from the league site ----------
const POS_ABBR = { 'center': 'C', 'left wing': 'LW', 'right wing': 'RW', 'left defense': 'LD', 'right defense': 'RD', 'goalie': 'G' };
const LIVE_TIMEOUT_MS = 60000;
const SLOW_AFTER_S = 4;

/** Name, position, team and TPE from the nightly search index, shown while the league site answers. */
function renderPreview(row) {
  if (!row) return;
  document.title = `${row.name} · Blue Line`;
  $('preview-name').textContent = row.name;
  const final = row.status === 'retired' && row.team;
  const where = row.status === 'retired' && !final ? 'Retired' : [row.league, row.team].filter(Boolean).join(' ') || 'Unassigned';
  $('preview-meta').textContent = [POS_ABBR[String(row.pos).toLowerCase()] ?? row.pos, where, final ? 'final season' : null,
    row.tpe != null ? `${row.tpe.toLocaleString('en-US')} TPE (as of last night)` : null].filter(Boolean).join(' · ');
  $('preview-name').hidden = false;
  $('preview-meta').hidden = false;
}

/**
 * Load live data, telling the reader what's happening: a "slow" note with the seconds
 * waited, then (on error or timeout) a Try again button. Resolves with the data.
 */
async function loadLive(pidValue, rules, hint) {
  for (;;) {
    const start = Date.now();
    $('status').classList.remove('error');
    $('status').textContent = 'Loading live data from the league site…';
    $('retry').hidden = true;
    let slow = false;
    const tick = setInterval(() => {
      const s = Math.round((Date.now() - start) / 1000);
      if (s >= SLOW_AFTER_S && !slow) {
        slow = true;
        $('status').textContent = 'The league site is responding slowly. Still waiting…';
      }
      if (slow) $('status-detail').textContent = `${s} s so far. Stats, comps and the outlook appear as soon as it answers.`;
    }, 1000);
    try {
      return await loadPlayerProjectionInput(pidValue, rules, { hint, timeoutMs: LIVE_TIMEOUT_MS });
    } catch (err) {
      const timedOut = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      const offline = err instanceof TypeError; // fetch's network failure
      fail(timedOut
        ? `The league site didn't answer within ${LIVE_TIMEOUT_MS / 1000} seconds. It's probably busy; try again in a moment.`
        : offline
          ? "Couldn't reach the league site. It may be down or your connection dropped; try again in a moment."
          : `Couldn't load player ${pidValue} from the league site (${err.message}).`);
      if (/No portal player/.test(err?.message ?? '')) throw err; // a wrong ID won't get better
      $('retry').hidden = false;
      $('retry').focus();
      await new Promise((r) => $('retry').addEventListener('click', r, { once: true }));
    } finally {
      clearInterval(tick);
      $('status-detail').textContent = '';
    }
  }
}

function fact(label, value, sub) {
  const div = document.createElement('div');
  const dt = document.createElement('dt'); dt.textContent = label;
  const dd = document.createElement('dd'); dd.textContent = value;
  if (sub) {
    const s = document.createElement('span'); s.className = 'sub'; s.textContent = sub;
    dd.appendChild(s);
  }
  div.append(dt, dd);
  return div;
}

/** Outcome fact for the key-numbers strip, from the outlook summary. */
function outcomeFact() {
  const o = state.outlook;
  if (!o) return fact('Projected outcome', '…', 'loading comps');
  const { summary: s, labels: L } = o;
  if (s.status === 'none') return fact('Projected outcome', '–', 'after an SHL season');
  if (s.status === 'error' || !s.outcome) return fact('Projected outcome', '–', 'comp data unavailable');
  const div = fact(s.status === 'final' ? 'Career outcome' : 'Projected outcome', '', s.status === 'final'
    ? `${s.stage} SHL years`
    : `${s.status === 'prospect' ? 'SMJHL' : 'SHL'} year ${s.stage} · ${Math.round((s.shares.star + s.shares.solid) * 100)}% Solid or better`);
  const dd = div.querySelector('dd');
  const v = document.createElement('span');
  v.className = 'pill-value';
  v.append(outcomeIcon(s.outcome, L), L[s.outcome]);
  dd.prepend(v);
  return div;
}

/**
 * Projected TPE at SHL debut (average pace) for the prospect outlook: the first SHL season
 * if he has one, else max(draft + 3, next season). Null for retired players.
 */
function projectedDebut() {
  const { input, earn, careerStatus, player } = ctx;
  if (careerStatus === 'retired' || !earn) return null;
  const cur = input.currentSeason;
  const season = player.currentLeague === 'SHL' ? cur : Math.max(player.draftSeason + 3, cur + 1);
  const rows = projectScenarios(input, earn.rate, projectionRules(), earn.rate).average.rows;
  const row = rows.find((r) => r.season === season) ?? rows.at(-1);
  return row ? { season, tpe: row.tpe } : null;
}

/** Projected peak TPE (average pace) for matching comps; null for retired players. */
function projectedPeak() {
  const { input, earn, careerStatus } = ctx;
  if (careerStatus === 'retired' || !earn) return null;
  const peak = projectScenarios(input, earn.rate, projectionRules(), earn.rate).average.peak;
  return peak ? { tpe: peak.tpe, season: peak.season, reached: peak.kind === 'actual' } : null;
}

function selected(scenarios) {
  return scenarios[state.scenario] ?? scenarios.average;
}

function renderRetired() {
  const { player, input } = ctx;
  state.sel = { rows: [], regressionStartSeason: null, name: 'none' };
  refreshStats();
  const rows = input.history.map((h) => ({ ...h, kind: 'actual', careerSeason: h.season - player.draftSeason + 1 }));
  $('facts').replaceChildren(
    fact('Final TPE', fmt(player.totalTPE)),
    fact('Drafted', `S${player.draftSeason}`),
    outcomeFact(),
  );
  document.querySelector('.controls').hidden = true;
  document.querySelector('.chart-key').hidden = true;
  if (rows.length === 0) {
    $('rate-note').textContent = `No SHL index ratings for this player (index history starts at S${ctx.rules.data.indexRatingsFirstSeason}).`;
    return;
  }
  const peak = rows.reduce((b, r) => (r.tpe > b.tpe ? r : b), rows[0]);
  $('facts').append(fact('Peak applied TPE', fmt(peak.tpe), `S${peak.season}`));
  $('rate-note').textContent = 'Retired player: SHL history only, no projection.';
  if (isVisible('panel-projection')) renderTpeChart($('chart'), rows, {
    ariaLabel: `${player.name} TPE by season. Table below.`,
    peak,
    describe: (p) => [[fmt(p.tpe), 'applied TPE']],
  });
  $('table-body').replaceChildren(...rows.map((r) => {
    const tr = document.createElement('tr');
    for (const c of [`S${r.season}`, r.careerSeason, '–', '–', '–', fmt(r.tpe), '–']) {
      const td = document.createElement('td'); td.textContent = c; tr.appendChild(td);
    }
    return tr;
  }));
}

/** Final season (retirement announced, still playing): project only to the end of this season. */
function projectionRules() {
  const { rules, input, careerStatus } = ctx;
  if (careerStatus !== 'final') return rules;
  const lastYear = input.currentSeason - input.draftSeason + 1;
  return { ...rules, projection: { ...rules.projection, horizonCareerSeason: lastYear } };
}

function render() {
  const { player, team, input, earn } = ctx;
  if (ctx.careerStatus === 'retired') return renderRetired();
  const rules = projectionRules();
  const scenarios = projectScenarios(input, earn.rate, rules, state.customRate ?? earn.rate);
  const sel = selected(scenarios);
  state.sel = { ...sel, name: state.scenario };
  refreshStats();
  const low = scenarios.conservative;
  const high = scenarios.optimistic;

  // Facts
  const facts = $('facts');
  facts.replaceChildren(
    fact('Total TPE', fmt(player.totalTPE), `${fmt(player.appliedTPE)} applied · ${fmt(player.bankedTPE)} banked`),
    fact('Drafted', `S${player.draftSeason}`, `Now career year ${input.currentSeason - player.draftSeason + 1}`),
  );
  facts.append(
    sel.peak.kind === 'actual'
      ? fact('Peak (reached)', fmt(sel.peak.tpe), `S${sel.peak.season} · past peak`)
      : fact('Projected peak', fmt(sel.peak.tpe), `S${sel.peak.season} · range ${fmt(low.peak.tpe)}–${fmt(high.peak.tpe)}`),
    fact('Regression starts', `S${sel.regressionStartSeason}`, `${pct(rules.regression.schedule[0].pct)} in career year ${rules.regression.schedule[0].fromCareerSeason}`),
    ctx.careerStatus === 'final'
      ? fact('Final season', `S${input.currentSeason}`, 'retirement announced')
      : fact(
        sel.autoRetireSeason ? 'Auto-retires' : 'Projected through',
        `S${sel.autoRetireSeason ?? sel.lastSeason}`,
        sel.autoRetireSeason ? `below ${rules.autoRetireBelowTPE} TPE after regression` : `${fmt(sel.rows.at(-1).tpe)} TPE, no forced retirement`,
      ),
  );
  facts.insertBefore(outcomeFact(), facts.children[2]);

  // Scenario buttons
  const seg = $('scenarios');
  seg.replaceChildren();
  for (const name of [...Object.keys(rules.scenarios), 'custom']) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = name === 'custom' ? 'Custom' : `${SCENARIO_LABELS[name] ?? name} · ${fmt(scenarios[name].rate)}`;
    b.setAttribute('aria-pressed', String(state.scenario === name));
    b.addEventListener('click', () => { state.scenario = name; render(); });
    seg.appendChild(b);
  }
  $('custom').hidden = state.scenario !== 'custom';
  const cr = state.customRate ?? earn.rate;
  $('rate-range').value = cr;
  $('rate-number').value = cr;

  const er = rules.earnRate;
  const capNote = earn.capped ? ` Capped at ${er.maxSeasonRate}, about the most any player sustains (observed ${fmt(earn.rawRate)}).` : '';
  $('rate-note').textContent = earn.method === 'recent'
    ? `Base rate ${fmt(earn.rate)} TPE/season: mean of the last ${earn.samples.length} completed SHL seasons, with regression added back.${capNote}`
    : `Base rate ${fmt(earn.rate)} TPE/season: ${fmt(player.totalTPE - rules.startingTPE)} TPE earned over about ${earn.seasonsElapsed.toFixed(1)} seasons `
      + `(${fmt(earn.rawRate)}/season), blended with the league-typical ${er.typicalSeasonRate}/season since there are fewer than 2 completed SHL seasons to go on. `
      + `Scenario rates are capped at ${er.maxSeasonRate}.${capNote}`;
  const overRecord = sel.peak.kind !== 'actual' && sel.peak.tpe > rules.records.maxPeakTPE;
  $('record-warning').hidden = !overRecord;
  $('record-warning').textContent = overRecord
    ? `This projected peak (${fmt(sel.peak.tpe)}) is above the highest peak any SHL player has reached since S53 (${fmt(rules.records.maxPeakTPE)}). Treat it as unrealistic.`
    : '';

  // Chart points
  const highBy = Object.fromEntries(high.rows.map((r) => [r.season, r.tpe]));
  const lowBy = Object.fromEntries(low.rows.map((r) => [r.season, r.tpe]));
  const points = sel.rows.map((r) => ({
    ...r,
    low: r.kind === 'actual' ? undefined : lowBy[r.season],
    high: r.kind === 'actual' ? undefined : highBy[r.season],
  }));
  // Start the band at the last actual season so it fans out from known data.
  const lastActual = points.filter((p) => p.kind === 'actual').at(-1);
  if (lastActual) { lastActual.low = lastActual.tpe; lastActual.high = lastActual.tpe; }

  if (isVisible('panel-projection')) drawRecent?.();
  // A hidden panel has no width to measure; the chart draws when its tab opens.
  if (isVisible('panel-projection')) renderTpeChart($('chart'), points, {
    ariaLabel: `${player.name} TPE by season, actual and projected. Table below.`,
    regressionStart: sel.regressionStartSeason,
    peak: sel.peak,
    describe: (p) => {
      const out = [[fmt(p.tpe), 'TPE']];
      if (p.kind !== 'actual' && p.low != null) out.push([`${fmt(p.low)}–${fmt(p.high)}`, 'range']);
      if (p.regressionLoss) out.push([`−${fmt(p.regressionLoss)}`, `regression ${pct(p.regressionPct)}`]);
      if (p.earned != null) out.push([`+${fmt(p.earned)}`, 'earned']);
      return out;
    },
  });

  $('footnote').textContent =
    `Actual values are SHL index applied TPE at each season's last update. The current season (S${input.currentSeason}, ` +
    `${pct(input.elapsedFraction)} of games played${team ? ` by ${team.abbreviation}` : ''}) is projected to season end from the portal total. ` +
    `Each later season loses its regression share of the previous total, then adds the earn rate. ` +
    `Range = conservative (${rules.scenarios.conservative}×) to optimistic (${rules.scenarios.optimistic}×) base rate.`;
  $('unverified').hidden = rules.verified;

  // Table
  const body = $('table-body');
  body.replaceChildren();
  for (const p of points) {
    const tr = document.createElement('tr');
    if (p.kind === 'current') tr.className = 'is-current';
    if (p.season === sel.peak.season) tr.classList.add('is-peak');
    const kindLabel = p.kind === 'actual' ? '' : p.kind === 'current' ? ' (now)' : ' (proj.)';
    const cells = [
      `S${p.season}${kindLabel}`,
      p.careerSeason,
      p.regressionPct ? pct(p.regressionPct) : '–',
      p.regressionLoss ? `−${fmt(p.regressionLoss)}` : '–',
      p.earned != null ? `+${fmt(p.earned)}` : '–',
      fmt(p.tpe),
      p.kind === 'actual' ? '–' : `${fmt(p.low)}–${fmt(p.high)}`,
    ];
    for (const c of cells) {
      const td = document.createElement('td');
      td.textContent = c;
      tr.appendChild(td);
    }
    body.appendChild(tr);
  }
}

/** Re-project the Stats tab for the current TPE scenario (only while it is visible). */
function refreshStats() {
  if (!statsTab || !isVisible('panel-stats')) return;
  statsTab.update(state.sel);
  statsTab.draw();
}

/** Position marker + archetype badge under the name. */
async function renderIdentity(player) {
  const box = $('identity');
  const pos = document.createElement('span');
  pos.className = 'badge pos';
  pos.textContent = positionAbbr(player.position);
  pos.title = player.position;
  box.replaceChildren(pos);
  // Retirement announced but still playing: flag the last season right after the position.
  if (ctx.careerStatus === 'final') {
    const fin = document.createElement('span');
    fin.className = 'badge final';
    fin.textContent = `Final season · S${ctx.input.currentSeason}`;
    fin.title = `Retirement announced: S${ctx.input.currentSeason} is ${player.name}'s last season.`;
    box.append(fin);
  }
  try {
    const [cfg, d] = await Promise.all([fetch('config/archetypes.json').then((r) => r.json()), loadData()]);
    const id = indexIdFor(player, 0);
    const a = classifyArchetype(id != null ? d.shl.get(id) : null, cfg);
    state.archetype = a; // shared with the card maker
    const badge = document.createElement('span');
    badge.className = 'badge';
    badge.textContent = a.name;
    badge.title = a.id === 'prospect'
      ? a.blurb
      : `${a.blurb}. Closest match to S${a.seasons[0]}${a.seasons.length > 1 ? `–S${a.seasons.at(-1)}` : ''} per-game stats `
        + `(fit ${Math.round(a.fit)}%${a.runnerUp ? `; next: ${a.runnerUp.name} ${Math.round(a.runnerUp.fit)}%` : ''}).`;
    const traits = document.createElement('span');
    traits.className = 'traits';
    const strengths = a.traits.filter((t) => t.pct >= 50);
    const basis = a.seasons.length ? `S${a.seasons[0]}${a.seasons.length > 1 ? `–S${a.seasons.at(-1)}` : ''}` : '';
    traits.textContent = strengths.length
      ? `${strengths.map((t) => `${t.label} ${Math.round(t.pct)}`).join(' · ')} (percentile vs position)`
      : basis ? `style based on ${basis}` : '';
    box.append(badge, traits);
  } catch {
    /* badge is optional; the position marker stays */
  }
}

/**
 * Championship and medal badges under the archetype row (only when there are any).
 * Repeats collapse into one badge ("2× IIHF silver"); hover shows the seasons, and a
 * click or tap expands them inline (touch screens can't hover).
 */
async function renderHonors(player) {
  const box = $('honors');
  let honors;
  try {
    ({ honors } = await loadPlayerHonors(player));
  } catch {
    return; // optional decoration
  }
  const groups = groupHonors(honors);
  if (!groups.length) return;
  const style = (g) => (g.kind === 'cup' ? (g.league === 0 ? 'trophy' : 'trophy junior') : `medal ${MEDALS[g.place]}`);
  box.replaceChildren(...groups.map((g) => {
    const label = groupLabel(g);
    const seasons = g.seasons.map((x) => `S${x.season} (${x.team})`).join(', ');
    if (g.count === 1) {
      const b = document.createElement('span');
      b.className = `badge ${style(g)}`;
      b.textContent = label;
      b.title = `${honorName(g)} with ${g.seasons[0].team} in S${g.seasons[0].season}`;
      return b;
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `badge ${style(g)}`;
    b.title = seasons;
    b.setAttribute('aria-expanded', 'false');
    b.setAttribute('aria-label', `${label}: ${seasons}`);
    b.textContent = label;
    b.addEventListener('click', () => {
      const open = b.getAttribute('aria-expanded') !== 'true';
      b.setAttribute('aria-expanded', String(open));
      b.textContent = open ? `${label} · ${g.seasons.map((x) => `S${x.season}`).join(', ')}` : label;
    });
    return b;
  }));
  box.hidden = false;
}

function setCustomRate(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0) return;
  state.customRate = Math.round(n);
  state.scenario = 'custom';
  render();
}

async function main() {
  if (!pid || !/^\d+$/.test(pid)) {
    fail('No player selected. Use the search page to pick one.');
    return;
  }
  // Start everything that doesn't need the league site right away: the preview from our own
  // index, and the comp data the outlook needs (it downloads while the league site answers).
  loadData().catch(() => {});
  const [rules, hint] = await Promise.all([
    fetch('config/rules.json').then((r) => r.json()),
    loadSearchRow(pid),
  ]);
  renderPreview(hint);
  try {
    const data = await loadLive(pid, rules, hint);
    ctx = { ...data, rules };
  } catch (err) {
    if (!$('status').classList.contains('error')) fail(`Could not load player ${pid}: ${err.message}`);
    return;
  }

  const { player, team } = ctx;
  document.title = `${player.name} · Blue Line`;
  rememberPlayer({
    pid: player.pid, name: player.name, pos: player.position, league: player.currentLeague ?? null,
    team: team?.abbreviation ?? null, status: player.status, tpe: player.totalTPE,
  });
  $('name').textContent = player.name;
  const where = ctx.careerStatus === 'retired'
    ? 'Retired'
    : [player.currentLeague, team?.name].filter(Boolean).join(' · ') || 'Unassigned';
  // Team name links to its team page (SHL teams only; IDs are index team IDs).
  const sub = $('subtitle');
  if (team && player.currentLeague === 'SHL') {
    const link = document.createElement('a');
    link.href = `team.html?team=${team.id}`;
    link.textContent = team.name;
    sub.replaceChildren(`${player.currentLeague} · `, link, ` · portal ID ${player.pid}`);
  } else {
    sub.textContent = `${where} · portal ID ${player.pid}`;
  }
  renderIdentity(player);
  renderHonors(player);

  $('rate-range').addEventListener('input', (e) => setCustomRate(e.target.value));
  $('rate-number').addEventListener('change', (e) => setCustomRate(e.target.value));

  // The outlook loads once (comp data is large); the strip shows its outcome on any tab.
  let outlookPromise = null;
  const ensureOutlook = () => {
    outlookPromise ??= renderOutlook($('outlook'), {
      player, shlIndexID: ctx.shlIndexID, smjhlIndexID: indexIdFor(player, 1),
      debut: projectedDebut(), projectedPeak: projectedPeak(), retired: ctx.careerStatus === 'retired',
    }).then((o) => {
      state.outlook = o;
      render();
      return o;
    });
    return outlookPromise;
  };
  const drawOutlook = () => ensureOutlook().then((o) => { if (isVisible('panel-outlook')) o.draw(); });
  // Card maker: built once, after the outlook (comps, production) is ready.
  let cardPromise = null;
  const cardPage = () => {
    const retired = ctx.careerStatus === 'retired';
    const actual = ctx.input.history.map((x) => ({ season: x.season, tpe: x.tpe, kind: 'actual' }));
    const peak = actual.reduce((b, x) => (!b || x.tpe > b.tpe ? x : b), null);
    const sel = retired ? { rows: actual, peak, regressionStartSeason: null, name: 'none' } : state.sel;
    return { player, team: ctx.team, careerStatus: ctx.careerStatus, input: ctx.input, rules: ctx.rules, sel, outlook: state.outlook, archetype: state.archetype };
  };
  const showCard = () => {
    if (cardPromise) return cardPromise.then((c) => c?.refresh?.().catch(() => {})); // pick up a changed scenario
    cardPromise = ensureOutlook().then(() => createCardTab($('card-maker'), cardPage));
    return cardPromise;
  };
  let statsPromise = null;
  const showStats = () => {
    statsPromise ??= createStatsTab($('stats'), {
      player,
      currentSeason: ctx.input.currentSeason,
      careerStatus: ctx.careerStatus,
      scenarioName: (sel) => SCENARIO_LABELS[sel.name] ?? sel.name,
    }).then((t) => { statsTab = t; return t; });
    return statsPromise.then(() => refreshStats());
  };

  let resizeTimer;
  addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { render(); if (isVisible('panel-outlook')) drawOutlook(); }, 150);
  });

  $('loading').hidden = true;
  $('content').hidden = false;
  render();
  setupTabs($('tabs'), {
    defaultTab: 'outlook',
    storageKey: 'blue-line:player-tab',
    onShow: (id) => (id === 'outlook' ? drawOutlook() : id === 'stats' ? showStats() : id === 'card' ? showCard() : render()),
  });
  ensureOutlook(); // fills the strip even when the page opens on another tab
  renderRecentTpe($('recent'), {
    pid: player.pid,
    ratePerSeason: ctx.earn.rate,
    daysPerSeason: ctx.rules.earnRate.daysPerSeason,
    visible: () => isVisible('panel-projection'),
    careerStatus: ctx.careerStatus,
  }).then((draw) => { drawRecent = draw ?? null; });
}

main();
