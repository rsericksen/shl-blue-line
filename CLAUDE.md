# Blue Line (shl-blue-line)

Static site of Simulation Hockey League (SHL) tools, served by GitHub Pages from the
repo root. No build step, no server, no database. Full multi-repo plan from the planning
chat: `docs/handoff-plan.md` (don't redo the idea phase; build order is in there).

## Layout
- `index.html` + `js/search.js`: name search over `data/search-index.json`.
- `player.html` + `js/player-page.js`: player page. Name + key-numbers strip on top, then
  tabs (`js/tabs.js`, hash-linked: `#outlook` default, `#projection`; last tab remembered).
  Charts draw only when their tab is visible (hidden panels have no width). New tools =
  new tab: add a button + panel in player.html and a case in `onShow`.
- `js/projection.js`: pure projection model (no I/O). Shared by browser and Node.
- `js/api.js`: SHL API calls. `js/player-data.js`: gathers one player's model input.
- `js/chart.js`: shared SVG line chart (use for every TPE-style chart so pages match).
- `config/rules.json`: league rules (regression table, thresholds, scenarios). Rules live
  here, never in code. `verified: false` shows a warning on the page until confirmed.
- `scripts/project.mjs`: CLI, `node scripts/project.mjs <pid> [--rate N]`.
- `scripts/build-search-index.mjs`: rebuilds `data/search-index.json` (daily Action).
- `js/comps.js`: comp engine (percentiles, outcomes, nearest careers/seasons, probabilities).
  `js/outlook.js` renders the "Career outlook" card. Settings: `config/comps.json`.
- `scripts/build-shl-history.mjs` -> `data/shl-history.json` (all SHL player-seasons, S1+;
  incremental, refetches only the current season). Daily Action.
- `scripts/build-nhl-history.mjs` -> `data/nhl-history.json` (NHL 2005-06 to last completed
  season + debut years). Action runs it July 15 or on manual dispatch with `nhl: true`.
- `scripts/comps.mjs <pid>`: CLI comps report. `scripts/lib/http.mjs`: paced fetch + `.cache/`.
- Stats tab: `js/stats-tab.js` (history from live per-player stats endpoints, projections,
  milestones), model `js/stat-model.js`, settings `config/stats.json`. Back-test:
  `node scripts/eval-stat-model.mjs 88 90` (points ~81% inside p10-p90; +/- dropped at ~68%).
- Header badges: position + archetype (`js/archetype.js`, `config/archetypes.json`): closest
  role profile by SHAPE of last 3 seasons' per-game percentiles (level weighted 0.35).
- `css/site.css`: tokens for light/dark (dataviz-skill palette). Text uses text tokens.

## Publishing
- Pages source is GitHub Actions (`.github/workflows/deploy.yml`), not the branch.
  Every push to main: `npm test` (gate) -> `scripts/build-site.mjs _site` -> deploy.
- build-site copies index/player HTML, css, js, config, data into `_site/` and stamps
  `?v=<sha>` on scripts, stylesheets, relative imports and `config/`/`data/` JSON paths
  (Pages caches files 10 min; without it browsers mixed old JS with new HTML -> blank tabs).
  Write new fetches/imports as plain literals ('data/x.json', './x.js') so they get stamped.
- refresh-data.yml calls deploy.yml after committing data (bot pushes don't trigger push
  workflows).

## Commands
- `npm test` (node:test, no dependencies)
- `npm run serve` then http://localhost:8000 (`scripts/serve.mjs`, sends no-store so the
  browser never mixes stale cached modules with new ones; python http.server did)
- `npm run build:index`

## SHL API facts (verified 2026-11-28)
- CORS: portal and index both send `Access-Control-Allow-Origin: *`. Browser can call live.
- `portal /api/v1/player?pid=N` -> one-element array. `portal /api/v1/player` (no pid) ->
  ALL players (~2.6k, 3.4 MB) incl. `indexRecords`; this is the pid <-> index ID mapping.
- `indexRecords`: leagueID 0 SHL, 1 SMJHL, 2 IIHF, 3 WJC. pid and index IDs differ.
- `index /api/v1/players/ratings/{indexID}?league=0` -> one player's ratings, all seasons.
  `players/ratings?league=0&season=N` -> all players for a season.
- Ratings history starts at S53 ("no player ratings before S52"; S52 also 400). Per-player
  history can contain junk rows before S53 (e.g. 3981 TPE); filter them out.
- `index /api/v1/teams?league=N` -> teams with current `season` and standings stats.
- `index /api/v2/player/playerSearch?league=0` -> [{PlayerID (index ID), Name}] only.
- `index /api/v1/players/stats?league=0&season=N&type=regular` and `goalies/stats` exist
  back to S1 (one row per player-season). `goalies/ratings?league=0&season=N` has goalie TPE.
- NHL: `api.nhle.com/stats/rest/en/{skater|goalie}/{summary|realtime|bios}` with
  `cayenneExp=seasonId=YYYYYYYY and gameTypeId=2`; pages are capped at 100 rows (`start=`);
  `bios` gives `firstSeasonForGameType`. Undocumented; no logos/photos; keep requests paced.
- Python on this Mac lacks SSL certs (urllib fails); use Node fetch or curl.

## Modeling notes
- SMJHL applied TPE is capped at 425 (3rd/4th junior seasons), so junior index history
  does not show earning. Don't use it for earn rates.
- Earn rate: mean of last 3 completed SHL season gains with regression added back if >= 2
  exist, else career average `(totalTPE - 155) / seasons elapsed`, where elapsed = max(
  season-based, days since portal creationDate / 64). The career average is blended with
  the league-typical 150/season (weight 1 season). All scenario rates capped at 250.
  Bug this fixed: pid 2903 (created weeks earlier) projected 474/season and a 4K peak.
- Measured 2026-11-28: new draft class every ~64 days; regression-adjusted season gains
  median 150, p90 ~210-220, p99 ~250-300 in normal years; record peak TPE 2,642 (S53+).
  Page warns if a projected peak beats the record. Sweep of all 1,062 active players: none do.
- Model order: regression on previous end-of-season total, then add a season of earning.
  Career season = season - draftSeason + 1; regression from career season 10.
- Spot check: S79 draftees match the 10/12/15% steps with ~190-200 TPE/season earning.
- Regression table + 155 auto-retire rule are from 2021/S69 announcements: UNVERIFIED.

## Comps notes
- Percentiles within (league, season, group F/D/G) among players with >= 25% of max GP.
- Outcomes from second-best season production percentile (pts/GP; goalies sv%):
  Star >= 90, Solid >= 70, Average >= 40; short career < 4 SHL seasons / < 200 NHL GP.
  Picked from real distributions (2026-11-28); ~30% of SHL careers last 1-3 seasons.
- SHL comps/probabilities only use careers starting S53+ (have TPE). Probabilities = outcome
  shares among 30 nearest completed careers at each SHL year.
- Not done yet: PNG export of the card, percentile tiles, distribution view, SMJHL-stage comps.

## Test player
Owner's player: Jagger Eriksson, portal pid 2435, SHL index 6266, SMJHL index 3348
(RW, drafted S87, SFP). Others used: pid 1648 (veteran in regression), pid 1 (retired), 2422 (goalie),
2275 (defense with a missed season).
