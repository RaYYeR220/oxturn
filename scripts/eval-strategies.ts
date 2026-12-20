/**
 * Draft strategies and the draft engine behind scripts/eval.ts.
 *
 * A strategy is a pure function of what the table shows: every face-up card
 * with its tier and value, the slab total posted at the deal, and every slab
 * already picked (opened). Values of unopened slabs never reach a strategy; the
 * engine keeps them on the side and only reveals a slab once it is picked.
 */
import { CARDS, COMMONS_BPS, RARES_BPS, SEALED_COMMONS, SEALED_RARES, SEATS, TIER } from "../packages/sdk/src/constants";
import { seatForPick } from "../packages/sdk/src/pack";

/** One dealt night, with values in micro-dollars (exact as JS numbers at these sizes). */
export interface Night {
  index: number;
  value: number[];
  tier: number[];
  sealed: boolean[];
  slot: number[];
  /** order[p] is the seat at draft position p (round one). */
  order: number[];
  /** Sum of all card values: what the table posts at the deal. */
  packValue: number;
  /** Sum of the six slabs' values: posted at the deal. */
  slabsValue: number;
  /** Seat price × seats × RTP, before token amounts round down. */
  packTarget: number;
  /** Per-night words that seed every auxiliary stream (field shuffle, random seats, solo cuts). */
  aux: Uint32Array;
}

/** A card as the table shows it. value and tier are -1 while a slab is unopened. */
export interface PublicCard {
  sealed: boolean;
  picked: boolean;
  by: number;
  value: number;
  tier: number;
}

export interface PublicView {
  /** Pick number, 0-based. */
  pick: number;
  /** Seat on the clock. */
  seat: number;
  order: readonly number[];
  cards: readonly PublicCard[];
  slabsValue: number;
  packTarget: number;
}

export type Strategy = (view: PublicView, rng: Rng) => number;

/** sfc32: small, fast, deterministic. Only drives the random seat, field shuffles and solo cuts. */
export class Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  constructor(a: number, b: number, c: number, d: number) {
    this.a = a >>> 0;
    this.b = b >>> 0;
    this.c = c >>> 0;
    this.d = d >>> 0;
    for (let i = 0; i < 16; i++) this.u32();
  }
  u32(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }
  /** Uniform in [0, n) without modulo bias. */
  int(n: number): number {
    const zone = 0x1_0000_0000 - (0x1_0000_0000 % n);
    for (;;) {
      const v = this.u32();
      if (v < zone) return v % n;
    }
  }
  shuffle<T>(xs: T[]): T[] {
    for (let i = xs.length - 1; i >= 1; i--) {
      const j = this.int(i + 1);
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  }
}

/** Independent stream `id` for a night: field shuffle, a random seat, a solo cut. */
export function streamFor(night: Night, id: number): Rng {
  const w = night.aux;
  return new Rng(w[0] ^ Math.imul(id + 1, 0x9e3779b9), w[1] ^ id, w[2], w[3] ^ Math.imul(id, 0x85ebca6b));
}

// ── What the table shows ──────────────────────────────────────────────────

/** Most valuable face-up card left (leftmost on ties), or -1. */
export function bestFaceUp(v: PublicView, skip = -1): number {
  let best = -1;
  for (let i = 0; i < v.cards.length; i++) {
    const c = v.cards[i];
    if (c.picked || c.sealed || i === skip) continue;
    if (best < 0 || c.value > v.cards[best].value) best = i;
  }
  return best;
}

/** Leftmost unopened slab, or -1. Unopened slabs look identical, so any one will do. */
export function firstSlab(v: PublicView): number {
  for (let i = 0; i < v.cards.length; i++) if (v.cards[i].sealed && !v.cards[i].picked) return i;
  return -1;
}

export interface SlabState {
  /** Unopened slabs. */
  left: number;
  /** Value still under them: posted slab total minus opened slabs. */
  remaining: number;
  /** Average value of an unopened slab. */
  ev: number;
  chaseFound: boolean;
}

export function slabState(v: PublicView): SlabState {
  let left = 0;
  let opened = 0;
  let chaseFound = false;
  for (const c of v.cards) {
    if (!c.sealed) continue;
    if (c.picked) {
      opened += c.value;
      if (c.tier === TIER.CHASE) chaseFound = true;
    } else left++;
  }
  const remaining = v.slabsValue - opened;
  return { left, remaining, ev: left > 0 ? remaining / left : 0, chaseFound };
}

/**
 * What is under the unopened slabs, by tier, from public information only.
 * Tier shares are protocol constants and face-up cards show their tier, so the
 * sealed Rares are worth the Rare share minus the face-up Rares (likewise for
 * Commons), and the Chase is whatever is left of the posted slab total.
 */
