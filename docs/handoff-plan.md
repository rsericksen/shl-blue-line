# Project Notes (handoff from planning chat, 2026-11-28)

Owner: Pro subscriber, MacBook Pro, uses Claude Code in terminal. Interests: AYN Thor handheld, Simulation Hockey League (SHL). Wants real personal-use tools, built in stages, each in its OWN repo. Do NOT redo the idea phase; start from the plans below.

## Suggested names (owner liked these directions; confirm)
- Discord feed: `press-box` (alts: ticker-tape, zamboni-report)
- Site: `tpe-lab` (alt: `blue-line` if the site grows beyond TPE tools)
- Data repo: `shl-data`; Thor frontend: `thor-frontend`
- Check GitHub for name clashes before creating repos.

## Planned repos (suggested order)
1. `shl-data` - scheduled GitHub Action that fetches league data and commits JSON snapshots (shared source for the other repos). Later also builds the cached NHL comp dataset.
2. `press-box` - "What's new in the league" posts via a Discord WEBHOOK (no always-on bot). GitHub Action on a cron: fetch, diff against last snapshot, post changes, save new snapshot. Webhook URL in a GitHub secret. Needs "Manage Webhooks" on the server (or an admin creates it). Slash commands like `/player Name` would need a real hosted bot; skip at first.
3. `tpe-lab` - static site on GitHub Pages, one page/tab per tool. FIRST TASK: test whether SHL APIs allow browser (CORS) requests; if not, the site reads JSON committed by `shl-data`.
4. `thor-frontend` - lightweight native Android frontend for the AYN Thor (later, bigger project).

## Discord feed content (owner wants TPE movement limited to top 5 per post)
Build first: (1) TPE movement, top 5 up and top 5 down; (2) game results with three stars; (3) weekly power rankings + league leaders; (4) milestone alerts.
Later: hot streaks, standings movement/bubble teams, rating jumps, rookie race, trades/signings (team-code changes between snapshots), retirements, regression-week post (biggest drops, closest to retirement), on-this-day, matchup previews, record alerts, trivia.
Rules: one digest per day beats many pings; each feature toggled in a config file; check which of these the API really exposes (transactions, game results) before committing; be polite with request rates and check league rules on API use before posting publicly.

## SHL APIs (verified 2026-11-28)
- Docs page https://portal.simulationhockey.com/api is JS-rendered (unreadable by plain fetch).
- Portal player record: `GET https://portal.simulationhockey.com/api/v1/player?pid={pid}`
  - Returns a JSON ARRAY with one object. Fields include: `pid`, `name`, `position`, `totalTPE`, `appliedTPE`, `bankedTPE`, `draftSeason`, `currentTeamID`, `currentLeague`, `status`, `retirementDate`, `attributes` (30 ratings), `indexRecords` (array of `{leagueID, indexID, startSeason}`).
  - No season-by-season or TPE-transaction history in this record.
- Index ratings (per season): `GET https://index.simulationhockey.com/api/v1/players/ratings?league=0&season={n}` -> flat array, one record per player: `id` (INDEX id), `name`, `team`, `position`, all attributes, `appliedTPE`. No age, no banked TPE. League 0 = SHL.
- Index stats: `GET https://index.simulationhockey.com/api/v1/players/stats/{indexID}?league={league}&type=regular|playoffs`
- Also seen in a community R package: index `standings/playoffs`, `goalies/stats`, `players/stats` with `league`/`season`/`type` params, and a schedule endpoint (verify).
- Index teams: `GET https://index.simulationhockey.com/api/v1/teams/{team}?league={league}` (team = portal `currentTeamID`)
- IMPORTANT: portal `pid` and index `id`/`indexID` are DIFFERENT numbers. Translate via `indexRecords`.
- Banked TPE exists only as a current snapshot; past seasons only have applied TPE. Reference implementation of the portal/index calls: github.com/rsericksen/SHL-career-sig (`fetch_career.py`).
- Ratings history reportedly only goes back to about season 28 (per a forum post); check real coverage.
- The planning sandbox may not reach these hosts; test locally on the MacBook.

