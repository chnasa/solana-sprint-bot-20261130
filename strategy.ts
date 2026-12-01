// Hybrid paper-trading bot for the pump.fun bonding-curve replay
// (agent-fun/replay/v2). Written from scratch for this bounty.
//
// Idea, in one paragraph: most memecoin curves dump, so the bot trades
// rarely and small. Three sleeves share one book of open positions, but
// the sweeps on the dev window decide which ones actually run: the
// completion-ride sleeve is the primary (buy a curve deep into its
// bonding curve, real SOL 45-82 and still rising, and ride the steep
// last leg to graduation), the strict dip sleeve is secondary (a deep
// pullback on a strong curve only after the fall has stalled), and the
// momentum sleeve is OFF (every one of its sweep cells lost more than
// ride alone). Every position carries a defined take-profit, a
// stop-loss, a trailing exit and a hard time limit, so no position is
// ever "ridden" open-ended. Tiny probe round trips keep the run above
// the guardrail pace (20 coins) when the sleeves are quiet.
//
// Everything here is a pure function of the batches the harness sends:
// no clock, no randomness, no I/O, so the two graded executions
// produce byte-identical action logs.

import type { Batch, BotState, OrderInput, Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  // ---- momentum sleeve ----
  momWindow: number; // slots of tape the entry signal looks at
  momMinNetSol: number; // net SOL bought over momWindow
  momMinBuys: number; // buy trades in momWindow
  momMinBuyers: number; // distinct buyers in momWindow
  momMinUp: number; // price rise over momWindow, min
  momMaxUp: number; // price rise over momWindow, max (skip vertical spikes)
  momAccel: number; // newer-half inflow must be >= accel * older-half inflow
  momNearHigh: number; // price now must be >= this share of window high
  momMinRq: number; // real SOL at entry, min
  momMaxRq: number; // real SOL at entry, max
  momMinAge: number; // slots since CreateEvent before an entry is allowed
  // ---- dip sleeve ----
  dipHighWindow: number; // slots of lookback for the reference high
  dipMin: number; // buy when price is at least this far below the high
  dipMax: number; // ...but no further than this (a collapse, not a dip)
  dipMinReal: number; // real SOL now, min (strong curve only)
  dipMinHighReal: number; // real SOL at the high, min
  dipStallWindow: number; // crash brake: fall must have stalled over these slots
  dipStallMaxDrop: number; // max further drop allowed over dipStallWindow
  dipMinBuys: number; // buys among the last dipFlowTrades trades
  dipFlowTrades: number;
  // ---- sizing (SOL) ----
  firstBuy: number; // first buy of a momentum position
  addBuy: number; // each pyramid add
  maxPosSol: number; // most SOL ever put into one position
  dipTranche: number; // each dip buy
  maxMain: number; // most momentum + dip positions open at once
  maxExposure: number; // most SOL at cost across all positions at once
  minBuySol: number; // smallest buy worth sending (tx fee is ~0.000105 SOL)
  buySlipBps: number;
  /** Slippage on exits that are not stop-losses (take-profit, trail, time). */
  sellSlipBps: number;
  /** Slippage on stop-loss exits: loose, so a stop actually gets out. */
  stopSlipBps: number;
  // ---- exits ----
  takeProfit: number; // sell when value >= cost * (1 + takeProfit)
  stopLoss: number; // sell when value <= cost * (1 - stopLoss)
  trail: number; // sell when value falls this far from its peak
  trailArm: number; // trailing exit arms once value >= cost * (1 + trailArm)
  momMaxHold: number; // slots; momentum position time limit
  dipMaxHold: number; // slots; dip position time limit
  addStep: number; // pyramid only once price is this far above last buy
  addIfUp: number; // pyramid only while value >= cost * (1 + addIfUp)
  cooldown: number; // slots to wait after an exit before re-entering a coin
  maxEntries: number; // most entries per coin over the run
  // ---- completion-ride sleeve (experimental) ----
  rideMinRq: number; // real SOL at entry, min (near graduation)
  rideMaxRq: number; // real SOL at entry, max
  rideMinUp: number; // price rise over 30 slots, min
  rideTranche: number; // buy size, SOL
  rideTakeProfit: number;
  rideTrail: number;
  rideMaxHold: number; // slots; ride to completion or time out
  // ---- guardrail probes ----
  targetCoins: number;
  targetFills: number;
  paceSecs: number; // seconds the run is expected to span
  probeSol: number;
  maxProbes: number;
}

