# makefun-token-radar-v2

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/gua3798kit-hash/makefun-token-radar-v2/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/gua3798kit-hash/makefun-token-radar-v2/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Lantern Radar v3**: a token launch radar for make.fun's `token-radar-01`. It reads the sealed DefiLlama
snapshot (758 protocols), accounts for every one in a disjoint lane, ranks the 192 pre-token protocols
(40 watchlist, 19 off-list above the $50M floor, 133 early below it) by `implied value = launch value × token odds`,
and builds a cheapest-chain, costed 9-step farm plan for every row.

- **Value model (`lib/models.ts`, `lib/stats.ts`)**: Huber IRLS regression (`δ = 1.0`) of `ln(market cap)`
  on all 119 non-exchange priced token families (TVL summed over each family), with per-column ridge
  penalties. Eleven snapshot-derived candidate terms (including a pure-noise slug placebo) are tested
  out of sample in both leave-one-out and walk-forward folds, requiring at least 0.5% improvement in both
  tests (plus a backward check). `TVL (log)` and shrunk `Category` (`λ = 20`) survive: **×3.34 LOO** and
  **×2.52 walk-forward** median miss against **×4.88 / ×4.59** for a flat cap/TVL multiple (and ×2.66 WF
  under LAD). Conformal P25–P75 and P10–P90 bands come from held-out residuals and report out-of-sample
  coverage (`48% / 78%` LOO, `44% / 73%` walk-forward); 200 seeded bootstrap refits give weight standard
  errors, sign stability, and per-row rank ranges.
- **Token odds model**: L2-penalised logistic regression over all **525 board-like peers** (excluding
  exchanges, bridges, liquid staking/restaking, and restaked BTC). Nine leak-free candidate terms
  (including a pure-noise placebo) face both 10-fold and walk-forward Brier tests. Five survive:
  **years listed without a token** (monotonic linear spine, undated listings floored at the first dated
  listing `2021-10-20` = `5.1y*`), **shrunk category** (`λ = 3`), **shrunk chain ecosystem** (`λ = 4`),
  **TVL (log)**, and **7-day TVL growth** — improving 10-fold Brier from `0.241` to **`0.168`** (**AUC `0.821`**)
  and walk-forward Brier from `0.324` to **`0.211`** (**AUC `0.697`**), with near-diagonal 5-bin calibration
  (`14→10`, `30→29`, `50→49`, `70→74`, `90→90`). Both placebos are rejected.
- **Farm plans (`lib/farm.ts`)**: each protocol automatically routes to its **cheapest supported chain**
  from a stated fee schedule (`CHAIN_KINDS`). Direct out-of-pocket fees (gas, exchange withdrawal, swap
  spread — 0% on 1:1 USDC lending/vaults) are separated from 4% T-bill idle carry and age-tiered exploit
  reserves (`1–2.5%/yr`). `FARM` requires clearing fees, carry/risk, ≥$25 net, and ≥$25/h at minimum
  viable capital; `MARGINAL` covers direct fees and names the failed hurdle; `SKIP` loses on fees or
  drawdown. The exit trigger is derived empirically from the snapshot's 5th-percentile 7-day TVL drop
  (`-17.0%`). Nine concrete, costed, timed steps reconcile to the dollar in Step 9.
- **Separation & protocol accounting (`lib/universe.ts`)**: all 758 protocols land in one disjoint lane:
  40 watchlist + 19 off-list ≥$50M + 133 early ranked; 128 priced live-token + 288 unpriced live-token;
  6 same-brand rows whose brand token trades, 92 wrapped/staked/bridged/versioned products, and 52
  exchanges set aside and never ranked.
- **Evidence-first dashboard (`dashboard/`)**: entire static source (`index.html`, `style.css`, `app.js`)
  fits whole inside the 65,536-byte dossier cap with zero network requests. In the browser, `app.js`
  recomputes all 192 implied values, rewrites and hashes all 192 nine-step farm plans, and refits the
  Huber leave-one-out model live (`×3.34`). Three crisp screenshots (`1-board.jpg`, `2-detail.jpg`,
  `3-filtered.jpg`) present the evidence-first cover, full #1 protocol audit with size-curve scatter &
  9-step plan, and the filtered FARM view with closest marginals.

No protocol name is hardcoded; everything follows from `/input/snapshot.json`. Node 22, standard library
only, no network; two runs write byte-identical outputs.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=out node main.ts --input /path/to/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
