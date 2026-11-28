# Blue Line (shl-blue-line)

Static site of Simulation Hockey League (SHL) tools, served by GitHub Pages from the
repo root. No build step, no server, no database. Full multi-repo plan from the planning
chat: `docs/handoff-plan.md` (don't redo the idea phase; build order is in there).

## Layout
- `index.html` + `js/search.js`: name search over `data/search-index.json`.
- `player.html` + `js/player-page.js`: player page, TPE projection chart + table.
- `js/projection.js`: pure projection model (no I/O). Shared by browser and Node.
- `js/api.js`: SHL API calls. `js/player-data.js`: gathers one player's model input.
- `js/chart.js`: shared SVG line chart (use for every TPE-style chart so pages match).
- `config/rules.json`: league rules (regression table, thresholds, scenarios). Rules live
  here, never in code. `verified: false` shows a warning on the page until confirmed.
- `scripts/project.mjs`: CLI, `node scripts/project.mjs <pid> [--rate N]`.
- `scripts/build-search-index.mjs`: rebuilds `data/search-index.json` (daily Action).
- `css/site.css`: tokens for light/dark (dataviz-skill palette). Text uses text tokens.

## Commands
- `npm test` (node:test, no dependencies)
- `npm run serve` then http://localhost:8000 (module scripts need http, not file://)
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
- Python on this Mac lacks SSL certs (urllib fails); use Node fetch or curl.

## Modeling notes
- SMJHL applied TPE is capped at 425 (3rd/4th junior seasons), so junior index history
  does not show earning. Don't use it for earn rates.
- Earn rate: mean of last 3 completed SHL season gains with regression added back if >= 2
  exist, else career average `(totalTPE - 155) / seasons since first index record`.
- Model order: regression on previous end-of-season total, then add a season of earning.
  Career season = season - draftSeason + 1; regression from career season 10.
- Spot check: S79 draftees match the 10/12/15% steps with ~190-200 TPE/season earning.
- Regression table + 155 auto-retire rule are from 2021/S69 announcements: UNVERIFIED.

## Test player
Owner's player: Jagger Eriksson, portal pid 2435, SHL index 6266, SMJHL index 3348
(RW, drafted S87, SFP). Others used: pid 1648 (veteran in regression), pid 1 (retired).
