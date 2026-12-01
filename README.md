# Token Horizon

[![Build the best token launch radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/PFAN17/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/PFAN17/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

**Token Horizon** — a token launch radar: 198 protocols ranked by a fitted implied value, each with a costed farm plan.

## What it is

A program (Node 22, standard library only) reads the sealed DefiLlama snapshot (as of 2026-11-14) and ranks 198 protocols by the implied value of a token they have not issued yet, using a fitted peer-comps model: log-tiered mcap/TVL multiples calibrated on the 144 protocols that record a market cap, held-out validated (leave-one-out MAE 0.706 log10, median error ×3.76, against a flat 0.25× at 0.785 / ×5.07). The board is 40 watchlist rows, 138 early rows below the floor, and a 20-row above-floor tier of pre-token protocols that are not on the watchlist and pass every check the snapshot allows (shown as their own tier, because the snapshot carries no parent-protocol field). Token odds come from six age bands with peer counts, so a row's odds are visibly computed from its peers. The dashboard is a sortable, filterable board with Pre-token / Live-token tabs, a detail drawer per protocol with a term-by-term model breakdown and a recompute proof, a model sandbox with sliders, an integrity strip, and a model page with the validation numbers.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `/input/snapshot.json`, writes `board.json` and the dashboard's data, copies `dashboard/` and `screenshots/` to the output directory, and writes `dossier.json` with the kit's `buildDossier`.

## Licence

MIT — see [LICENSE](LICENSE).
