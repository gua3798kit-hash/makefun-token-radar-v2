# makefun-token-radar-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/gua3798kit-hash/makefun-token-radar-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/gua3798kit-hash/makefun-token-radar-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Lantern Radar v2**: a token launch radar for make.fun's `token-radar-01`. It reads the sealed DefiLlama
snapshot (758 protocols), ranks the 214 that record no token (the 40-slug watchlist and 174 early ones)
by implied value = value if a token launches × token odds, and gives every one a costed farm plan.

- **Value model**: a median (LAD) regression of ln market cap on token families (every non-exchange token
  with a price, TVL summed over the family). Twelve candidate terms; forward selection keeps a term only if
  it lowers the held-out miss in both leave-one-out and walk-forward tests. Also scored 5-fold and
  older-to-newer, against a flat cap/TVL baseline, with 200 seeded bootstrap refits for standard errors
  and per-row rank ranges.
- **Token odds**: a logistic model of whether a protocol's record carries a token (the peers' record),
  selected the same way and scored by Brier against the base rate.
- **Ranges**: conformal, from the value model's own leave-one-out misses; coverage is measured.
- **Farm plans**: eleven tagged steps per protocol (setup, verify, fund, deposit, points, cadence, exit
  rule, exit, claim, records, the bill), each with its cost and time, priced at the least capital on a
  ladder that clears FARM (net ≥ $25 and ≥ $30 an hour), else MARGINAL or SKIP.
- **Ledger and self-checks**: every snapshot protocol lands in exactly one group, and the page re-scores
  every row, re-writes every farm step and refits the value model in the browser to check them.

No protocol name is special-cased; everything follows from the snapshot. Node 22, standard library only,
no network; two runs write the same bytes.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

`main.ts` writes `board.json`, `data.js`, `dashboard/`, `screenshots/` and `dossier.json` to the output
directory. `lib/` holds the models (`models.ts`, `stats.ts`), the ledger (`universe.ts`), the farm plan
(`farm.ts`) and the board (`board.ts`). `tools/` holds development aids that `main.ts` never runs: the
first model experiments, a fit report and the screenshot script.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
