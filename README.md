# Blue Line

Tools for the Simulation Hockey League. A static site (GitHub Pages) that reads the
league's public APIs from the browser.

**Now:** player search and a TPE projection page: season-by-season TPE, projected peak,
regression start and a conservative/average/optimistic range, with a custom earn-rate
slider.

```sh
npm test                       # model tests
npm run serve                  # http://localhost:8000
node scripts/project.mjs 2435  # projection in the terminal
```

League rules used by the model live in `config/rules.json`. The regression table there
is from a 2021 announcement and still needs confirming.

Not affiliated with the SHL.
