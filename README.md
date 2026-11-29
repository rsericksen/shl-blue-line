# Blue Line

Tools for the Simulation Hockey League. A static site (GitHub Pages) that reads the
league's public APIs from the browser.

**Now:** player search and a TPE projection page: season-by-season TPE, projected peak,
regression start and a conservative/average/optimistic range, with a custom earn-rate
slider. A career outlook card: production percentile by SHL year, chance of a Star or
Solid outcome recomputed each year, and the most similar SHL careers and NHL careers/seasons.

```sh
npm test                       # model tests
npm run serve                  # http://localhost:8000 (no caching)
node scripts/project.mjs 2435  # projection in the terminal
```

League rules used by the model live in `config/rules.json`. The regression table there
is from a 2021 announcement and still needs confirming.

NHL comparisons use season stats from the NHL's public stats API (no logos or photos), for
personal, non-commercial use. Not affiliated with the SHL or the NHL.
