/**
 * The pack draw, ported line for line from the program (programs/oxturn/src/pack.rs)
 * so anyone can re-derive a closed night from its seed and the prices it posted.
 */
import { sha256 } from "@noble/hashes/sha2";
import { PublicKey } from "@solana/web3.js";
import {
  CARDS,
  CHASE_BPS,
  COMMONS_BPS,
  JITTER_MAX,
  JITTER_MIN,
  KIND_MAJOR,
  RARES,
  RARES_BPS,
  SEALED_COMMONS,
  SEALED_RARES,
  SEATS,
  TIER,
  USD_DECIMALS,
} from "./constants";
import { Stream, derive } from "./rng";

export interface SlotInfo {
  decimals: number;
  expo: number;
  kind: number;
  priceRaw: bigint;
  active: boolean;
}

export interface DrawnCard {
  slot: number;
  tier: number;
  sealed: boolean;
  amount: bigint;
  value: bigint;
}

export interface DealResult {
  cards: DrawnCard[];
  order: number[];
}

const TAG_WEIGHTS = 1;
const TAG_TOKENS = 2;
const TAG_SHUFFLE = 3;
const TAG_ORDER = 4;
const TOKEN_TRIES = 24;
const USD = 10n ** BigInt(USD_DECIMALS);

export function valueMicros(amount: bigint, decimals: number, priceRaw: bigint, expo: number): bigint {
  return (amount * priceRaw * USD) / 10n ** BigInt(decimals + expo);
}

export function amountForValue(micros: bigint, decimals: number, priceRaw: bigint, expo: number): bigint {
  if (priceRaw === 0n) throw new Error("zero price");
  return (micros * 10n ** BigInt(decimals + expo)) / (priceRaw * USD);
}

export function canonicalTier(i: number): number {
  if (i === 0) return TIER.CHASE;
  if (i <= RARES) return TIER.RARE;
  return TIER.COMMON;
}

export function canonicalSealed(i: number): boolean {
  return i === 0 || (i >= 1 && i <= SEALED_RARES) || (i >= RARES + 1 && i <= RARES + SEALED_COMMONS);
}

function split(n: number, total: bigint, w: Stream): bigint[] {
  const weights: bigint[] = [];
  for (let i = 0; i < n; i++) weights.push(JITTER_MIN + w.below(JITTER_MAX - JITTER_MIN + 1n));
  const sum = weights.reduce((a, b) => a + b, 0n);
  const out: bigint[] = [];
  let given = 0n;
  for (let i = 0; i < n; i++) {
    if (i === n - 1) out.push(total - given);
    else {
      const v = (total * weights[i]) / sum;
      out.push(v);
      given += v;
    }
  }
  return out;
}

function tierValues(seed: Uint8Array, packValue: bigint): bigint[] {
  const share = (bps: bigint) => (packValue * bps) / 10_000n;
  const w = new Stream(seed, TAG_WEIGHTS);
  return [share(CHASE_BPS), ...split(RARES, share(RARES_BPS), w), ...split(CARDS - 1 - RARES, share(COMMONS_BPS), w)];
}

/** Same draw as the program's `pack::deal`. Throws if no token fits a card. */
export function deal(seed: Uint8Array, packValue: bigint, slots: SlotInfo[]): DealResult {
  const values = tierValues(seed, packValue);
  const active = slots.map((s, i) => (s.active && s.priceRaw > 0n ? i : -1)).filter((i) => i >= 0);
  if (active.length === 0) throw new Error("no token fits");
  const majors = active.filter((i) => slots[i].kind === KIND_MAJOR);
  const tokens = new Stream(seed, TAG_TOKENS);
  const canonical: DrawnCard[] = [];
  for (let i = 0; i < CARDS; i++) {
    const t = canonicalTier(i);
    const choices = t === TIER.CHASE && majors.length > 0 ? majors : active;
    let placed: DrawnCard | null = null;
    for (let k = 0; k < TOKEN_TRIES; k++) {
      const s = choices[Number(tokens.below(BigInt(choices.length)))];
      const info = slots[s];
      const amount = amountForValue(values[i], info.decimals, info.priceRaw, info.expo);
      if (amount === 0n) continue;
      placed = { slot: s, tier: t, sealed: canonicalSealed(i), amount, value: valueMicros(amount, info.decimals, info.priceRaw, info.expo) };
      break;
    }
    if (!placed) throw new Error("no token fits");
    canonical.push(placed);
  }
  const cards = [...canonical];
  const shuffle = new Stream(seed, TAG_SHUFFLE);
  for (let i = CARDS - 1; i >= 1; i--) {
    const j = Number(shuffle.below(BigInt(i + 1)));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  const order = Array.from({ length: SEATS }, (_, i) => i);
  const os = new Stream(seed, TAG_ORDER);
  for (let i = SEATS - 1; i >= 1; i--) {
    const j = Number(os.below(BigInt(i + 1)));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return { cards, order };
}

/** Seat on the clock for pick k (0-based) of the snake. */
export function seatForPick(order: number[], k: number): number {
  const round = Math.floor(k / SEATS);
  const pos = k % SEATS;
  return order[round % 2 === 0 ? pos : SEATS - 1 - pos];
}

/** Pick numbers (0-based) a seat gets, in order. */
export function picksOfSeat(order: number[], seat: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < CARDS; k++) if (seatForPick(order, k) === seat) out.push(k);
  return out;
}

export const saltOf = (seed: Uint8Array) => derive(seed, new TextEncoder().encode("salt"));

export interface SealedCard {
  mint: PublicKey;
  amount: bigint;
  tier: number;
  sealed: boolean;
}

export function commitment(table: PublicKey, salt: Uint8Array, order: number[], cards: SealedCard[]): Uint8Array {
  const parts: Uint8Array[] = [new TextEncoder().encode("oxturn-v1"), table.toBytes(), salt, Uint8Array.from(order)];
  for (const c of cards) {
    const amt = new Uint8Array(8);
    new DataView(amt.buffer).setBigUint64(0, c.amount, true);
    parts.push(c.mint.toBytes(), amt, Uint8Array.from([c.tier, c.sealed ? 1 : 0]));
  }
  const len = parts.reduce((a, p) => a + p.length, 0);
  const buf = new Uint8Array(len);
  let o = 0;
  for (const p of parts) {
    buf.set(p, o);
    o += p.length;
  }
  return sha256(buf);
}

/**
 * Odds the Chase is under each still-sealed slab, given what the table shows.
 * Every pack has exactly one Chase and it is always dealt face down, so until it
 * turns up it is equally likely under each unopened slab.
 */
export function chaseOdds(cards: { sealed: boolean; revealed: boolean; tier: number }[]): { found: boolean; perSlab: number; slabsLeft: number } {
  const found = cards.some((c) => c.revealed && c.tier === TIER.CHASE);
  const slabsLeft = cards.filter((c) => c.sealed && !c.revealed).length;
  return { found, slabsLeft, perSlab: found || slabsLeft === 0 ? 0 : 1 / slabsLeft };
}
