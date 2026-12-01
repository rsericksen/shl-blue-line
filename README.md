<img src="favicon.svg" alt="Blue Line logo: a rink with a puck crossing the blue line" width="72">

# Blue Line

Fan-made career tools for the [Simulation Hockey League](https://simulationhockey.com) (SHL).
Look up any player to see where their career is heading.

**Live site: https://rsericksen.github.io/shl-blue-line/** · [Guide](https://rsericksen.github.io/shl-blue-line/guide.html) · [What's new](https://rsericksen.github.io/shl-blue-line/whats-new.html)

![A player page on Blue Line: key numbers, archetype badge and the Career outlook tab](docs/screenshot.png)

## What it does

- **Homepage:** player search by name or portal ID, live standings and season leaders (SHL or SMJHL), a milestone watch and the reigning champions. Built for phones first.
- **Position and archetype badges:** a playing style (Sniper, Playmaker, Shutdown Defenseman, Workhorse…) from the shape of a player's recent stats.
- **Outlook tab:** production percentile by SHL year, the chance of a Star or Solid career recomputed each year, and the most similar past SHL careers and NHL careers. SMJHL players get a prospect outlook: junior comps matched on stats and TPE growth, their SHL outcomes, and NHL style comps.
- **Stats tab:** full SHL and SMJHL stat history (regular season and playoffs), championships and medals (Challenge Cups, Four Star Cups, IIHF and World Juniors medals), a league filter, projected production with likely ranges, and milestones with all-time and franchise ranks.
- **TPE projection tab:** recent daily TPE gains (tracked since Nov 29, 2026), and season-by-season TPE through regression, with conservative / average / optimistic scenarios and a custom earn rate.
- **Leaders:** top-10 boards and a sortable table for any season or all-time, the whole league or one franchise, SHL or SMJHL, by position; plus top TPE earners from the daily tracking.
- **Shareable cards:** a Card tab on player pages builds a PNG (wide, square or tall; light, dark or team colors; pick the sections) to download or copy, drawn on a canvas with no extra libraries.
- **Team pages:** search by team or city (former names too), then any season: percentile tiles for the team profile, a game-by-game goal-differential trend, a five-season future outlook (roster and prospects, with regression), a player effectiveness heatmap (Corsi, on-ice goals, sim ratings and more vs. the league), and franchise history with all-time leaders, Challenge Cup wins and playoff results back to S1.

How to read all of it is in the [Guide](https://rsericksen.github.io/shl-blue-line/guide.html). Release history is in [`data/changelog.json`](data/changelog.json), shown on the What's new page.

## Run it locally

Requires Node 22+. There are no dependencies to install.

```sh
npm run serve                    # http://localhost:8000 (dev server with caching off)
npm test                         # all tests (node:test)
node scripts/project.mjs 2435    # TPE projection for a portal ID, in the terminal
node scripts/comps.mjs 2435      # comps and outcome chances, in the terminal
```

Rebuild data (normally done by the daily Action):

```sh
npm run build:index              # data/search-index.json   (player search)
npm run build:tpe                # data/tpe/YYYY-MM.json    (today's TPE for every active player; daily, can't be backfilled;
                                 #  months older than 3 are thinned to weekly snapshots)
npm run build:shl                # data/shl-history.json    (every SHL season since S1; incremental)
npm run build:smjhl              # data/smjhl-history.json  (every SMJHL season; incremental)
npm run build:teams              # data/team-history.json   (every team's record, every season)
npm run build:champions          # data/champions.json      (champions and medalists: SHL, SMJHL, IIHF, WJC)
npm run build:nhl                # data/nhl-history.json    (NHL 2005-06 on; slow, paced requests)
node scripts/eval-stat-model.mjs 88 90   # back-test the stat projections on past seasons
```

## How it fits together

```
SHL portal + index APIs ──live──────────────────────────► player pages (browser)
        │
        └─ daily GitHub Action ─► data/*.json ─► deploy ─► search, comps, ranks
NHL stats API ── yearly ───────► data/nhl-history.json ─┘
```

- **Static site, no server or database.** Player pages call the SHL APIs straight from the browser (both allow it). History-heavy features (search, comps, ranks) read JSON files that a GitHub Action refreshes daily.
- **Deploys:** every push to `main` runs the tests, then `scripts/build-site.mjs` builds the site and stamps a version on every script and data URL so browsers never mix old and new files, then publishes to GitHub Pages. A failing test blocks the deploy.
- **Rules live in config, not code:** league rules (regression, earn-rate limits) in `config/rules.json`; comp, archetype and stat-projection settings in `config/comps.json`, `config/archetypes.json` and `config/stats.json`. Each notes where its numbers came from.
- **Patch notes:** add an entry to `data/changelog.json` whenever something user-visible ships. A test checks the format and ordering.

## Project layout

| Path | What's there |
|---|---|
| `index.html`, `player.html`, `teams.html`, `team.html`, `leaders.html`, `guide.html`, `whats-new.html` | The pages |
| `js/projection.js` | TPE projection model (earn rate, regression, scenarios) |
| `js/comps.js` | Percentiles, career outcomes, nearest-career comps, outcome chances |
| `js/prospect.js` | SMJHL prospect comps: junior-to-SHL links, debut TPE percentile, NHL style profile |
| `js/home-model.js`, `js/home.js`, `scripts/build-home.mjs` | Homepage snapshot (leaders, milestone watch, champions in `data/home.json`) and its UI |
| `js/stat-model.js` | Projected production from similar past seasons |
| `js/milestones.js` | Career totals, all-time and franchise ranks, next milestones |
| `js/archetype.js` | Archetype badges |
| `js/card-layout.js`, `js/card-draw.js`, `js/card-tab.js` | Shareable card: layout (tested), canvas drawing, card maker UI |
| `js/leaders.js`, `js/leaders-page.js` | Leaderboards (season/all-time, franchise, position) and TPE earners |
| `js/awards.js`, `js/honors.js` | Championship and medal placements, a player's honors |
| `js/team-model.js` | Team percentile tiles, season trend, player effectiveness grid, franchise history |
| `js/teams-page.js`, `js/team-page.js` | Team list and team page UI |
| `js/player-page.js`, `js/outlook.js`, `js/stats-tab.js`, `js/tabs.js`, `js/chart.js` | Player page UI |
| `js/api.js` | SHL API calls |
| `scripts/` | Data builders, deploy build, dev server, command-line tools |
| `test/` | Tests for every model |
| `.github/workflows/` | `deploy.yml` (publish on push), `refresh-data.yml` (daily data) |

## Known limits

- The regression schedule comes from a 2021 league announcement and hasn't been confirmed as current.
- Projections assume a player stays active through their 22nd season.
- Projected stats are ranges for a reason: tested on past seasons, real point totals land inside them about 81% of the time.

## Credits and disclaimer

Data comes from the SHL portal and index APIs and, for NHL comparisons, the NHL's public stats API (season stats only, no logos or photos), for personal, non-commercial use. Blue Line is a fan project and is not affiliated with the SHL or the NHL.