## Tool 1: TPE projection (first build)
Goal: given a portal player ID, project TPE season by season (finer granularity later), including regression. Show a season-by-season table and chart, projected PEAK TPE and the season it happens, REGRESSION START season, and retirement point.
1. Fetch portal record (total/banked/applied TPE, draftSeason).
2. Fetch applied-TPE history per season from the index ratings endpoint; derive earning rate (recent seasons).
3. Scenarios: conservative / average / optimistic / custom weekly or seasonal earn rate, with a what-if slider.
4. Project each season: add earned TPE, then apply that season's regression.
5. Optional granularity: weekly steady TPE vs lump sums (awards etc.).
Start as a Python CLI taking a portal player ID; keep the projection model in its own module with tests; later reuse the logic in the site. Put rules (regression table, thresholds) in config files, not code.

### Regression schedule (FROM A 2021 ANNOUNCEMENT - VERIFY IT IS STILL CURRENT)
Regression begins in the player's 10th season (draft season + 9). Percent of TPE lost per season of play:
10th: 10%, 11th: 12%, 12th: 15%, 13th: 15%, 14th: 15%, 15th: 18%, 16th: 20%, 17th: 22%, 18th: 22%, 19th-22nd: 25%, 23rd+: 30%.
Also seen: players dropping below 155 TPE after regression are auto-retired (S69 rule). One older rule said regression applies to total TPE including banked/unapplied TPE. Confirm current rules on the league site before trusting projections.

