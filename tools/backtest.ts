// Backtest this repo's strategy on the kit's dev window with the local
// engine port (tools/sim.ts). The bot itself never imports this file.
//
//   node tools/backtest.ts <kit dir> ['{param overrides json}'] [--trips]
//
// Prints net PnL, fills, coins, trips, wins, drawdown, reject reasons,
// the no-failed-tx figure and the 2x-fee figure, plus per-trip edge.

import { createStrategy, DEFAULT_PARAMS, type Params } from '../strategy.ts';
import { loadDataset, makeHello, phaseSeed, simulate } from './sim.ts';

const kit = process.argv[2];
if (kit === undefined) {
  console.error('usage: node tools/backtest.ts <kit dir> [params json] [--trips]');
  process.exit(2);
}
const overrides =
  process.argv[3] !== undefined && process.argv[3].startsWith('{')
    ? (JSON.parse(process.argv[3]) as Partial<Params>)
    : {};
const ds = loadDataset(kit);
const hello = makeHello(phaseSeed('solana-sprint-20261130', 'dev', ds.sha256));
const params = { ...DEFAULT_PARAMS, ...overrides };
const sol = (x: bigint) => (Number(x) / 1e9).toFixed(6);
const r = simulate(ds, hello, createStrategy(params));
const wins = r.trips.filter((t) => t.pnl > 0n).length;
const edge = r.trips.length > 0 ? Number(r.netPnl) / 1e9 / r.trips.length : 0;
console.log(
  `net ${sol(r.netPnl)} SOL  fills ${r.fills}  coins ${r.mints}  trips ${r.trips.length}  wins ${wins}  edge/trip ${edge.toFixed(6)} SOL  dd ${r.maxDrawdown.toFixed(4)}  rejected ${r.rejected} ${JSON.stringify(r.rejectReasons)}  failed ${r.failed}`,
);
const noFail = simulate(ds, hello, createStrategy(params), { failKey: null });
const twoX = simulate(ds, hello, createStrategy(params), { feeMultiplier: 2n });
console.log(`without failed txs ${sol(noFail.netPnl)}  at 2x fees ${sol(twoX.netPnl)}`);
if (process.argv.includes('--trips')) {
  for (const t of r.trips) console.log(t.mint, t.open, t.close - t.open, sol(t.pnl));
}