export function slabBelief(v: PublicView, s: SlabState): { count: number; mean: number }[] {
  const share = (bps: bigint) => (v.packTarget * Number(bps)) / 10_000;
  let rareKnown = 0;
  let commonKnown = 0;
  let raresOpened = 0;
  let commonsOpened = 0;
  for (const c of v.cards) {
    const visible = !c.sealed || c.picked;
    if (!visible) continue;
    if (c.tier === TIER.RARE) {
      rareKnown += c.value;
      if (c.sealed) raresOpened++;
    } else if (c.tier === TIER.COMMON) {
      commonKnown += c.value;
      if (c.sealed) commonsOpened++;
    }
  }
  const rares = SEALED_RARES - raresOpened;
  const commons = SEALED_COMMONS - commonsOpened;
  let rareSum = rares > 0 ? Math.max(0, share(RARES_BPS) - rareKnown) : 0;
  let commonSum = commons > 0 ? Math.max(0, share(COMMONS_BPS) - commonKnown) : 0;
  const groups: { count: number; mean: number }[] = [];
  if (!s.chaseFound) {
    groups.push({ count: 1, mean: Math.max(0, s.remaining - rareSum - commonSum) });
  } else {
    // No Chase left: rescale so the groups add up to exactly what the table posted.
    const t = rareSum + commonSum;
    const k = t > 0 ? s.remaining / t : 0;
    rareSum *= k;
    commonSum *= k;
  }
  if (rares > 0) groups.push({ count: rares, mean: rareSum / rares });
  if (commons > 0) groups.push({ count: commons, mean: commonSum / commons });
  return groups;
}

// ── Strategies ────────────────────────────────────────────────────────────

const random: Strategy = (v, rng) => {
  const open: number[] = [];
  for (let i = 0; i < v.cards.length; i++) if (!v.cards[i].picked) open.push(i);
  return open[rng.int(open.length)];
};

const greedy: Strategy = (v) => {
  const b = bestFaceUp(v);
  return b >= 0 ? b : firstSlab(v);
};

const slabHunter: Strategy = (v, rng) => {
  const s = slabState(v);
  if (!s.chaseFound && s.left > 0) return firstSlab(v);
  return greedy(v, rng);
};

const ev: Strategy = (v) => {
  const b = bestFaceUp(v);
  const s = slabState(v);
  if (s.left === 0) return b;
  if (b < 0) return firstSlab(v);
  return s.ev > v.cards[b].value ? firstSlab(v) : b;
};

/**
 * ev, but a seat that picks twice in a row at the turn plans both picks.
 * Face-up first: the best card, then the better of the next card and a slab.
 * Slab first: open one, see it, then take the better of the best card and the
 * new slab average. Opening first is worth more whenever what the slab shows
 * could change the second pick.
 */
const evTurn: Strategy = (v, rng) => {
  const next = v.pick + 1;
  if (next >= CARDS || seatForPick(v.order as number[], next) !== v.seat) return ev(v, rng);
  const s = slabState(v);
  const b1 = bestFaceUp(v);
  if (s.left === 0 || b1 < 0) return ev(v, rng);
  const b2 = bestFaceUp(v, b1);
  const f1 = v.cards[b1].value;
  const f2 = b2 >= 0 ? v.cards[b2].value : -Infinity;
  const faceFirst = f1 + Math.max(f2, s.ev);
  let slabFirst = s.ev;
  if (s.left === 1) slabFirst += f1;
  else for (const g of slabBelief(v, s)) slabFirst += (g.count / s.left) * Math.max(f1, (s.remaining - g.mean) / (s.left - 1));
  if (slabFirst > faceFirst) return firstSlab(v);
  if (faceFirst > slabFirst) return b1;
  return ev(v, rng);
};

export const STRATEGIES = {
  random,
  greedy,
  "slab-hunter": slabHunter,
  ev,
  "ev-turn": evTurn,
} as const satisfies Record<string, Strategy>;
export type StrategyName = keyof typeof STRATEGIES;
export const STRATEGY_NAMES = Object.keys(STRATEGIES) as StrategyName[];

// ── The draft ─────────────────────────────────────────────────────────────

export interface DraftResult {
  /** Micro-dollars each seat leaves with. */
  haul: number[];
  /** Card indexes each seat took, in pick order. */
  hand: number[][];
  /** Seat that pulled the Chase, and at which pick (0-based). */
  chaseSeat: number;
  chasePick: number;
  /** Value taken at each pick, and whether it was a slab. */
  pickValue: number[];
  pickSlab: boolean[];
}

/** Runs one snake draft. `seats[s]` plays seat s; `rngs[s]` is its private stream. */
export function runDraft(night: Night, seats: readonly Strategy[], rngs: readonly Rng[]): DraftResult {
  const cards: PublicCard[] = night.value.map((value, i) =>
    night.sealed[i] ? { sealed: true, picked: false, by: -1, value: -1, tier: -1 } : { sealed: false, picked: false, by: -1, value, tier: night.tier[i] },
  );
  const haul = new Array<number>(SEATS).fill(0);
  const hand: number[][] = Array.from({ length: SEATS }, () => []);
  const pickValue: number[] = [];
  const pickSlab: boolean[] = [];
  let chaseSeat = -1;
  let chasePick = -1;
  for (let k = 0; k < CARDS; k++) {
    const seat = seatForPick(night.order, k);
    const view: PublicView = { pick: k, seat, order: night.order, cards, slabsValue: night.slabsValue, packTarget: night.packTarget };
    const i = seats[seat](view, rngs[seat]);
    if (!Number.isInteger(i) || i < 0 || i >= CARDS || cards[i].picked) throw new Error(`night ${night.index}: seat ${seat} made an illegal pick ${i} at ${k}`);
    const c = cards[i];
    c.picked = true;
    c.by = seat;
    if (c.sealed) {
      c.value = night.value[i];
      c.tier = night.tier[i];
    }
    haul[seat] += night.value[i];
    hand[seat].push(i);
    pickValue.push(night.value[i]);
    pickSlab.push(c.sealed);
    if (night.tier[i] === TIER.CHASE) {
      chaseSeat = seat;
      chasePick = k;
    }
  }
  return { haul, hand, chaseSeat, chasePick, pickValue, pickSlab };
}
