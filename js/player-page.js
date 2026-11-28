import { renderTpeChart } from './chart.js';
import { loadPlayerProjectionInput } from './player-data.js';
import { projectScenarios } from './projection.js';

const $ = (id) => document.getElementById(id);
const fmt = (n) => Math.round(n).toLocaleString('en-US');
const pct = (p) => `${Math.round(p * 100)}%`;
const SCENARIO_LABELS = { conservative: 'Conservative', average: 'Average', optimistic: 'Optimistic', custom: 'Custom' };

const pid = new URLSearchParams(location.search).get('pid');
const state = { scenario: 'average', customRate: null };
let ctx;

function fail(message) {
  $('status').textContent = message;
  $('status').classList.add('error');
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

function selected(scenarios) {
  return scenarios[state.scenario] ?? scenarios.average;
}

function renderRetired() {
  const { player, input } = ctx;
  const rows = input.history.map((h) => ({ ...h, kind: 'actual', careerSeason: h.season - player.draftSeason + 1 }));
  $('facts').replaceChildren(
    fact('Final TPE', fmt(player.totalTPE)),
    fact('Drafted', `S${player.draftSeason}`),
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
  renderTpeChart($('chart'), rows, {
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

function render() {
  const { player, team, input, earn, rules } = ctx;
  if (player.status === 'retired') return renderRetired();
  const scenarios = projectScenarios(input, earn.rate, rules, state.customRate ?? earn.rate);
  const sel = selected(scenarios);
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
    fact(
      sel.autoRetireSeason ? 'Auto-retires' : 'Projected through',
      `S${sel.autoRetireSeason ?? sel.lastSeason}`,
      sel.autoRetireSeason ? `below ${rules.autoRetireBelowTPE} TPE after regression` : `${fmt(sel.rows.at(-1).tpe)} TPE, no forced retirement`,
    ),
  );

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

  $('rate-note').textContent = earn.method === 'recent'
    ? `Base rate ${fmt(earn.rate)} TPE/season: mean of the last ${earn.samples.length} completed SHL seasons, with regression added back.`
    : `Base rate ${fmt(earn.rate)} TPE/season: career average since S${input.firstSeason} (${fmt(player.totalTPE)} total from a ${rules.startingTPE} start). Junior seasons are not used directly because SMJHL applied TPE is capped at ${rules.data.juniorAppliedCap}.`;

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

  renderTpeChart($('chart'), points, {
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
  try {
    const rulesRes = await fetch('config/rules.json');
    const rules = await rulesRes.json();
    const data = await loadPlayerProjectionInput(pid, rules);
    ctx = { ...data, rules };
  } catch (err) {
    fail(`Could not load player ${pid}: ${err.message}`);
    return;
  }

  const { player, team } = ctx;
  document.title = `${player.name} · Blue Line`;
  $('name').textContent = player.name;
  const where = player.status === 'retired'
    ? 'Retired'
    : [player.currentLeague, team?.name].filter(Boolean).join(' · ') || 'Unassigned';
  $('subtitle').textContent = `${player.position} · ${where} · portal ID ${player.pid}`;

  $('rate-range').addEventListener('input', (e) => setCustomRate(e.target.value));
  $('rate-number').addEventListener('change', (e) => setCustomRate(e.target.value));
  let resizeTimer;
  addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(render, 150); });

  $('status').hidden = true;
  $('content').hidden = false;
  render();
}

main();
