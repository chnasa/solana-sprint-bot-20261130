// Diagnostic: load the dataset once, run several param configs in one
// process, print net/fills/coins/trips/wins/edge/dd/2x-fee per config.
// Usage: node tools/diag.ts <kit dir>

import { createStrategy, DEFAULT_PARAMS, type Params } from '../strategy.ts';
import { loadDataset, makeHello, phaseSeed, simulate } from './sim.ts';

const kit = process.argv[2];
if (kit === undefined) {
  console.error('usage: node tools/diag.ts <kit dir>');
  process.exit(2);
}
const ds = loadDataset(kit);
const hello = makeHello(phaseSeed('solana-sprint-20261130', 'dev', ds.sha256));
const sol = (x: bigint) => (Number(x) / 1e9).toFixed(6);
const configs: [string, Partial<Params>][] = [
  ['ride-best', { momMinNetSol: 1e9, dipMin: 0.99, rideTakeProfit: 0.4, rideTrail: 0.15, buySlipBps: 100, sellSlipBps: 100, targetCoins: 0, targetFills: 0 }],
  ['ride-best+mom-cell', { rideTakeProfit: 0.4, rideTrail: 0.15, buySlipBps: 100, sellSlipBps: 100, targetCoins: 0, targetFills: 0, addBuy: 0, momMinUp: 0.3, momMinNetSol: 5, takeProfit: 0.2, stopLoss: 0.1 }],
  ['ride-best+dip-strict', { momMinNetSol: 1e9, rideTakeProfit: 0.4, rideTrail: 0.15, buySlipBps: 100, sellSlipBps: 100, targetCoins: 0, targetFills: 0, dipMin: 0.35, dipStallMaxDrop: 0.03, dipMinReal: 40, takeProfit: 0.12 }],
  ['ride-best+probes', { momMinNetSol: 1e9, dipMin: 0.99, rideTakeProfit: 0.4, rideTrail: 0.15, buySlipBps: 100, sellSlipBps: 100 }],
];
for (const [name, over] of configs) {
  const params = { ...DEFAULT_PARAMS, ...over };
  const r = simulate(ds, hello, createStrategy(params));
  const twoX = simulate(ds, hello, createStrategy(params), { feeMultiplier: 2n });
  const wins = r.trips.filter((t) => t.pnl > 0n).length;
  const edge = r.trips.length > 0 ? Number(r.netPnl) / 1e9 / r.trips.length : 0;
  console.log(
    `${name}: net ${sol(r.netPnl)} fills ${r.fills} coins ${r.mints} trips ${r.trips.length} wins ${wins} edge ${edge.toFixed(6)} dd ${r.maxDrawdown.toFixed(4)} 2x ${sol(twoX.netPnl)} rej ${r.rejected}`,
  );
}
