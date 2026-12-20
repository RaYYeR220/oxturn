/**
 * The pack draw: structural invariants over 2,000 seeds, plus three pinned
 * deals. Seeds and catalogue are the ones the program's own tests use
 * (programs/oxturn/src/pack.rs: `seed(n)` is n as u64 little-endian in the
 * first 8 bytes, prices from Dec 20), so the pinned deals are the program's
 * output for the same inputs, and any drift in this port fails here.
 *
 *   node --import tsx --test packages/sdk/test/pack.test.ts
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { CARDS, CATALOGUE, COMMONS, KIND_MAJOR, RARES, ROUNDS, SEALED_COMMONS, SEALED_RARES, SEATS, SLABS, TIER } from "../src/constants";
import { canonicalSealed, canonicalTier, chaseOdds, deal, picksOfSeat, seatForPick, type DealResult, type SlotInfo } from "../src/pack";

/** Dec 20: SOL $60.01, BTC $46,470, ETH $1,552.70, BONK $0.0000098, WIF $0.41, JUP $0.22, JTO $0.95, PYTH $0.07, RAY $0.88, POPCAT $0.12. */
const PRICE_RAW: Record<string, bigint> = {
  SOL: 6_001_000_000n,
  BTC: 4_647_000_000_000n,
  ETH: 155_270_000_000n,
  BONK: 98_000n,
  WIF: 41_000_000n,
  JUP: 22_000_000n,
  JTO: 95_000_000n,
  PYTH: 7_000_000n,
  RAY: 88_000_000n,
  POPCAT: 12_000_000n,
};
const catalogue = (): SlotInfo[] => CATALOGUE.map((c) => ({ decimals: c.decimals, expo: c.expo, kind: c.kind, priceRaw: PRICE_RAW[c.symbol], active: true }));

/** $160 of seats at 92%. */
const PACK = 147_200_000n;
/** Token amounts round down: well under a cent per card. */
const ROUNDING_BOUND = BigInt(CARDS) * 10_000n;

function seed(n: number): Uint8Array {
  const s = new Uint8Array(32);
  new DataView(s.buffer).setBigUint64(0, BigInt(n), true);
  return s;
}

/** Canonical JSON of a deal: order, then per table position [slot, tier, sealed, amount, value]. */
function dealJson(d: DealResult): string {
  return JSON.stringify({ order: d.order, cards: d.cards.map((c) => [c.slot, c.tier, c.sealed ? 1 : 0, c.amount.toString(), c.value.toString()]) });
}
const dealHash = (d: DealResult) => createHash("sha256").update(dealJson(d)).digest("hex");

test("every pack has the published shape (2,000 seeds)", () => {
  const cat = catalogue();
  for (let n = 0; n < 2_000; n++) {
    const d = deal(seed(n), PACK, cat);
    assert.equal(d.cards.length, CARDS);
    const count = (t: number) => d.cards.filter((c) => c.tier === t).length;
    assert.equal(count(TIER.CHASE), 1, `seed ${n}: one Chase`);
    assert.equal(count(TIER.RARE), RARES, `seed ${n}: rares`);
    assert.equal(count(TIER.COMMON), COMMONS, `seed ${n}: commons`);

    const sealed = d.cards.filter((c) => c.sealed);
    assert.equal(sealed.length, SLABS, `seed ${n}: slabs`);
    assert.equal(sealed.filter((c) => c.tier === TIER.RARE).length, SEALED_RARES, `seed ${n}: sealed rares`);
    assert.equal(sealed.filter((c) => c.tier === TIER.COMMON).length, SEALED_COMMONS, `seed ${n}: sealed commons`);

    const chase = d.cards.find((c) => c.tier === TIER.CHASE)!;
    assert.ok(chase.sealed, `seed ${n}: the Chase is dealt face down`);
    assert.equal(cat[chase.slot].kind, KIND_MAJOR, `seed ${n}: the Chase is a major`);
    assert.ok(
      d.cards.every((c) => c === chase || c.value < chase.value),
      `seed ${n}: the Chase is the most valuable card`,
    );
    assert.ok(d.cards.every((c) => c.amount > 0n && c.slot >= 0 && c.slot < cat.length), `seed ${n}: every card carries tokens`);

    assert.deepEqual([...d.order].sort(), Array.from({ length: SEATS }, (_, i) => i), `seed ${n}: order is a permutation`);
  }
});

test("pack value is what the table targets, less rounding (2,000 seeds)", () => {
  const cat = catalogue();
  let worst = 0n;
  for (let n = 0; n < 2_000; n++) {
    const d = deal(seed(n), PACK, cat);
    const total = d.cards.reduce((a, c) => a + c.value, 0n);
    assert.ok(total <= PACK, `seed ${n}: total ${total} over target`);
    const lost = PACK - total;
    assert.ok(lost < ROUNDING_BOUND, `seed ${n}: lost ${lost}`);
    if (lost > worst) worst = lost;
    // Tier shares: the Chase carries 30% of the pack, the Rares 30%, the Commons 40%, each less rounding.
    const tierTotal = (t: number) => d.cards.filter((c) => c.tier === t).reduce((a, c) => a + c.value, 0n);
    for (const [t, bps, cards] of [
      [TIER.CHASE, 3_000n, 1n],
      [TIER.RARE, 3_000n, BigInt(RARES)],
      [TIER.COMMON, 4_000n, BigInt(COMMONS)],
    ] as const) {
      const share = (PACK * bps) / 10_000n;
      const got = tierTotal(t);
      assert.ok(got <= share && share - got < cards * 10_000n, `seed ${n}: tier ${t} ${got} vs ${share}`);
    }
  }
  assert.ok(worst > 0n, "flooring should lose something on some seed");
});

