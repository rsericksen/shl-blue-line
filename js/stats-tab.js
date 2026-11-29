// "Stats" tab: season stat history (SHL + SMJHL, regular season and playoffs),
// projected production ranges per future season, and career milestones.
import { LEAGUES, fetchPlayerStats, indexIdFor } from './api.js';
import { LEAGUE_NAMES, MEDALS, honorName } from './awards.js';
import { loadPlayerHonors } from './honors.js';
import { ownLines } from './names.js';
import { renderTpeChart } from './chart.js';
import { positionGroup } from './comps.js';
import { loadData } from './outlook.js';
import { careerTotals, nextMilestone, rankFor, statsFor } from './milestones.js';
import { buildStatModel, formStat, milestoneTimeline, projectStatSeasons } from './stat-model.js';

const STAT_LABELS = { p: 'Points', g: 'Goals', a: 'Assists', gp: 'Games', w: 'Wins', so: 'Shutouts' };

const fmt = (n) => (n == null ? '–' : Math.round(n).toLocaleString('en-US'));
const dec = (n, d) => (n == null || Number.isNaN(n) ? '–' : Number(n).toFixed(d));
const sv = (n) => (n == null || Number.isNaN(n) ? '–' : Number(n).toFixed(3).replace(/^0/, ''));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[(s.length - 1) >> 1] : null; };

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

function table(headers, rows, { footRows = [], cls } = {}) {
  const tr = (cells, tag = 'td', cls) => h('tr', cls ? { class: cls } : {}, cells.map((c) => h(tag, tag === 'th' ? { scope: 'col' } : {}, c)));
  return h('div', { class: 'table-scroll' }, h('table', cls ? { class: cls } : {},
    h('thead', {}, tr(headers, 'th')),
    h('tbody', {}, rows.map((r) => tr(r.cells, 'td', r.cls))),
    footRows.length ? h('tfoot', {}, footRows.map((r) => tr(r.cells, 'td', 'total'))) : null,
  ));
}

const SKATER_HEAD = ['Season', 'Lg', 'Team', 'GP', 'G', 'A', 'P', '+/-', 'PIM', 'SOG', 'Hits', 'Blk', 'TOI/GP'];
const GOALIE_HEAD = ['Season', 'Lg', 'Team', 'GP', 'W', 'L', 'OT', 'GAA', 'SV%', 'SO'];

function skaterCells(r, label) {
  return [label, r.lg, r.team ?? '', fmt(r.gamesPlayed), fmt(r.goals), fmt(r.assists), fmt(r.points),
    r.plusMinus > 0 ? `+${r.plusMinus}` : fmt(r.plusMinus), fmt(r.pim), fmt(r.shotsOnGoal), fmt(r.hits),
    fmt(r.shotsBlocked), r.gamesPlayed ? dec(r.timeOnIce / r.gamesPlayed / 60, 1) : '–'];
}
function goalieCells(r, label) {
  const gaa = r.minutes ? (r.goalsAgainst * 60) / r.minutes : null;
  const svp = r.shotsAgainst ? 1 - r.goalsAgainst / r.shotsAgainst : null;
  return [label, r.lg, r.team ?? '', fmt(r.gamesPlayed), fmt(r.wins), fmt(r.losses), fmt(r.ot), dec(gaa, 2), sv(svp), fmt(r.shutouts)];
}
function sumRows(rows, lg) {
  const keys = ['gamesPlayed', 'goals', 'assists', 'points', 'plusMinus', 'pim', 'shotsOnGoal', 'hits', 'shotsBlocked',
    'timeOnIce', 'wins', 'losses', 'ot', 'shutouts', 'minutes', 'goalsAgainst', 'shotsAgainst'];
  const t = { lg, team: '' };
  for (const k of keys) t[k] = rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
  return t;
}

