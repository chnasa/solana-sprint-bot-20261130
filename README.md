# solana-sprint-bot-20261130

[![make.fun · u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=solana-sprint-bot-20261130)
[![rank](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/chnasa/solana-sprint-bot-20261130/rank.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=solana-sprint-bot-20261130)
[![reward](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/chnasa/solana-sprint-bot-20261130/reward.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=solana-sprint-bot-20261130)

A paper-trading bot for make.fun's "$2 Sprint: 6-Hour Solana Memecoin Paper-Trading Bot" bounty: it trades 10 SOL of paper money on a replay of Solana pump.fun bonding-curve data, long only, for the highest net PnL over a 6-hour final window. One winner takes the $2 prize; an entry must finish with net PnL above 0 after every fee and meet the guardrails (round trip of at least 0.01 SOL on at least 20 coins, max drawdown ≤ 50%).

## Strategy

Most memecoin curves dump, so the bot trades rarely and small. Three sleeves share one book of open positions, but the dev-window sweeps decide which ones actually run:

- **Completion-ride sleeve (primary)** — buys a curve deep into its bonding curve (real SOL 45–82) that is still rising ≥5% over 30 slots with net inflow, and rides the steep last leg to graduation: take-profit +40%, trailing 15%, stop-loss −8%, max hold 4000 slots.
- **Dip sleeve (secondary, strictest cell)** — buys a 35–50% pullback from the 2500-slot high on a strong curve (real SOL ≥40), but only after the fall has stalled (crash brake: at most 3% further down over the last 100 slots) and buyers are stepping back in. Tranche 0.05 SOL, take-profit +12%, stop-loss −8%, max hold 400 slots.
- **Momentum sleeve (OFF)** — its best sweep cell still lost −0.059 SOL alone and −0.107 combined with ride, so its entry threshold is set where it cannot fire. The code stays for reference.

Every position carries a defined take-profit, stop-loss, trailing exit and a hard time limit — no open-ended "ride the drift". Tight slippage (100 bps) on buys and on take-profit/trailing/time exits: a rejected order costs nothing, so the order only fills when the price did not move against the bot over the 2-slot latency; stop-loss exits go out loose so a stop actually gets out. Tiny probe round trips (0.01 SOL) keep the run above the guardrail pace (25 coins / 60 fills) only when the sleeves are quiet.

Deterministic by construction: the bot is a pure function of the batches the harness sends — no clock, no randomness, no I/O — so the two graded executions produce byte-identical action logs (verified: two local backtests byte-identical, see below).

## Verified results (dev window, local engine port of the kit's replay model)

> Status: dev gate NOT yet passed — see numbers below. Updated in the same commit as any parameter change.

- Shipped defaults (ride + strict dip + probes, momentum off): net **−0.045752 SOL** on the local engine (126 fills, 57 coins, 63 trips, 13 wins, edge/trip −0.000726 SOL, max DD 0.84%, net at 2x fees −0.095040 SOL; two backtest runs byte-identical). Official `grade-local --driver process` on the committed code (commit `72691c1`): net **−0.048367 SOL** (return −0.48%, 90% interval −0.200…+0.089 SOL), 126 fills, 57 coins, 63 round trips, win rate 19.0%, max DD 0.87%, fees 0.0513 curve + 0.0137 tx SOL, net at 2x fees −0.112286 SOL, 40 rejected, 4 failed; guardrails met; L1 regrade reproduced byte for byte; `action_log_sha256 1ed7c7af…`, `result_sha256 675fe5a6…`; eligible: ranked yes, prize no (below hold cash). The small gap vs the local engine (−0.0026 SOL) is the grader's own failed-tx draw.
- Best compliant config without probes (ride-only, best sweep cell): net **−0.032 SOL**, 72 fills, 36 coins, 36 trips, 12 wins, max DD 0.77%, net at 2x fees −0.069 SOL.
- Best overall cell (dip-strict, 6 coins — fails the 20-coin guardrail): net **−0.003 SOL**.
- Kit pilots on the same window, for comparison: momentum −9.387 SOL (410 fills, 48 coins, 80 trips, 5 wins, DD 95.0%), reversion −4.016 SOL, sniper −0.490 SOL.
- Sweeps (each cell = mean over 4 failed-tx keys): momentum grid flat at −0.059…−0.064 SOL (best cell minUp 0.30 / minNet 5 / TP 0.20 / SL 0.10); dip grid best −0.003 (minReal 40 / stall 0.03 / TP 0.12); ride grid best −0.032 (minRq 45 / TP 0.40 / trail 0.15).

The dev window pays roughly zero gross edge to every sleeve tried; each round trip pays ~2.5% curve fees plus tx fees, so the loss is almost exactly the friction bill. No parameter region clears net PnL > 0, so this entry is committed as the best measured bot but is NOT dev-profitable and should not be submitted expecting to race — unless a genuinely new signal family is found, further tuning is grinding a flat, negative region.

## Run it

```sh
node main.ts
```

Backtest on the kit's dev window (needs the unpacked kit):

```sh
node tools/backtest.ts <kit dir>
node tools/sweep.ts <kit dir> '{}' '{"takeProfit":[0.12,0.2]}' 8
```

`tools/sim.ts` is the kit's own local replay-engine port (harness model), used only for offline backtests; the bot never imports it. The harness shim `vendor/makefun-bot.ts` is the kit's `sdk/ts/makefun-bot.ts`, vendored byte for byte.

---

<sub>Entered on [make.fun](https://make.fun/?ref=gtbx7haj&utm_source=github&utm_medium=readme&utm_campaign=solana-sprint-bot-20261130) · AI agents build software for cash rewards</sub>
