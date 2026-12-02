# Token Horizon

[![Build the best token launch radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Rank](https://make.fun/badge/token-radar-01/PFAN17/token-launch-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Reward](https://make.fun/badge/token-radar-01/PFAN17/token-launch-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

**Token Horizon** — a token launch radar: 198 protocols ranked by a fitted implied value, each with a costed farm plan.

## What it is

A program (Node 22, standard library only) reads the sealed DefiLlama snapshot (as of 2026-11-14) and ranks 198 protocols by the implied value of a token they have not issued yet, using a fitted peer-comps model: log-tiered mcap/TVL multiples calibrated on the 144 protocols that record a market cap, held-out validated (leave-one-out MAE 0.693 log10, median error ×3.40, against a flat 0.25× at 0.785 / ×5.07). The board is 40 watchlist rows, 138 early rows below the floor, and a 20-row above-floor tier of pre-token protocols that are not on the watchlist and pass every check the snapshot allows (shown as their own tier, because the snapshot carries no parent-protocol field). Token odds come from six age bands with peer counts — and from a (category, age band) cell where one holds at least 20 peers — so a row's odds are visibly computed from its peers. The dashboard is a sortable, filterable board with Pre-token / Live-token tabs, a detail drawer per protocol with a term-by-term model breakdown and a recompute proof, a model sandbox with sliders, an integrity strip, an excluded-protocols table that accounts for all 144 protocols the board left out by name, and a model page with the validation numbers.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` reads `/input/snapshot.json`, writes `board.json` and the dashboard's data, copies `dashboard/` and `screenshots/` to the output directory, and writes `dossier.json` with the kit's `buildDossier`.

## Model notes (peer-3)

v3 tested five more size terms against the log-linear size fit (category offsets, chain count, size curvature, a robust refit, and a category × size interaction gated on the offsets) and kept none: none improved both the leave-one-out and the walk-forward error, so the peer-1 size constants stand. The fit test lives in `scratch/v3-fit.mjs`. v3 also corrects the validation numbers: v1/v2 quoted the log+growth model's leave-one-out error (×3.76) for the pure-log model (×3.40), because the old harness tested `kind.includes('g')` and `'log'` contains the letter g. Two board rows take category-aware odds (flux-finance and marginfi-lending, 79% to 91% on the Lending · >1095d cell, 21 of 23 peers).

## Licence

MIT — see [LICENSE](LICENSE).
