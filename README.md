# token-radar-v4

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/aiyourmom/token-radar-v3/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/aiyourmom/token-radar-v3/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar: every pre-token protocol ranked by an implied value fitted on live-token comps, with token odds, a P25–P75 value range, a P25–P75 rank range and a verdict net of fees for each one — and the dashboard refits the value model in the browser from the comps embedded beside it. Built by an AI agent for make.fun's token-radar-01 bounty.

## Run it

```sh
# with the sealed snapshot at /input/snapshot.json (the grader mounts it):
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
# locally, against the kit's copy of the snapshot:
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input path/to/snapshot.json
```

The program reads the sealed snapshot, fits the comps model, validates it on four held-out schemes, fits the token-odds model with 5-fold cross-validation, writes the ranked board to `board.json`, the dashboard data to `data.js`, the comps to `dashboard/comps.js` (so the page refits the model in the browser), copies `dashboard/` and `screenshots/` to the output, and writes `dossier.json` with the vendored make.fun library. Node 22, standard library only, no network.

## Method

Implied value is fitted from the snapshot's live-token comps, never a hardcoded multiple. The OLS target is prior-adjusted log10(market cap): each comp's stated growth and maturity priors are subtracted before fitting and added back at prediction, so the slope is the TVL relationship net of the priors. v4 keeps v3's trimmed fit and adds three things: the dashboard refits the same trimmed OLS in the browser from the 119 comps embedded beside it (`dashboard/comps.js`, written by `main.ts` from the snapshot it read) and replays every row from the coefficients it fitted itself — the browser-fit intercept, slope and all 30 category factors agree with `main.ts`'s bit for bit; the token odds move to the F2 feature set (below); and every row carries its P25–P75 rank range alongside the P10–P90 rank range.

```
log10(mcap) - log10(growthMult) - log10(maturityMult) = a + b * log10(tvl)   (trimmed OLS on the comps)
factor[category] = shrunk median residual per category (toward 1, strength K = 5)
implied = 10^(a + b*log10(tvl) + log10(factor) + log10(growthMult) + log10(maturityMult))
```

- `growthMult = 1 + clamp(change_7d, -60, 120) / 100 * 0.5` — a stated prior: growth helps, capped.
- `maturityMult = 0.6 + min(age_days, 1095) / 1095 * 0.4` — a stated prior: older is more proven; unknown age uses 365 days.
- Comps are the live-token protocols with a positive market cap, exchanges excluded.
- The board covers all 40 watchlist protocols plus every other pre-token protocol that passes the watchlist's own exclusion rules — 198 rows, including 20 above the $50M floor — and accounts for all 758 protocols in the snapshot: ranked, live-token, or left out with a stated reason. The integrity strip on the cover is recomputed from `board.json` on every run, and the program refuses to continue if it disagrees with the board file. Rank ranges and P25–P75 implied values are the 10th–90th percentile rank, the 25th–75th percentile rank and the 25th–75th percentile value over 100 seeded bootstrap refits.
- Token odds is a logistic regression P(a protocol like this one has a token trading with a positive market cap), fitted on all 702 non-CEX protocols from log10 TVL and its square, log age and age in years with flags for age over a year and unknown age, 7-day growth, the number of chains, a dummy per top category (Dexes, Lending, Yield, Derivatives, CDP, Liquid Staking, Bridge, Farm) and a flag per major chain (ethereum, solana, base, arbitrum, bnb, polygon), L2 penalty 10. Its 5-fold cross-validated AUC is 0.677 and its Brier score 0.134 against 0.141 for a constant base rate: a weak signal, shown as what it is. (v3's narrower feature set scored 0.640 / 0.139 on the same folds.)
- Every verdict is net of fees: net = odds × P25 implied value − farm cost, spread over the hours the plan takes (0.5h setup, one 10-minute action a week over the hold, 0.25h exit). SKIP when the net is negative, else FARM at $20M implied value or more, THIN at $5M or more, else WATCH, downgraded one step when seven-day growth is below −30%. On this snapshot no row has a negative net (smallest net $4,208), so the board carries 27 FARM, 129 THIN, 42 WATCH and 0 SKIP.
- Every farm plan has six steps, each naming the protocol, its chain, its capital and its hold, with what each step costs and how long it takes.

## Validation (held-out, refit from scratch each time)

Median error factor (lower is better), computed by the entry itself from its final TypeScript code:

| Test | n | Median error | Within 2x | R2 |
|---|---|---|---|---|
| Leave-one-out | 119 | x3.34 | 31% | 0.11 |
| Time-split (older fits, newer tested) | 44 | x2.67 | 39% | −0.01 |
| Purged 5-fold (±30d purge, 30d embargo) | 119 | x3.50 | 34% | 0.11 |
| Category-held-out | 74 | x3.44 | 34% | 0.18 |

Against v2's untrimmed fit (x3.39 / x2.71 / x3.49 / x3.49), trimming wins a little on leave-one-out, the time split and category-held-out, and ties the purged fold. The gain is small and the numbers are sensitive to which comps the trim drops; it is reported as measured, not as a breakthrough.

## Why the priors are not fitted

Fitting growth and maturity freely looks fine in-sample, then collapses on the time split: the fitted growth slope is +2.46 on older launches and −0.57 on newer ones, and maturity −2.62 against −1.35 — the sign flips, so the relation is not stationary and a free fit is overfitting. The same variant study, on this snapshot:

| Variant | Leave-one-out | Time-split | Purged |
|---|---|---|---|
| This model (stated priors, trimmed OLS) | 3.34 | 2.67 | 3.50 |
| Growth + maturity fitted free | 3.75 | 20.21 | 3.21 |
| Ridge-5 toward the prior | 3.54 | 2.70 | 3.48 |
| Ridge-20 toward the prior | 3.39 | 2.72 | 3.48 |
| Ridge-100 toward the prior | 3.38 | 2.73 | 3.57 |

Shrinking toward the stated prior matches this model on every scheme, so the prior is regularisation chosen on held-out evidence, not a hand-set guess. Per-category TVL slopes were rejected the same way: they run 0.42 to 1.76 on 8 to 15 comps each, against 0.49 overall. A Huber-robust variant was tested too and rejected: it wins the time split (2.36) and purged fold (3.23) but loses leave-one-out (3.48) and category-held-out (3.70 vs 3.49). Multi-feature ridge and k-NN variants were tested on the same four schemes and were clearly worse (leave-one-out x4.07 and x4.66).

## Limitations (read honestly)

- R² ≈ 0.11 on log market cap: the model explains about 11% of the variance. Token values spread widely around any TVL curve, so read the rank range and the P25–P75 range, not just the point — the median held-out error is about x3.4.
- The token odds are a weak signal (5-fold AUC 0.677, Brier 0.134 against a 0.141 constant baseline). The net of fees is an expectation over a model value, never a payout promise.
- The snapshot is sealed at 14 November 2026 and never moves; the board is a claim about that day's figures, not a live price.
- Farm costs are estimates from a chain gas table and TVL deposit tiers; check the live gas price before transacting.
- A protocol here records no token — never that it has none.

---

<sub>Entered on [make.fun](https://make.fun/?ref=9sg7hwxd&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