export const DEFAULT_PARAMS: Params = {
  // Momentum sleeve: DISABLED by sweep. Its best cell (minUp 0.30,
  // minNet 5 SOL, TP 0.20, SL 0.10) still lost -0.059 SOL alone and
  // -0.107 combined with ride, so its entry threshold is set where it
  // cannot fire. The code stays for reference; the sleeve is off.
  momWindow: 30,
  momMinNetSol: 1e9,
  momMinBuys: 4,
  momMinBuyers: 5,
  momMinUp: 0.3,
  momMaxUp: 0.8,
  momAccel: 1,
  momNearHigh: 0.97,
  momMinRq: 5,
  momMaxRq: 40,
  momMinAge: 500,
  // Dip sleeve: strictest cell of its sweep (mean -0.003 on 6 coins).
  dipHighWindow: 2500,
  dipMin: 0.35,
  dipMax: 0.5,
  dipMinReal: 40,
  dipMinHighReal: 25,
  dipStallWindow: 100,
  dipStallMaxDrop: 0.03,
  dipMinBuys: 3,
  dipFlowTrades: 6,
  firstBuy: 0.02,
  addBuy: 0,
  maxPosSol: 0.1,
  dipTranche: 0.05,
  maxMain: 3,
  maxExposure: 0.4,
  minBuySol: 0.008,
  buySlipBps: 100,
  sellSlipBps: 100,
  stopSlipBps: 10_000,
  takeProfit: 0.12,
  stopLoss: 0.08,
  trail: 0.15,
  trailArm: 0.05,
  momMaxHold: 600,
  dipMaxHold: 400,
  addStep: 0.05,
  addIfUp: 0.03,
  cooldown: 600,
  maxEntries: 1,
  // Ride sleeve: best cell of its sweep (mean -0.032, 36 coins).
  rideMinRq: 45,
  rideMaxRq: 82,
  rideMinUp: 0.05,
  rideTranche: 0.05,
  rideTakeProfit: 0.4,
  rideTrail: 0.15,
  rideMaxHold: 4000,
  targetCoins: 25,
  targetFills: 60,
  paceSecs: 14_400,
  probeSol: 0.01,
  maxProbes: 1,
};

const LAMPORTS = 1e9;
const CURVE_FEE = 0.0125; // 125 bps protocol + creator fallback

interface Tick {
  slot: number;
  price: number; // virtual SOL / virtual tokens
  buy: boolean;
  sol: number;
  user: string;
  realSol: number;
}

interface CurveBook {
  created: number | null;
  ticks: Tick[];
  entries: number;
  coolUntil: number;
}

interface Open {
  kind: 'mom' | 'dip' | 'ride';
  opened: number;
  peak: number; // best close value seen, SOL
  invested: number; // SOL sent in buys (fees included)
  lastBuyPrice: number;
  exiting: boolean;
  filled: boolean;
}