export async function createStatsTab(root, { player, currentSeason, scenarioName, careerStatus = 'active' }) {
  root.replaceChildren(h('p', { class: 'muted' }, 'Loading stats…'));
  const goalie = positionGroup(player.position) === 'G';
  const group = positionGroup(player.position);
  const LEAGUE_ORDER = ['SHL', 'SMJHL', 'IIHF', 'WJC'];
  const ids = Object.fromEntries(LEAGUE_ORDER.map((lg) => [lg, indexIdFor(player, LEAGUES[lg])]));

  let scfg, data;
  const lines = { regular: [], playoffs: [] };
  try {
    const fetches = [];
    for (const [lg, id] of Object.entries(ids)) {
      if (id == null) continue;
      for (const type of ['regular', 'playoffs']) {
        const record = (player.indexRecords ?? []).find((x) => x.leagueID === LEAGUES[lg]);
        fetches.push(fetchPlayerStats(id, LEAGUES[lg], { goalie, type })
          .then((rows) => lines[type].push(...ownLines(rows, player.name, record).map((r) => ({ ...r, lg })))));
      }
    }
    [scfg, data] = await Promise.all([
      fetch('config/stats.json').then((r) => r.json()),
      loadData(),
      ...fetches,
    ]);
  } catch (err) {
    root.replaceChildren(h('p', { class: 'error' }, `Could not load stats (${err.message}).`));
    return { update() {}, draw() {} };
  }
  const lgRank = (lg) => LEAGUE_ORDER.indexOf(lg);
  for (const k of Object.keys(lines)) lines[k].sort((a, b) => a.season - b.season || lgRank(a.lg) - lgRank(b.lg));
  // Leagues this player has any stats in, for the league filter.
  const present = LEAGUE_ORDER.filter((lg) => lines.regular.some((r) => r.lg === lg) || lines.playoffs.some((r) => r.lg === lg));
  let leagueFilter = 'all';
  const inFilter = (lg) => leagueFilter === 'all' || lg === leagueFilter;
  const leagueSeg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'League' });
  let renderHonorsCard = () => {};

  // ---- History card ----
  let historyType = 'regular';
  const historyBody = h('div');
  const seg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Season type' });
  const renderHistory = () => {
    seg.replaceChildren(...[['regular', 'Regular season'], ['playoffs', 'Playoffs']].map(([id, label]) => {
      const b = h('button', { type: 'button', 'aria-pressed': String(historyType === id) }, label);
      b.addEventListener('click', () => { historyType = id; renderHistory(); });
      return b;
    }));
    // The league filter also scopes the Championships and medals card.
    leagueSeg.hidden = present.length < 2;
    leagueSeg.replaceChildren(...['all', ...present].map((lg) => {
      const b = h('button', { type: 'button', 'aria-pressed': String(leagueFilter === lg), title: lg === 'WJC' ? 'World Juniors' : '' }, lg === 'all' ? 'All' : lg);
      b.addEventListener('click', () => { leagueFilter = lg; renderHistory(); renderHonorsCard(); });
      return b;
    }));
    const rows = lines[historyType].filter((r) => inFilter(r.lg));
    if (!rows.length) {
      const where = leagueFilter === 'all' ? '' : ` in the ${leagueFilter}`;
      historyBody.replaceChildren(h('p', { class: 'muted' }, historyType === 'playoffs' ? `No playoff games${where} yet.` : `No games${where} yet.`));
      return;
    }
    const cellsFor = goalie ? goalieCells : skaterCells;
    const body = rows.map((r) => {
      const live = r.season === currentSeason && historyType === 'regular';
      return { cells: cellsFor(r, `S${r.season}${live ? ' (now)' : ''}`), cls: live ? 'is-current' : undefined };
    });
    const totals = LEAGUE_ORDER
      .filter((lg) => rows.some((r) => r.lg === lg))
      .map((lg) => ({ cells: cellsFor(sumRows(rows.filter((r) => r.lg === lg), lg), `${lg} total`) }));
    historyBody.replaceChildren(table(goalie ? GOALIE_HEAD : SKATER_HEAD, body, { footRows: totals }));
  };
  renderHistory();

  // ---- Projection pieces (rebuilt when the TPE scenario changes) ----
  const projNote = h('p', { class: 'small muted' });
  const chartWrap = h('div', { class: 'chart-wrap' });
  const projTable = h('div');
  const milestones = h('div');
  const careerLine = h('p');
  const footnote = h('p', { class: 'small muted' });
  const honorsBody = h('div', {}, h('p', { class: 'muted' }, 'Loading…'));

  root.replaceChildren(
    h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', {}, 'Stat history'), h('div', { class: 'filters' }, leagueSeg, seg)),
      historyBody),
    h('section', { class: 'card' },
      h('h2', {}, 'Championships and medals'),
      honorsBody),
    h('section', { class: 'card' },
      h('h2', {}, 'Projected production'),
      projNote, chartWrap, projTable),
    h('section', { class: 'card' },
      h('h2', {}, 'Milestones and ranks'),
      careerLine, milestones, footnote),
  );

  // Championships and medals: playoff lines on teams that won, reached the final or medaled.
  loadPlayerHonors(player).then(({ honors, playoffLines }) => {
    const chip = (x) => {
      const cup = x.league <= 1;
      if (cup && x.place !== 1) return honorName(x); // a lost final: plain text
      const cls = cup ? (x.league === 0 ? 'trophy' : 'trophy junior') : `medal ${MEDALS[x.place]}`;
      return h('span', { class: `badge ${cls}` }, `${cup ? '★ ' : ''}${honorName(x)}`);
    };
    renderHonorsCard = () => {
      const shown = honors.filter((x) => inFilter(LEAGUE_NAMES[x.league]));
      const poLeague = leagueFilter === 'all' ? 'SHL' : leagueFilter;
      const po = playoffLines[LEAGUES[poLeague]] ?? [];
      const poTotals = po.length
        ? `${po.length} ${poLeague} playoff run${po.length === 1 ? '' : 's'}: ${fmt(po.reduce((a, r) => a + r.gamesPlayed, 0))} games, `
          + (goalie ? `${fmt(po.reduce((a, r) => a + (r.wins ?? 0), 0))} wins.` : `${fmt(po.reduce((a, r) => a + (r.points ?? 0), 0))} points.`)
        : `No ${poLeague} playoff games yet.`;
      const rows = shown.map((x) => ({
        cells: [`S${x.season}`, chip(x), LEAGUE_NAMES[x.league], x.team, fmt(x.gp), goalie ? fmt(x.wins) : fmt(x.points)],
      }));
      honorsBody.replaceChildren(
        rows.length
          ? table(['Season', 'Honor', 'League', 'Team', 'Playoff GP', goalie ? 'Wins' : 'Points'], rows, { cls: 'honors' })
          : h('p', { class: 'muted' }, leagueFilter === 'all' ? 'No championships, finals or medals yet.' : `No ${leagueFilter} championships, finals or medals yet.`),
        h('p', { class: 'small muted' }, `${poTotals} Challenge Cup (SHL) and Four Star Cup (SMJHL) wins and finals, and IIHF and World Juniors medals. `
          + 'Counted when the player appeared in the playoffs for that team. Individual awards (MVP and others) aren\'t available from the league API.'),
      );
    };
    renderHonorsCard();
  }).catch((err) => honorsBody.replaceChildren(h('p', { class: 'error' }, `Could not load championships (${err.message}).`)));

  const model = buildStatModel(data.shl, scfg, currentSeason);
  const career = ids.SHL != null ? data.shl.get(ids.SHL) : null;
  const shlRegular = lines.regular.filter((r) => r.lg === 'SHL');
  // Ranks don't depend on the TPE scenario: compute once. The player's own totals come
  // from the live stat lines; everyone else's from the daily history file.
  const totals = careerTotals(data.shlData);
  const board = goalie ? totals.goalies : totals.skaters;
  const liveTotals = (rows) => {
    const t = { gp: 0 };
    for (const r of rows) {
      t.gp += r.gamesPlayed;
      if (goalie) { t.w = (t.w ?? 0) + r.wins; t.so = (t.so ?? 0) + (r.shutouts ?? 0); }
      else { t.g = (t.g ?? 0) + r.goals; t.a = (t.a ?? 0) + r.assists; t.p = (t.p ?? 0) + r.points; }
    }
    return t;
  };
  const isRetired = careerStatus === 'retired'; // 'final' = retirement announced, still playing
  const rankNames = data.shlData.names;
  const allTimeRanks = (() => {
    const live = liveTotals(shlRegular);
    return Object.fromEntries(statsFor(goalie).map((st) => [st, rankFor(board, st, ids.SHL, live[st] ?? 0, { names: rankNames })]));
  })();
  // Every franchise the player has SHL games for (most games first); the dropdown picks one.
  const own = ids.SHL != null ? board.get(ids.SHL) : null;
  const franchiseOptions = own ? [...own.byTid.entries()].sort((a, b) => b[1].gp - a[1].gp).map(([tid, t]) => ({ tid, gp: t.gp })) : [];
  // Active and final-season players default to their current team (the portal keeps a team
  // for retired players too, so retired players default to the franchise they played most for).
  let selectedTid = !isRetired && player.currentLeague === 'SHL' ? player.currentTeamID : franchiseOptions[0]?.tid ?? null;
  if (selectedTid != null && !franchiseOptions.some((o) => o.tid === selectedTid)) franchiseOptions.unshift({ tid: selectedTid, gp: 0 });
  const histRows = (goalie ? data.shlData.goalies : data.shlData.skaters).filter((r) => r[0] === ids.SHL);
  const tidCol = (goalie ? data.shlData.goalieFields : data.shlData.skaterFields).indexOf('tid');
  const tidBySeason = new Map(histRows.map((r) => [r[1], r[tidCol]]));
  const franchiseName = (tid) => data.shlData.franchises?.[tid]?.name ?? `Team ${tid}`;
  function franchiseRanks(tid) {
    if (tid == null) return null;
    const fr = data.shlData.franchises?.[tid];
    // Live lines for this franchise: match each season's team via the history file.
    const lines = shlRegular.filter((r) => (tidBySeason.get(r.season) ?? (r.team === fr?.abbr ? tid : null)) === tid);
    const live = liveTotals(lines);
    return Object.fromEntries(statsFor(goalie).map((st) => [st, rankFor(board, st, ids.SHL, live[st] ?? 0, { tid, names: rankNames })]));
  }
  let lastScenario = null;

  let chartPoints = [];
  let chartOpts = {};

  function update(scenario) {
    lastScenario = scenario;
    // Games per season: median share of a full season over the last 3 completed SHL seasons.
    const done = shlRegular.filter((r) => r.season < currentSeason).slice(-3);
    const share = done.length
      ? Math.min(1, median(done.map((r) => r.gamesPlayed / scfg.seasonGames)))
      : scfg.defaultGpShare[goalie ? 'goalie' : 'skater'];
    const games = Math.round(share * scfg.seasonGames);

    const lastDone = career?.rows.filter((r) => r.qualified && r.season < currentSeason).at(-1);
    const prev = lastDone ? lastDone.raw[formStat(group)] : null;

    const onShl = player.currentLeague === 'SHL';
    const debut = onShl ? currentSeason : Math.max(player.draftSeason + scfg.assumedShlDebutCareerYear - 1, currentSeason + 1);
    const current = shlRegular.find((r) => r.season === currentSeason);
    const seasons = [];
    for (const row of scenario.rows) {
      if (row.season < debut || row.kind === 'actual') continue;
      if (row.season === currentSeason) {
        const left = Math.max(0, games - (current?.gamesPlayed ?? 0));
        if (left > 0) seasons.push({ season: row.season, tpe: row.tpe, games: left, partial: true });
      } else {
        seasons.push({ season: row.season, tpe: row.tpe, games });
      }
    }
    const projected = projectStatSeasons(model, group, seasons, prev, scfg);
    const metric = goalie ? 'w' : 'p';
    const metricName = goalie ? 'Wins' : 'Points';
    const actualOf = (r) => (goalie ? r.wins : r.points);
    const have = liveTotals(shlRegular);

    if (isRetired) {
      projNote.textContent = 'Retired player: no projection.';
    } else projNote.textContent = `${careerStatus === 'final' ? `Final season: projected only to the end of S${currentSeason}. ` : ''}Following the ${scenarioName(scenario)} TPE scenario (change it on the TPE projection tab). `
      + `${games} games per season assumed${done.length ? ' from recent seasons' : ''}`
      + `${onShl ? '' : `; SHL debut assumed in S${debut} (after 4 SMJHL seasons)`}.`
      + (prev != null ? ` The next ${scfg.formSeasons === 1 ? 'season also matches' : 'two seasons also match'} on last season's form, which then fades out by half each season.` : '');

    // Chart: actual SHL seasons, the current season (to date + rest), then projections.
    chartPoints = [];
    for (const r of shlRegular) {
      if (r.season >= currentSeason) continue;
      chartPoints.push({ season: r.season, tpe: actualOf(r), kind: 'actual', gp: r.gamesPlayed });
    }
    for (const p of projected) {
      const base = p.partial && current ? actualOf(current) : 0;
      const t = p.totals[metric];
      chartPoints.push({
        season: p.season, kind: p.partial ? 'current' : 'projected',
        tpe: base + t.p50, low: base + t.p10, high: base + t.p90, gp: p.games + (p.partial ? current?.gamesPlayed ?? 0 : 0), proj: p,
      });
    }
    if (current && !projected.some((p) => p.partial)) {
      chartPoints.push({ season: currentSeason, tpe: actualOf(current), kind: 'current', gp: current.gamesPlayed });
      chartPoints.sort((a, b) => a.season - b.season);
    }
    const lastActual = chartPoints.filter((p) => p.kind === 'actual').at(-1);
    if (lastActual) { lastActual.low = lastActual.tpe; lastActual.high = lastActual.tpe; }
    const peak = chartPoints.reduce((b, p) => (!b || p.tpe > b.tpe ? p : b), null);
    chartOpts = {
      ariaLabel: `${player.name} ${metricName.toLowerCase()} by SHL season, actual and projected. Table below.`,
      regressionStart: scenario.regressionStartSeason,
      peak: peak ? { season: peak.season, tpe: peak.tpe } : null,
      peakLabel: (p) => `Best ${fmt(p.tpe)} ${metricName.toLowerCase()} · S${p.season}`,
      describe: (p) => {
        const out = [[fmt(p.tpe), metricName.toLowerCase()]];
        if (p.kind !== 'actual' && p.low != null) out.push([`${fmt(p.low)}–${fmt(p.high)}`, 'likely range']);
        if (p.gp != null) out.push([fmt(p.gp), 'games']);
        return out;
      },
    };

    // Projection table
    const range = (q, f = fmt) => (q.p50 == null ? '–' : `${f(q.p50)}  (${f(q.p10)}–${f(q.p90)})`);
    const rows = projected.map((p) => {
      const t = p.totals; const r = p.rates.stats;
      const label = p.partial ? `S${p.season} rest` : `S${p.season}`;
      const cells = goalie
        ? [label, fmt(p.tpe), fmt(p.games), range(t.w), range(r.svpct, sv), range(r.gaa, (v) => dec(v, 2))]
        : [label, fmt(p.tpe), fmt(p.games), range(t.g), range(t.a), range(t.p), range(t.shots), range(r.toi, (v) => dec(v, 1))];
      return { cells };
    });
    projTable.replaceChildren(
      rows.length
        ? table(goalie
          ? ['Season', 'TPE', 'GP', 'Wins', 'SV%', 'GAA']
          : ['Season', 'TPE', 'GP', 'Goals', 'Assists', 'Points', 'Shots', 'TOI/GP'], rows)
        : h('p', { class: 'muted' }, 'No future seasons to project.'),
      h('p', { class: 'small muted' }, goalie
        ? 'Typical value with the likely range (10th–90th percentile) in brackets. Save % is barely predictable from TPE; wins depend heavily on the team.'
        : 'Typical value with the likely range (10th–90th percentile) in brackets. Hits, blocks, penalty minutes and +/- are not projected: they depend on build and role, not TPE. Ice time is less reliable.'),
    );

    // Career totals, next milestones and ranks (SHL regular season)
    const sumQ = (q) => projected.reduce((s, p) => s + (p.totals[metric]?.[q] ?? 0), 0);
    const lastSeason = projected.at(-1)?.season ?? null;
    const ranks = { allTime: allTimeRanks, franchise: franchiseRanks(selectedTid) };
    careerLine.replaceChildren(
      h('strong', {}, `${fmt(have[metric])} SHL ${metricName.toLowerCase()}`), ` in ${fmt(have.gp)} games so far.`,
      projected.length
        ? ` Projected career total through S${lastSeason}: about ${fmt(have[metric] + sumQ('p50'))} (${fmt(have[metric] + sumQ('p10'))}–${fmt(have[metric] + sumQ('p90'))}), if every season is played.`
        : '',
    );
    const rankCell = (r, leaderText) => {
      if (!r || !r.of) return '–';
      const main = h('div', {}, `#${fmt(r.rank)} of ${fmt(r.of)}`);
      const n = r.next[0];
      const sub = h('div', { class: 'small muted' }, n
        ? `${fmt(n.toPass)} to pass ${n.name}${n.tiedWith ? ` and ${fmt(n.tiedWith)} other${n.tiedWith === 1 ? '' : 's'}` : ''} (#${fmt(n.rank)})`
        : leaderText);
      return h('div', {}, main, sub);
    };
    const msRows = statsFor(goalie).map((stat) => {
      const value = have[stat] ?? 0;
      const nm = nextMilestone(value, scfg.milestones[goalie ? 'goalie' : 'skater'][stat] ?? []);
      // Only these stats have projected season totals; others (e.g. shutouts) get no forecast.
      const projectable = goalie ? ['w', 'gp'] : ['p', 'g', 'a', 'gp'];
      // Forecast the milestone actually shown (it can lie past the configured list, e.g. 1,250).
      const when = nm && projectable.includes(stat) && milestoneTimeline(have, projected, { [stat]: [nm.mark] })[0];
      const forecast = () => {
        if (!projected.length) return isRetired ? 'retired' : 'no projection';
        if (!when) return 'not projected';
        if (when.likely) return `likely S${when.likely}${when.earliest && when.earliest !== when.likely ? ` (earliest S${when.earliest})` : ''}`;
        return `not by S${lastSeason} at this pace`;
      };
      const nextCell = nm
        ? h('div', {}, h('div', {}, `${fmt(nm.mark)} · ${fmt(nm.more)} more`), h('div', { class: 'small muted' }, forecast()))
        : '–';
      return {
        cells: [
          STAT_LABELS[stat],
          fmt(value),
          nextCell,
          rankCell(ranks.allTime[stat], 'All-time leader'),
          rankCell(ranks.franchise?.[stat], 'Franchise leader'),
        ],
      };
    });
    // Franchise picker: every franchise the player has SHL games for.
    let picker = null;
    if (franchiseOptions.length > 1) {
      const select = h('select', { id: 'franchise-pick', 'aria-label': 'Franchise for franchise ranks' },
        franchiseOptions.map((o) => {
          const opt = h('option', { value: String(o.tid) },
            `${franchiseName(o.tid)}${o.gp ? ` · ${fmt(o.gp)} GP` : ''}${!isRetired && o.tid === player.currentTeamID ? ' (current)' : ''}`);
          if (o.tid === selectedTid) opt.selected = true;
          return opt;
        }));
      select.addEventListener('change', (e) => { selectedTid = Number(e.target.value); update(lastScenario); });
      picker = h('label', { class: 'season-pick', style: { marginBottom: '8px' } }, 'Franchise ranks for', select);
    }
    milestones.replaceChildren(
      ...(picker ? [picker] : []),
      table(['', 'Career', 'Next milestone', 'All-time SHL', selectedTid != null ? franchiseName(selectedTid) : 'Franchise'], msRows, { cls: 'ranks' }),
      h('p', { class: 'small muted' },
        `Regular season only. Ranks compare against every SHL player since S1 using the daily history file (${new Date(data.shlData.generated).toLocaleDateString()}); `
        + 'franchise ranks count only games with that franchise and follow it through relocations and renames.'),
    );

    const bt = scfg.backtest;
    footnote.textContent = `Method: for each future season, the ${scfg.neighbors} SHL seasons from S${model.from}–S${model.to} by ${group === 'G' ? 'goalies' : group === 'D' ? 'defensemen' : 'forwards'} `
      + `with the closest TPE (and, for the next seasons, the closest form) set the typical value and likely range. `
      + (goalie
        ? `Back-test ${bt.seasons}: real save % landed inside the likely range ${Math.round(bt.svpctCoverage * 100)}% of the time, but TPE explains little of it; wins are less reliable still. `
        : `Back-test ${bt.seasons}: real points landed inside the likely range ${Math.round(bt.pointsCoverage[group] * 100)}% of the time `
          + `(typical miss ${bt.pointsMedianMissPer66[group]} points per 66 games). `)
      + 'Career ranges add up season ranges, so they are wider than the true career uncertainty.';
  }

  function draw() {
    if (chartPoints.length) renderTpeChart(chartWrap, chartPoints, chartOpts);
    else chartWrap.replaceChildren();
  }

  return { update, draw };
}
