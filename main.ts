// Solana Sprint bot entrypoint. The grader runs `node /bot/main.ts`.
// The strategy lives in strategy.ts; the harness shim is the kit's
// sdk/ts/makefun-bot.ts, vendored byte for byte in vendor/.
//
// Each batch the harness sends is one slot of replayed chain data; the
// bot answers with the orders for that slot (buys and sells), and the
// fills for those orders arrive a couple of slots later.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

await runBot(createStrategy(DEFAULT_PARAMS));