test("same inputs give the same deal; any seed change moves it", () => {
  const cat = catalogue();
  assert.equal(dealJson(deal(seed(7), PACK, cat)), dealJson(deal(seed(7), PACK, cat)));
  const seen = new Set<string>();
  for (let n = 0; n < 2_000; n++) seen.add(dealHash(deal(seed(n), PACK, cat)));
  assert.equal(seen.size, 2_000, "2,000 seeds, 2,000 different deals");
});

test("the Chase can land anywhere on the table and any seat can pick first (2,000 seeds)", () => {
  const cat = catalogue();
  const chaseAt = new Array<number>(CARDS).fill(0);
  const firstSeat = new Array<number>(SEATS).fill(0);
  for (let n = 0; n < 2_000; n++) {
    const d = deal(seed(n), PACK, cat);
    chaseAt[d.cards.findIndex((c) => c.tier === TIER.CHASE)]++;
    firstSeat[d.order[0]]++;
  }
  // ~83 per position and 250 per seat; loose bounds, no flakes.
  assert.ok(chaseAt.every((c) => c >= 40 && c <= 135), `chase positions ${chaseAt}`);
  assert.ok(firstSeat.every((c) => c >= 180 && c <= 320), `first seats ${firstSeat}`);
});

test("canonical layout before the shuffle: Chase, Rares, Commons; the first of each dealt face down", () => {
  const tiers = Array.from({ length: CARDS }, (_, i) => canonicalTier(i));
  assert.equal(tiers[0], TIER.CHASE);
  assert.equal(tiers.filter((t) => t === TIER.RARE).length, RARES);
  const sealed = Array.from({ length: CARDS }, (_, i) => canonicalSealed(i));
  assert.deepEqual(
    sealed.flatMap((s, i) => (s ? [i] : [])),
    [0, ...Array.from({ length: SEALED_RARES }, (_, i) => 1 + i), ...Array.from({ length: SEALED_COMMONS }, (_, i) => RARES + 1 + i)],
  );
});

test("snake order turns at both ends and gives every seat three picks", () => {
  const order = [3, 0, 7, 1, 6, 2, 5, 4];
  const picks = Array.from({ length: CARDS }, (_, k) => seatForPick(order, k));
  assert.deepEqual(picks.slice(0, 8), [3, 0, 7, 1, 6, 2, 5, 4]);
  assert.deepEqual(picks.slice(8, 16), [4, 5, 2, 6, 1, 7, 0, 3]);
  assert.deepEqual(picks.slice(16, 24), [3, 0, 7, 1, 6, 2, 5, 4]);
  assert.equal(picks[7], picks[8], "last seat of round one picks twice at the turn");
  assert.equal(picks[15], picks[16], "first seat picks twice at the next turn");
  for (let s = 0; s < SEATS; s++) {
    assert.equal(picks.filter((p) => p === s).length, ROUNDS);
    assert.deepEqual(picksOfSeat(order, s), picks.flatMap((p, k) => (p === s ? [k] : [])));
  }
});

test("Chase odds follow the table: even across unopened slabs until it turns up", () => {
  const table = (opened: number, chaseOpened: boolean) =>
    Array.from({ length: SLABS }, (_, i) => ({ sealed: true, revealed: i < opened, tier: i === 0 && chaseOpened ? TIER.CHASE : TIER.COMMON }));
  assert.deepEqual(chaseOdds(table(0, false)), { found: false, slabsLeft: 6, perSlab: 1 / 6 });
  assert.deepEqual(chaseOdds(table(2, false)), { found: false, slabsLeft: 4, perSlab: 1 / 4 });
  assert.deepEqual(chaseOdds(table(1, true)), { found: true, slabsLeft: 5, perSlab: 0 });
});

/**
 * Pinned deals, with the program's test seeds and catalogue. The hash is
 * sha256 of `dealJson`; `pack::deal(&seed(n), 147_200_000, &catalogue())` from
 * programs/oxturn/src/pack.rs, serialised the same way, gives the same bytes
 * (checked natively for seeds 0–1999 and 2026; all 2,001 deals identical).
 */
const GOLDEN = [
  {
    seed: 0,
    order: [3, 6, 5, 4, 0, 2, 1, 7],
    chase: { position: 4, symbol: "BTC", amount: "95029" },
    sha256: "13d77f6b62a7a296dd0d7907c9ce2e02edbb6fbd19dfade52e269e2a94922a5e",
  },
  {
    seed: 7,
    order: [1, 0, 5, 7, 6, 4, 3, 2],
    chase: { position: 21, symbol: "SOL", amount: "735877353" },
    sha256: "06781bc407e3a4e495c81dc9c02513637795e17d2a9a20718dc949350e56a064",
  },
  {
    seed: 2026,
    order: [7, 3, 1, 0, 2, 4, 5, 6],
    chase: { position: 3, symbol: "ETH", amount: "2844078" },
    sha256: "c982ee8be1648a4decccb23273a73d6e54ea6d7b4141113f576c662c62564e6f",
  },
];

test("pinned deals match the program's draw", () => {
  const cat = catalogue();
  for (const g of GOLDEN) {
    const d = deal(seed(g.seed), PACK, cat);
    const p = d.cards.findIndex((c) => c.tier === TIER.CHASE);
    assert.deepEqual(d.order, g.order, `seed ${g.seed}: order`);
    assert.deepEqual({ position: p, symbol: CATALOGUE[d.cards[p].slot].symbol, amount: d.cards[p].amount.toString() }, g.chase, `seed ${g.seed}: Chase`);
    assert.equal(dealHash(d), g.sha256, `seed ${g.seed}: full deal`);
  }
});