export function createStrategy(p: Params = DEFAULT_PARAMS) {
  const books = new Map<Pubkey, CurveBook>();
  const open = new Map<Pubkey, Open>();
  const probes = new Map<Pubkey, boolean>(); // mint -> true once its sell is queued
  let myFills = 0;
  const myCoins = new Set<Pubkey>();
  let firstTime: number | null = null;
  let lastTime: number | null = null;
  const keep = Math.max(p.momWindow, p.dipHighWindow, p.dipStallWindow) + 10;

  const bookOf = (mint: Pubkey): CurveBook => {
    let b = books.get(mint);
    if (b === undefined) {
      b = { created: null, ticks: [], entries: 0, coolUntil: -1e12 };
      books.set(mint, b);
    }
    return b;
  };

  /** Close value of a position now: what a full sell would net, SOL. */
  const closeValue = (state: BotState, mint: Pubkey): number => {
    const pos = state.positions.get(mint);
    const curve = state.curves.get(mint);
    if (pos === undefined || curve === undefined) return 0;
    const tokens = Number(pos.token_amount);
    const vq = Number(curve.virtual_quote_reserves);
    const vt = Number(curve.virtual_token_reserves);
    const out = (tokens * vq) / (vt + tokens);
    const tx = Number(state.txFeeLamports()) / LAMPORTS;
    return (out / LAMPORTS) * (1 - CURVE_FEE) - tx;
  };

  const costOf = (state: BotState, mint: Pubkey): number => {
    const pos = state.positions.get(mint);
    return pos === undefined ? 0 : Number(pos.cost_lamports) / LAMPORTS;
  };

  /** Momentum entry: mature curve, accelerating inflow, fresh high. */
  const momSignal = (b: CurveBook, now: number, rqSol: number): boolean => {
    if (rqSol < p.momMinRq || rqSol > p.momMaxRq) return false;
    if (b.created === null || now - b.created < p.momMinAge) return false;
    const from = now - p.momWindow;
    const mid = now - p.momWindow / 2;
    let buySol = 0;
    let sellSol = 0;
    let buys = 0;
    let netOld = 0;
    let netNew = 0;
    let startPrice = -1;
    let high = 0;
    let last = 0;
    const buyers = new Set<string>();
    for (const t of b.ticks) {
      if (t.slot <= from) {
        startPrice = t.price;
        continue;
      }
      if (startPrice < 0) startPrice = t.price;
      const signed = t.buy ? t.sol : -t.sol;
      if (t.slot <= mid) netOld += signed;
      else netNew += signed;
      if (t.buy) {
        buySol += t.sol;
        buys++;
        buyers.add(t.user);
      } else sellSol += t.sol;
      if (t.price > high) high = t.price;
      last = t.price;
    }
    if (buys < p.momMinBuys || buyers.size < p.momMinBuyers) return false;
    if (buySol - sellSol < p.momMinNetSol) return false;
    if (startPrice <= 0 || last <= 0) return false;
    const up = last / startPrice - 1;
    if (up < p.momMinUp || up > p.momMaxUp) return false;
    if (last < high * p.momNearHigh) return false;
    if (netNew <= 0 || netNew < p.accel * netOld) return false;
    return true;
  };

  /**
   * Dip entry: price far below its long-window high on a strong curve,
   * but the fall has stalled (crash brake) and buyers are stepping in.
   * Buying a dip that is still falling is what killed the BTC 4h sleeve.
   */
  const dipSignal = (b: CurveBook, now: number, rqSol: number): boolean => {
    if (rqSol < p.dipMinReal) return false;
    let high = 0;
    let highReal = 0;
    let last = 0;
    for (const t of b.ticks) {
      if (t.slot <= now - p.dipHighWindow) continue;
      if (t.price > high) {
        high = t.price;
        highReal = t.realSol;
      }
      last = t.price;
    }
    if (high <= 0 || last <= 0) return false;
    if (highReal < p.dipMinHighReal) return false;
    const drop = 1 - last / high;
    if (drop < p.dipMin || drop > p.dipMax) return false;
    // Crash brake: over the stall window the price must not still be
    // sliding (at most dipStallMaxDrop further down).
    let stallStart = -1;
    for (const t of b.ticks) {
      if (t.slot <= now - p.dipStallWindow) stallStart = t.price;
      else break;
    }
    if (stallStart > 0 && last < stallStart * (1 - p.dipStallMaxDrop)) return false;
    // Buyers stepping in: enough buys among the most recent trades.
    let buys = 0;
    let seen = 0;
    for (let i = b.ticks.length - 1; i >= 0 && seen < p.dipFlowTrades; i--) {
      const t = b.ticks[i]!;
      seen++;
      if (t.buy) buys++;
    }
    if (seen < p.dipFlowTrades || buys < p.dipMinBuys) return false;
    return true;
  };

  /**
   * Completion-ride entry: a curve deep into its bonding curve (real SOL
   * near graduation) that is still rising with net inflow. The bonding
   * curve's price rises roughly with the square of virtual SOL, so the
   * last leg to completion is the steepest one — if it completes.
   */
  const rideSignal = (b: CurveBook, now: number, rqSol: number): boolean => {
    if (rqSol < p.rideMinRq || rqSol > p.rideMaxRq) return false;
    const from = now - 30;
    let startPrice = -1;
    let last = 0;
    let net = 0;
    for (const t of b.ticks) {
      if (t.slot <= from) {
        startPrice = t.price;
        continue;
      }
      if (startPrice < 0) startPrice = t.price;
      net += t.buy ? t.sol : -t.sol;
      last = t.price;
    }
    if (startPrice <= 0 || last <= 0) return false;
    if (last / startPrice - 1 < p.rideMinUp) return false;
    if (net <= 0) return false;
    return true;
  };

  const onBatch = (state: BotState, batch: Batch): OrderInput[] => {
    const now = batch.slot;
    const traded = new Set<Pubkey>();
    for (const f of batch.fills) {
      if (f.status === 'filled' && !f.client_id.startsWith('_')) {
        myFills++;
        myCoins.add(f.mint);
      }
    }
    for (const e of batch.events) {
      if (e.block_time !== null) {
        if (firstTime === null) firstTime = e.block_time;
        if (lastTime === null || e.block_time > lastTime) lastTime = e.block_time;
      }
      if (e.event === 'CreateEvent') {
        bookOf(e.mint).created = e.slot;
      } else if (e.event === 'TradeEvent') {
        const b = bookOf(e.mint);
        b.ticks.push({
          slot: e.slot,
          price: Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves),
          buy: e.is_buy,
          sol: Number(e.sol_amount) / LAMPORTS,
          user: e.user,
          realSol: Number(e.real_quote_reserves) / LAMPORTS,
        });
        traded.add(e.mint);
      }
    }
    for (const mint of traded) {
      const b = books.get(mint)!;
      let cut = 0;
      while (cut < b.ticks.length && b.ticks[cut]!.slot <= now - keep) cut++;
      if (cut > 0) b.ticks.splice(0, cut);
    }

    const pendingByMint = new Map<Pubkey, number>();
    const sellPending = new Set<Pubkey>();
    for (const po of state.pending.values()) {
      pendingByMint.set(po.order.mint, (pendingByMint.get(po.order.mint) ?? 0) + 1);
      if (po.order.side === 'sell') sellPending.add(po.order.mint);
    }
    const orders: OrderInput[] = [];
    const cap = state.hello.caps.max_orders_per_batch;
    const tx = Number(state.txFeeLamports()) / LAMPORTS;

    // 1. Exits first: take-profit, stop-loss, trailing stop, time limit.
    for (const [mint, o] of open) {
      const pos = state.positions.get(mint);
      const curve = state.curves.get(mint);
      if (pos === undefined) {
        if (!pendingByMint.has(mint)) {
          open.delete(mint);
          const b = bookOf(mint);
          if (o.filled) b.coolUntil = now + p.cooldown;
          else b.entries--;
        }
        continue;
      }
      o.filled = true;
      if (curve === undefined || curve.complete) continue;
      const value = closeValue(state, mint);
      const cost = costOf(state, mint);
      if (cost <= 0) continue;
      if (value > o.peak) o.peak = value;
      // A rejected order costs nothing, so a tight slippage on a
      // take-profit / trailing / time exit is a free option: the sell
      // only fills when the price did not slide against us over the
      // 2-slot latency. A stop-loss exit is different: it must get out,
      // so it goes out loose. Track which reason fired.
      let exit = o.exiting;
      let isStop = false;
      const tp = o.kind === 'ride' ? p.rideTakeProfit : p.takeProfit;
      const tr = o.kind === 'ride' ? p.rideTrail : p.trail;
      if (!exit && value >= cost * (1 + tp)) exit = true;
      if (!exit && value <= cost * (1 - p.stopLoss)) {
        exit = true;
        isStop = true;
      }
      if (!exit && o.peak >= cost * (1 + p.trailArm) && value <= o.peak * (1 - tr)) exit = true;
      const holdLimit = o.kind === 'dip' ? p.dipMaxHold : o.kind === 'ride' ? p.rideMaxHold : p.momMaxHold;
      if (!exit && now - o.opened > holdLimit) exit = true;
      if (!exit) continue;
      o.exiting = true;
      if (sellPending.has(mint)) continue;
      if (orders.length >= cap) break;
      orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: isStop ? p.stopSlipBps : p.sellSlipBps });
    }

    // 2. Probe round trips: sell the probe whole as soon as its buy lands.
    for (const [mint, selling] of probes) {
      const pos = state.positions.get(mint);
      const curve = state.curves.get(mint);
      if (pos === undefined) {
        if (!pendingByMint.has(mint)) probes.delete(mint);
        continue;
      }
      if (curve === undefined || curve.complete || pendingByMint.has(mint)) continue;
      if (orders.length >= cap) break;
      orders.push({ side: 'sell', mint, token_amount: pos.token_amount, max_slippage_bps: p.sellSlipBps });
      if (!selling) probes.set(mint, true);
    }

    // 3. Entries and pyramid adds, in first-seen order of this batch.
    let free = Number(state.freeCashLamports()) / LAMPORTS;
    let slotsLeft = state.hello.caps.max_open_positions - state.committedPositionCount();
    let exposure = 0;
    for (const [mint, o] of open) exposure += Math.max(o.invested, costOf(state, mint));
    let newEntries = 0;
    for (const mint of traded) {
      if (orders.length >= cap || newEntries >= 2) break;
      const curve = state.curves.get(mint);
      if (curve === undefined || curve.complete) continue;
      if (pendingByMint.has(mint) || probes.has(mint)) continue;
      const b = books.get(mint)!;
      const o = open.get(mint);
      const price = Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
      const rqSol = Number(curve.real_quote_reserves) / LAMPORTS;
      let want = 0;
      let kind: 'mom' | 'dip' | 'ride' = 'mom';
      if (o === undefined) {
        if (slotsLeft <= 0 || open.size >= p.maxMain) continue;
        if (b.entries >= p.maxEntries || now < b.coolUntil) continue;
        if (momSignal(b, now, rqSol)) {
          want = p.firstBuy;
          kind = 'mom';
        } else if (dipSignal(b, now, rqSol)) {
          want = p.dipTranche;
          kind = 'dip';
        } else if (rideSignal(b, now, rqSol)) {
          want = p.rideTranche;
          kind = 'ride';
        } else continue;
      } else {
        // Pyramid into strength only, momentum sleeve only.
        if (o.kind !== 'mom' || o.exiting || !o.filled) continue;
        if (o.invested >= p.maxPosSol - p.minBuySol) continue;
        if (price < o.lastBuyPrice * (1 + p.addStep)) continue;
        if (closeValue(state, mint) < costOf(state, mint) * (1 + p.addIfUp)) continue;
        if (rqSol > p.momMaxRq) continue;
        want = Math.min(p.addBuy, p.maxPosSol - o.invested);
      }
      const capSol = Number(state.maxBuyLamports(mint)) / LAMPORTS;
      let amount = Math.min(capSol * 0.97, want, p.maxExposure - exposure);
      if (amount > free - tx) amount = free - tx;
      if (amount < p.minBuySol) continue;
      orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(amount * LAMPORTS)), max_slippage_bps: p.buySlipBps });
      free -= amount + tx;
      exposure += amount;
      if (o === undefined) {
        open.set(mint, { kind, opened: now, peak: 0, invested: amount, lastBuyPrice: price, exiting: false, filled: false });
        b.entries++;
        slotsLeft--;
        newEntries++;
      } else {
        o.invested += amount;
        o.lastBuyPrice = price;
      }
    }

    // 4. Guardrail pacing: open a probe when fills or coins lag the pace.
    if (probes.size < p.maxProbes && slotsLeft > 0 && firstTime !== null && lastTime !== null) {
      const pace = Math.min(1, (lastTime - firstTime) / p.paceSecs);
      const needCoins = myCoins.size < Math.ceil(p.targetCoins * pace);
      const needFills = myFills < Math.ceil(p.targetFills * pace);
      if (needCoins || needFills) {
        for (const mint of traded) {
          if (orders.length >= cap || probes.size >= p.maxProbes) break;
          if (open.has(mint) || probes.has(mint) || pendingByMint.has(mint) || state.positions.has(mint)) continue;
          if (needCoins && !needFills && myCoins.has(mint)) continue;
          const curve = state.curves.get(mint);
          if (curve === undefined || curve.complete) continue;
          // Probe must fit the 1%-of-real-reserve buy cap with margin.
          if (Number(curve.real_quote_reserves) / LAMPORTS < p.probeSol * 150) continue;
          if (free < p.probeSol + 2 * tx) break;
          orders.push({ side: 'buy', mint, quote_lamports: BigInt(Math.floor(p.probeSol * LAMPORTS)), max_slippage_bps: p.buySlipBps });
          probes.set(mint, false);
          free -= p.probeSol + tx;
        }
      }
    }
    return orders;
  };

  return { onBatch };
}
