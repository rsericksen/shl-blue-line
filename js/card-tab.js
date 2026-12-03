// "Card" tab: build a shareable PNG card for the player, choosing size, theme and sections,
// with a live preview, Download PNG, Copy image and Copy link.
import { recentProfile } from './archetype.js';
import { CUP_NAMES, LEAGUE_NAMES, MEDALS, groupHonors, groupLabel } from './awards.js';
import { DEFAULT_SECTIONS, FORMATS, SECTIONS } from './card-layout.js';
import { drawCard } from './card-draw.js';
import { LEAGUES, fetchTeams } from './api.js';
import { careerTeams, pickCardTeam, prospectTeams } from './card-teams.js';
import { loadPlayerHonors } from './honors.js';
import { careerTotals, nextMilestone, rankFor } from './milestones.js';
import { loadData, loadProspectData } from './outlook.js';

const fmt = (n) => Math.round(n).toLocaleString('en-US');
const ord = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`; };
const STORE = 'blue-line:card';

function h(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  for (const c of children.flat()) if (c != null) node.append(c);
  return node;
}

/**
 * Everything the card shows, from what the player page has already computed (so the card
 * always matches the page). page: { player, team, careerStatus, input, rules, sel, outlook, archetype }.
 */
export async function gatherCardData(page) {
  const { player, team, careerStatus, input, sel, outlook, archetype } = page;
  const [d, honorsResult, archCfg, statsCfg] = await Promise.all([
    loadData(),
    loadPlayerHonors(player).catch(() => ({ honors: [] })),
    fetch('config/archetypes.json').then((r) => r.json()),
    fetch('config/stats.json').then((r) => r.json()),
  ]);
  const cur = input.currentSeason;
  // Retired players pick which of their teams colors the card (active players: current team).
  const retiredEarly = careerStatus === 'retired';
  const shlIdEarly = (player.indexRecords ?? []).find((r) => r.leagueID === 0)?.indexID ?? null;
  const careerEarly = shlIdEarly != null ? d.shl.get(shlIdEarly) : null;
  const teamHistory = () => fetch('data/team-history.json').then((r) => r.json()).catch(() => ({ fields: [], rows: [], franchises: {} }));
  // SMJHL players (owner 2026-12-02): their junior team's colors or their SHL rights team's.
  const junior = player.currentLeague === 'SMJHL' && careerStatus !== 'retired';
  let teamChoices = [];
  let jr = null, smjhlTeam = null, rightsTeam = null;
  if (retiredEarly && careerEarly) {
    teamChoices = careerTeams(careerEarly.rows.map((r) => ({ season: r.season, tid: r.tid, gp: r.gp })), await teamHistory());
  } else if (junior) {
    const [jd, jrTeams, th] = await Promise.all([
      loadProspectData().catch(() => null),
      fetchTeams(LEAGUES.SMJHL, { timeoutMs: 20000 }).catch(() => []), // colors only: the card still builds without them
      teamHistory(),
    ]);
    smjhlTeam = jrTeams.find((t) => t.id === player.currentTeamID) ?? null;
    teamChoices = prospectTeams(smjhlTeam, player.shlRightsTeamID, th.franchises);
    rightsTeam = teamChoices.find((t) => t.key === 'rights') ?? null;
    const jrId = outlook?.card?.jrId ?? (player.indexRecords ?? []).find((r) => r.leagueID === 1)?.indexID;
    const jrCareer = jd && jrId != null ? jd.jr.get(jrId) ?? null : null;
    if (jd) jr = { career: jrCareer, data: jd.jrData };
  }
  const goalie = /goal/i.test(player.position);
  const shlId = (player.indexRecords ?? []).find((r) => r.leagueID === 0)?.indexID ?? null;
  const career = shlId != null ? d.shl.get(shlId) : null;
  const L = outlook?.labels ?? {};
  const s = outlook?.summary;
  const retired = careerStatus === 'retired';

  // Header badges: archetype, outcome, final season, then trophies and medals.
  const groups = groupHonors(honorsResult.honors ?? []);
  const badges = [];
  if (archetype && archetype.id !== 'prospect') badges.push({ text: archetype.name, style: 'plain' });
  if (s?.outcome) badges.push({ text: s.status === 'final' ? `Career: ${L[s.outcome]}` : `Projected ${L[s.outcome]}`, style: 'outcome', outcome: s.outcome });
  if (careerStatus === 'final') badges.push({ text: `Final season · S${cur}`, style: 'final' });
  for (const g of groups) badges.push(g.kind === 'cup' ? { text: groupLabel(g), style: 'cup' } : { text: groupLabel(g), style: 'medal', medal: MEDALS[g.place] });

  // Key numbers, matching the player page strip.
  const peak = sel?.peak;
  const keys = retired
    ? [
      { label: 'Final TPE', value: fmt(player.totalTPE) },
      { label: 'Peak TPE', value: peak ? fmt(peak.tpe) : '–', sub: peak ? `S${peak.season}` : '' },
      { label: 'Drafted', value: `S${player.draftSeason}` },
      { label: 'SHL seasons', value: career ? String(career.rows.length) : '–' },
    ]
    : [
      { label: 'Total TPE', value: fmt(player.totalTPE), sub: `${fmt(player.appliedTPE)} applied` },
      peak?.kind === 'actual'
        ? { label: 'Peak (reached)', value: fmt(peak.tpe), sub: `S${peak.season}` }
        : { label: 'Projected peak', value: peak ? fmt(peak.tpe) : '–', sub: peak ? `S${peak.season}` : '' },
      careerStatus === 'final'
        ? { label: 'Final season', value: `S${cur}`, sub: 'retirement announced' }
        : junior
          ? juniorDebutKey(outlook?.card?.debut, player, cur)
          : { label: 'Regression starts', value: sel ? `S${sel.regressionStartSeason}` : '–', sub: '' },
      { label: 'Drafted', value: `S${player.draftSeason}`, sub: `career year ${cur - player.draftSeason + 1}` },
    ];

  // Percentile tiles from the archetype's recent profile.
  // SMJHL players: their junior seasons, ranked within the SMJHL.
  const tileCareer = junior ? jr?.career : career;
  const prof = tileCareer ? recentProfile(tileCareer, archCfg.recentSeasons) : null;
  const order = Object.keys(goalie ? archCfg.weights.goalie : archCfg.weights.skater);
  const tiles = {
    seasons: prof?.seasons.length ? `S${prof.seasons[0]}${prof.seasons.length > 1 ? `–S${prof.seasons.at(-1)}` : ''}` : '',
    // Short labels so tiles never truncate.
    unit: junior ? 'SMJHL' : '',
    empty: junior ? 'Appears after an SMJHL season' : 'Appears after an SHL season',
    items: prof ? order.filter((k) => prof.profile[k] != null).map((k) => ({ label: ({ pim: 'PIM', pm: '+/-', toi: 'Ice time', gpShare: 'Workload', gaa: 'Low GAA', svpct: 'Save %', wpg: 'Wins' })[k] ?? archCfg.traitLabels[k] ?? k, pct: prof.profile[k] })) : [],
  };

  // Career totals with all-time rank and the next milestone.
  // SMJHL players: junior totals and all-time SMJHL ranks (no milestone line: those marks are SHL ones).
  const totalsData = junior ? jr?.data : d.shlData;
  const totalsId = junior ? jr?.career?.id : shlId;
  const totals = totalsData ? careerTotals(totalsData) : { goalies: new Map(), skaters: new Map() };
  const board = goalie ? totals.goalies : totals.skaters;
  const mine = totalsId != null ? board.get(totalsId)?.total : null;
  const careerItems = [];
  let careerNote = '';
  if (mine) {
    const stats = goalie ? [['w', 'Wins'], ['so', 'Shutouts'], ['gp', 'Games']] : [['p', 'Points'], ['g', 'Goals'], ['a', 'Assists'], ['gp', 'Games']];
    for (const [k, label] of stats) {
      const r = rankFor(board, k, totalsId, mine[k] ?? 0, { names: totalsData.names });
      careerItems.push({ label, value: fmt(mine[k] ?? 0), sub: `${ord(r.rank)} ${junior ? 'SMJHL' : 'all-time'}` });
    }
    const main = goalie ? 'w' : 'p';
    const nm = nextMilestone(mine[main] ?? 0, statsCfg.milestones[goalie ? 'goalie' : 'skater'][main]);
    if (nm && !retired && !junior) careerNote = `${fmt(nm.more)} more ${goalie ? 'wins' : 'points'} to ${fmt(nm.mark)}`;
  }

  const c = outlook?.card;
  return {
    name: player.name,
    meta: (junior
      ? [player.position, smjhlTeam ? `${smjhlTeam.name} (SMJHL)` : 'SMJHL', rightsTeam ? `${rightsTeam.name} rights` : null, `S${cur}`]
      : [player.position, team?.name ?? (player.currentLeague || ''), retired ? 'Retired' : `S${cur}`]).filter(Boolean).join(' · '),
    position: player.position,
    teamChoices,
    retired,
    teamColors: team?.colors ?? null,
    badges,
    keys,
    production: { title: c?.prodName ?? 'Production percentile', unit: c?.unit ?? 'SHL', bars: c?.bars ?? [] },
    tpe: {
      title: retired ? 'TPE by season' : `TPE path · ${({ conservative: 'conservative', optimistic: 'optimistic', custom: 'custom' })[sel?.name] ?? 'average'} projection`,
      // A window around now (recent history, next several seasons) that always includes the peak.
      rows: (sel?.rows ?? []).filter((r) => retired || (r.season >= Math.min(cur - 6, peak?.season ?? cur) && r.season <= cur + 8)).slice(0, 16).map((r) => ({ season: r.season, tpe: r.tpe, kind: r.kind })),
      regressionStart: sel?.regressionStartSeason,
      peak: peak ? { season: peak.season, tpe: peak.tpe } : null,
    },
    tiles,
    comps: { stage: c?.stage ?? 0, unit: c?.unit ?? 'SHL', titles: c?.compTitles ?? ['SHL', 'NHL'], shl: c?.shlComps ?? [], nhl: c?.nhlComps ?? [], playsLike: c?.playsLike?.[0] ?? null, playsLikeLabel: c?.playsLikeLabel ?? 'This season plays like' },
    honors: groups.map((g) => ({ label: groupLabel(g), kind: g.kind, league: g.league, medal: MEDALS[g.place] })),
    honorsNote: groups.length ? `${Object.values(CUP_NAMES).join(' (SHL), ')} (SMJHL); ${LEAGUE_NAMES[2]} and WJC medals` : '',
    career: { items: careerItems, note: careerNote, title: junior ? 'SMJHL career' : 'SHL career', empty: junior ? 'No SMJHL games yet' : 'No SHL games yet' },
    siteUrl: `${location.host}${location.pathname.replace(/[^/]*$/, '')}`.replace(/\/$/, ''),
    footnote: `Data through S${cur} · comps are similar profiles, not a forecast`,
  };
}

/** Key number for an SMJHL player in place of "Regression starts": the expected SHL debut. */
function juniorDebutKey(debut, player, cur) {
  const season = debut?.season ?? Math.max(player.draftSeason + 3, cur + 1);
  return { label: 'Expected SHL debut', value: `S${season}`, sub: debut?.tpe ? `~${fmt(debut.tpe)} TPE` : '' };
}

/** Build the card maker in `root`. getPage() returns the latest page state (see gatherCardData). */
export async function createCardTab(root, getPage) {
  let prefs = { format: 'wide', theme: 'light', sections: null };
  try { prefs = { ...prefs, ...JSON.parse(localStorage.getItem(STORE) ?? '{}') }; } catch { /* storage blocked */ }
  if (!FORMATS[prefs.format]) prefs.format = 'wide';
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify(prefs)); } catch { /* storage blocked */ } };

  const canvas = h('canvas', { class: 'card-preview', role: 'img', 'aria-label': 'Card preview' });
  const status = h('p', { class: 'small muted', 'aria-live': 'polite' });
  const sizeSeg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Card size' });
  const themeSeg = h('div', { class: 'segmented', role: 'group', 'aria-label': 'Card theme' });
  const sectionBox = h('div', { class: 'section-picks', role: 'group', 'aria-label': 'Sections' });
  const teamSelect = h('select', { id: 'card-team' });
  const teamCtl = h('div', { class: 'wide-ctl', hidden: '' }, h('label', { class: 'ctl-label', for: 'card-team' }, 'Team colors from'), teamSelect);
  const download = h('button', { type: 'button', class: 'primary' }, 'Download PNG');
  const copyImg = h('button', { type: 'button' }, 'Copy image');
  const copyLink = h('button', { type: 'button' }, 'Copy link');
  // Phones: share the image straight to Discord, X, Messages... (Web Share with files).
  const canShareFiles = (() => {
    try { return !!navigator.canShare?.({ files: [new File([''], 'card.png', { type: 'image/png' })] }); } catch { return false; }
  })();
  const share = canShareFiles ? h('button', { type: 'button', class: 'primary' }, 'Share') : null;
  if (share) download.classList.remove('primary'); // one main action
  root.replaceChildren(
    h('section', { class: 'card' },
      h('h2', {}, 'Share card'),
      h('p', { class: 'small muted' }, 'Make an image of this player for Discord, the forum or X. Pick a size, a theme and what to show; the preview updates as you go.'),
      h('div', { class: 'card-controls' },
        h('div', {}, h('span', { class: 'ctl-label' }, 'Size'), sizeSeg),
        h('div', {}, h('span', { class: 'ctl-label' }, 'Theme'), themeSeg),
        teamCtl,
        h('div', { class: 'wide-ctl' }, h('span', { class: 'ctl-label' }, 'Sections'), sectionBox),
        h('div', { class: 'card-actions' }, share, download, copyImg, copyLink)),
      status,
      h('div', { class: 'card-preview-wrap' }, canvas)),
  );

  let data = null;
  const sections = () => (prefs.sections?.[prefs.format] ?? DEFAULT_SECTIONS[prefs.format]);
  function renderControls() {
    const seg = (el, opts, cur, onPick) => el.replaceChildren(...opts.map(([v, label, title]) => {
      const b = h('button', { type: 'button', 'aria-pressed': String(v === cur), title: title ?? '' }, label);
      b.addEventListener('click', () => { onPick(v); renderControls(); redraw(); });
      return b;
    }));
    seg(sizeSeg, Object.entries(FORMATS).map(([k, f]) => [k, f.label.split(' · ')[0], `${f.label} · ${f.note}`]), prefs.format, (v) => { prefs.format = v; save(); });
    seg(themeSeg, [['light', 'Light'], ['dark', 'Dark'], ['team', 'Team colors']], prefs.theme, (v) => { prefs.theme = v; save(); });
    const chosen = sections();
    const max = FORMATS[prefs.format].maxSections;
    sectionBox.replaceChildren(...SECTIONS.map((s) => {
      const on = chosen.includes(s.key);
      const id = `card-sec-${s.key}`;
      const box = h('input', { type: 'checkbox', id, ...(on ? { checked: '' } : {}), ...(!on && chosen.length >= max ? { disabled: '' } : {}) });
      box.addEventListener('change', () => {
        const next = box.checked ? [...chosen, s.key] : chosen.filter((k) => k !== s.key);
        // Keep the section order fixed (as listed), whatever order they were ticked in.
        prefs.sections = { ...(prefs.sections ?? {}), [prefs.format]: SECTIONS.map((x) => x.key).filter((k) => next.includes(k)) };
        save(); renderControls(); redraw();
      });
      return h('label', { for: id, class: `pick${on ? ' on' : ''}` }, box, s.label);
    }), h('span', { class: 'small muted' }, `Up to ${max} for this size.`));
  }

  let ready = null; // PNG of the current preview, made ahead so Share runs inside the tap
  function redraw() {
    if (!data) return;
    const L = drawCard(canvas, data, { format: prefs.format, theme: prefs.theme, sections: sections() });
    if (share) ready = toBlob().catch(() => null);
    canvas.style.aspectRatio = `${L.w} / ${L.h}`;
    status.textContent = `${FORMATS[prefs.format].label} · ${sections().length} section${sections().length === 1 ? '' : 's'}`;
  }

  const fileName = () => `${(data?.name ?? 'player').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-blue-line-card.png`;
  const toBlob = () => new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not create the image'))), 'image/png'));
  download.addEventListener('click', async () => {
    try {
      const url = URL.createObjectURL(await toBlob());
      const a = h('a', { href: url, download: fileName() });
      document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      status.textContent = `Saved ${fileName()}.`;
    } catch (err) { status.textContent = `Couldn't save the image (${err.message}).`; }
  });
  copyImg.addEventListener('click', async () => {
    try {
      // Pass a promise so Safari keeps the click as the user gesture.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': toBlob() })]);
      status.textContent = 'Image copied. Paste it into Discord, the forum or X.';
    } catch {
      status.textContent = "This browser won't copy images; use Download PNG instead.";
    }
  });
  share?.addEventListener('click', async () => {
    try {
      const blob = (await ready) ?? (await toBlob());
      await navigator.share({ files: [new File([blob], fileName(), { type: 'image/png' })], title: data?.name ?? 'Blue Line card' });
      status.textContent = 'Shared.';
    } catch (err) {
      if (err?.name !== 'AbortError') status.textContent = "Couldn't share from this browser; use Download PNG instead.";
    }
  });
  copyLink.addEventListener('click', async () => {
    // A retired or SMJHL player's team choice is part of the card: link straight to it.
    const url = location.href.replace(/#.*$/, '') + (data?.teamChoices?.length && cardTeamParam() ? '#card' : '');
    try { await navigator.clipboard.writeText(url); status.textContent = 'Link to this player copied.'; } catch { status.textContent = url; }
  });

  // Retired and SMJHL players: which team colors the card. The choice lives in the URL
  // (?cardTeam=), so a copied link reproduces the card; active SHL players ignore it.
  const cardTeamParam = () => new URLSearchParams(location.search).get('cardTeam');
  function applyTeam() {
    const choices = data?.teamChoices ?? [];
    teamCtl.hidden = !choices.length;
    if (!choices.length) return;
    const t = pickCardTeam(choices, cardTeamParam());
    data.teamColors = t.colors;
    if (data.retired) data.meta = [data.position, t.name, 'Retired'].filter(Boolean).join(' · ');
    teamSelect.replaceChildren(...choices.map((c) => h('option', { value: c.key, ...(c.key === t.key ? { selected: '' } : {}) },
      c.colors ? c.label : `${c.label} · no colors on file`)));
  }
  teamSelect.addEventListener('change', () => {
    const u = new URL(location.href);
    u.searchParams.set('cardTeam', teamSelect.value);
    history.replaceState(null, '', u);
    prefs.theme = 'team'; save();
    applyTeam(); renderControls(); redraw();
  });

  renderControls();
  status.textContent = 'Building the card…';
  try {
    data = await gatherCardData(getPage());
    applyTeam();
    redraw();
  } catch (err) {
    status.textContent = `Couldn't build the card (${err.message}).`;
  }
  return { refresh: async () => { data = await gatherCardData(getPage()); applyTeam(); redraw(); }, redraw };
}