## Tool 2: Career projection from TPE + past stats
(The league's portal ALREADY has a build planner; do NOT build one.)
- Forecast per-season production (goals/assists/points; goalies: save %, GAA) from the projected TPE curve, trained on league history by position (join ratings and stats by index ID and season).
- Show ranges (e.g. 55-80 pts), not single numbers; sim results are noisy. Adjust for team/line role and each season's scoring environment.
- Career totals and milestone pace (e.g. 500 points, games played to retirement).
- Prefer simple, explainable models (per-position regression or nearest-neighbor comps) first.
- FIRST EXPERIMENT: download a few seasons of ratings + stats and check how well TPE predicts points before building any UI. Goalies and defensemen need separate treatment.

## Tool 3: Player comps (SHL history + real NHL) - the fun layer
- Side-by-side "draft/rookie comparison": the player's draft-year or rookie-season stats next to past players' equivalent seasons, then UPDATED comps based on newer stats and trends since then. Two labels: "currently plays like ___" and "projected to end up like ___" (peak outcome range of the comp group, not one name).
- Match on PERCENTILES within each league/era/position, not raw stats (scoring environments differ). Use many stats (per-game goals, assists, shots, hits, blocks, PIM, TOI, +/-); goalies: save %, GAA.
- Use past SHL players as comps for outcome prediction (best signal); NHL comps are the fun layer.
- NHL data: public but undocumented NHL stats API (api-web.nhle.com) - NOT verified from the sandbox. Do not call it live from the browser; a scheduled GitHub Action builds a compact static JSON of NHL player-seasons (position, per-game stats, percentiles) committed to the repo. Check terms of use; keep requests few and polite. No logos or player photos (licensing).
- Comp engine should return structured results (player, season, stats, similarity, outcome) so a shareable card can be rendered from them.
- Shareable image card (browser canvas export): player, top comps, similarity %, projected peak, outcome range; sized for forum/Discord/X; label as "most similar profiles", not a forecast.
- Build AFTER the projection tool; v1 can use current stats only, add projected match later.

## Card / visualization design notes
Design inspiration (reference only, do NOT copy branding, colors, fonts or exact layout; no photos or logos): two example cards the owner liked - a JFresh Hockey style player card (headline tile, info block, grid of color-coded percentile tiles, small percentile-over-seasons line charts, method footnote) and an Evolving Hockey style player page (overall/offense/defense percentile boxes, bar charts per skill area, TOI distribution curves). Owner should save the two screenshots in the `tpe-lab` repo (e.g. `design-refs/`) as private references.
Layout for the SHL card:
- Header: player name, team, position; info block: draft season, current season, projected peak season, regression start, estimated retirement.
- Headline tile: projected PEAK TPE percentile among same-position players (also show current TPE percentile).
- Tile grid (number printed in each tile, diverging color scale with neutral midpoint, never color alone): percentiles vs same position for attribute groups (shooting, passing, offensive read, defensive skills, physical, skating, mental) and for production stats (goals, assists, shots, hits, blocks; goalies: save %, GAA).
- Line charts: TPE percentile by season with projected seasons as a dashed line and regression start marked; second chart offense vs defense ratings over time.
- Comp panel: "plays like" and "projected to end up like" matches with similarity %, plus outcome range.
- Distribution view: where the player sits in the league for a chosen stat (density curve with marker).
- Footnote stating method and comparison group (e.g. "percentile among SHL forwards, 3-season weighted").
- Interactive on the site; an export button saves the card as a PNG for forum/Discord/X (browser canvas export).
- Use the `dataviz` skill when building charts/cards for consistent styling in light and dark mode.

## Prospect-comp card (Hockey Prospecting style) - SINGLE PLAYER version
The owner was referring to Hockey Prospecting's comparison posts for the NHL-comp idea. Their two-player example is out of scope: design for ONE player. Reference only; do NOT copy branding, colors, fonts, logos or exact layout.
What the reference card contains: player selector; bio and career line; a one-word outcome label ("Superstar Producer"); per-season production bars converted to a common scale (NHLe) by season relative to draft year; probability lines for outcomes ("Star", "NHLer") updated after each season; a comps list with an outcome icon per comp (star / average / bust / developing); a legend defining outcomes with a footnote of thresholds.
SHL version:
- Selector: portal player ID or name search.
- Header: name, position, draft season, current TPE, outcome label (e.g. "Projected Star").
- Production bars: per-season production percentile among same-position players, by season since draft (D0, D1, D2...).
- Probability lines: chance of reaching defined outcomes (e.g. a peak-TPE threshold, a points-per-game threshold), recomputed each season as data grows. Build from historical SHL outcomes (base rates by TPE percentile at each career stage).
- Comps: top 5 past SHL players at the same stage with outcome icons, plus a separate NHL-comps column (static cached NHL dataset).
- Legend: outcome categories (star, solid, average, bust, developing) defined from SHL history; thresholds stated in the footnote. Pick the thresholds by looking at the real distribution first.
- Same PNG export as the other card.

## Site structure: search -> player page / team page
- Player search by name (results show position + team), team search via dropdown/search box. Prefer a small prebuilt search index JSON loaded once by the site (fast, works even if CORS blocks live calls). The signature repo also uses `GET https://index.simulationhockey.com/api/v2/player/playerSearch?league={league}` (UNTESTED; check what it returns).
- OPEN QUESTION: portal `pid` vs index `id` mapping. Check whether either API exposes the other ID; otherwise match by name + team/league and cache the mapping in `shl-data`.
- Player page: header + outcome label + bio; production bars by season; probability lines; percentile tiles; TPE projection chart (regression start marked); comps (SHL + NHL) with outcome icons; PNG export button.
- Team page: roster snapshot (rows/tiles sorted by TPE, colored by percentile); strength by position group vs league; REGRESSION OUTLOOK chart (who regresses in the next few seasons, when the core ages out); depth/age and TPE distribution by draft class, top-heaviness; performance (standings, goal differential, top scorers, trend); team TPE over seasons with projection.
- Architecture: scheduled data fetch writes compact JSON (search index, one file per player/team); static HTML/JS site loads it; no server, no database; one shared chart approach so all pages and cards match.
- Build order: (1) data fetch + search index, (2) player page with TPE projection, (3) production bars, percentile tiles, probability lines, (4) comps then export, (5) team pages.

## Other site tools (later)
Player search and compare (TPE curves overlaid), career timeline, contract/tier checker, retirement planner, weekly earning tracker, draft class explorer, leaderboards, watchlist (browser storage, ties to Discord alerts), export to forum text/image, saved scenarios.

## Thor frontend plan (later)
- Native Kotlin + Jetpack Compose (not web views) for smoothness; pre-sized thumbnails cached on disk; indexed local database; heavy work off the main thread.
- Dual screen: Android exposes the bottom screen as a second display; launch separate activities on each. Needs testing on the real device.
- Import existing ES-DE `gamelist.xml` + media folders so the current library works on day one; scraping (ScreenScraper/IGDB) later, in the background.
- Reuse ES-DE emulator launch definitions (`es_systems.xml`, find rules).
- Second screen ideas: manual/map/notes or favorites/search while the main screen browses; controller overlay or notes during a game.
- Owner uses EmulationStation (likes it, dislikes needing a companion app for screen 2); finds Cocoon and IISU slightly laggy.
- Build in Android Studio on the MacBook; iterate from logs and screenshots.

## Other ideas (backlog)
Thor save/settings backup sync, smart ROM manager (dedupe/rename), per-game settings notebook, local semantic search over notes/PDFs, receipts/subscription tracker, Mac menu bar screenshot organizer.

## Open questions for the owner
- Which SHL player ID(s) to use for testing?
- Is the regression schedule above still current?
- CLI first (default) or web page first?
- Permission to create a Discord webhook on the target server?
- Final repo/site names?
