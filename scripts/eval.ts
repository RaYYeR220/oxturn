/**
 * Draft-night evaluation: what a seat is worth under each way of picking, how
 * much the draft position matters, and how a seat compares with buying one $20
 * pack alone. Every night is dealt by the SDK's port of the program's pack draw.
 *
 *   node --import tsx scripts/eval.ts
 *
 * Env: EVAL_NIGHTS (default 20000), EVAL_OUT (default results/).
 * Writes eval-draft.json and the results section of eval-draft.md; the
 * pre-registered section of the .md is read, never rewritten.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { CARDS, CATALOGUE, CHASE_BPS, COMMONS, COMMONS_BPS, KIND_MAJOR, RARES, RARES_BPS, SEALED_COMMONS, SEALED_RARES, SEATS, SLABS, TIER } from "../packages/sdk/src/constants";
import { deal, seatForPick, type SlotInfo } from "../packages/sdk/src/pack";
import { STRATEGIES, STRATEGY_NAMES, runDraft, streamFor, type Night, type Rng, type Strategy, type StrategyName } from "./eval-strategies";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NIGHTS = Number(process.env.EVAL_NIGHTS ?? 20_000);
const OUT = path.resolve(ROOT, process.env.EVAL_OUT ?? "results");
const TEMPLATE = path.join(ROOT, "results/eval-draft.md");

const USD = 1_000_000;
const SEAT_PRICE = 20 * USD;
const RTP_BPS = 9_200;
const PACK_TARGET = (SEAT_PRICE * SEATS * RTP_BPS) / 10_000; // $147.20
const AVERAGE_SEAT = PACK_TARGET / SEATS; // $18.40
const SOLO_CHASE_RATE = 3 / CARDS; // a random 3-card cut holds the Chase 1 time in 8
/** Token amounts round down; well under a cent per card. */
const ROUNDING_BOUND = CARDS * 10_000;

/** Dec 20 prices, as posted by the oracle: raw integers with each feed's exponent. */
const PRICES_USD: Record<string, string> = {
  SOL: "60.01",
  BTC: "46470",
  ETH: "1552.70",
  BONK: "0.0000098",
  WIF: "0.41",
  JUP: "0.22",
  JTO: "0.95",
  PYTH: "0.07",
  RAY: "0.88",
  POPCAT: "0.12",
};

function rawPrice(usd: string, expo: number): bigint {
  const [int, frac = ""] = usd.split(".");
  if (frac.length > expo) throw new Error(`${usd} has more digits than expo ${expo}`);
  return BigInt(int + frac.padEnd(expo, "0"));
}

const SLOTS: SlotInfo[] = CATALOGUE.map((c) => ({ decimals: c.decimals, expo: c.expo, kind: c.kind, priceRaw: rawPrice(PRICES_USD[c.symbol], c.expo), active: true }));

const MIXED_FIELD: StrategyName[] = ["greedy", "greedy", "ev", "ev", "slab-hunter", "slab-hunter", "random"];
const FIELDS = {
  mixed: { label: "mixed (2 greedy, 2 ev, 2 slab-hunter, 1 random)", field: (night: Night) => streamFor(night, 1).shuffle([...MIXED_FIELD]) },
  "all-greedy": { label: "all-greedy (7 greedy)", field: () => new Array<StrategyName>(SEATS - 1).fill("greedy") },
} as const;
type FieldName = keyof typeof FIELDS;

// ── Nights ────────────────────────────────────────────────────────────────

function nightSeed(i: number): Buffer {
  const le = Buffer.alloc(8);
  le.writeBigUInt64LE(BigInt(i));
  return createHash("sha256").update("oxturn-eval").update(le).digest();
}

const sanity = {
  nights: 0,
  drafts: 0,
  shapeViolations: 0,
  settleViolations: 0,
  minRounding: Infinity,
  maxRounding: 0,
  sumRounding: 0,
  chaseSymbols: {} as Record<string, number>,
  firstViolations: [] as string[],
};

function violation(kind: "shapeViolations" | "settleViolations", msg: string) {
  sanity[kind]++;
  if (sanity.firstViolations.length < 10) sanity.firstViolations.push(msg);
}

function buildNight(i: number): Night {
  const seed = nightSeed(i);
  const d = deal(seed, BigInt(PACK_TARGET), SLOTS);
  const aux = createHash("sha256").update(seed).update("eval-aux").digest();
  const night: Night = {
    index: i,
    value: d.cards.map((c) => Number(c.value)),
    tier: d.cards.map((c) => c.tier),
    sealed: d.cards.map((c) => c.sealed),
    slot: d.cards.map((c) => c.slot),
    order: d.order,
    packValue: 0,
    slabsValue: 0,
    packTarget: PACK_TARGET,
    aux: new Uint32Array(Array.from({ length: 8 }, (_, w) => aux.readUInt32LE(w * 4))),
  };
  for (let c = 0; c < CARDS; c++) {
    night.packValue += night.value[c];
    if (night.sealed[c]) night.slabsValue += night.value[c];
  }
  checkDeal(night);
  return night;
}

function checkDeal(n: Night) {
  sanity.nights++;
  const count = (t: number) => n.tier.filter((x) => x === t).length;
  const chase = n.tier.indexOf(TIER.CHASE);
  const sealedRares = n.tier.filter((t, c) => t === TIER.RARE && n.sealed[c]).length;
  const sealedCommons = n.tier.filter((t, c) => t === TIER.COMMON && n.sealed[c]).length;
  const problems: string[] = [];
  if (count(TIER.CHASE) !== 1 || count(TIER.RARE) !== RARES || count(TIER.COMMON) !== COMMONS) problems.push("tier counts");
  if (n.sealed.filter(Boolean).length !== SLABS || sealedRares !== SEALED_RARES || sealedCommons !== SEALED_COMMONS) problems.push("sealed set");
  if (chase < 0 || !n.sealed[chase]) problems.push("Chase not sealed");
  else {
    if (SLOTS[n.slot[chase]].kind !== KIND_MAJOR) problems.push("Chase not a major");
    if (n.value.some((v, c) => c !== chase && v >= n.value[chase])) problems.push("Chase not the top card");
    const sym = CATALOGUE[n.slot[chase]].symbol;
    sanity.chaseSymbols[sym] = (sanity.chaseSymbols[sym] ?? 0) + 1;
  }
  if (new Set(n.order).size !== SEATS) problems.push("seat order");
  const rounding = PACK_TARGET - n.packValue;
  if (rounding < 0 || rounding >= ROUNDING_BOUND) problems.push(`rounding ${rounding}`);
  sanity.minRounding = Math.min(sanity.minRounding, rounding);
  sanity.maxRounding = Math.max(sanity.maxRounding, rounding);
  sanity.sumRounding += rounding;
  if (problems.length) violation("shapeViolations", `night ${n.index}: ${problems.join(", ")}`);
}

/** Every draft: each seat leaves with three cards, every card goes once, hauls add up to the posted pack value. */
function draft(night: Night, seats: Strategy[]) {
  const rngs: Rng[] = Array.from({ length: SEATS }, (_, s) => streamFor(night, 100 + s));
  const r = runDraft(night, seats, rngs);
  sanity.drafts++;
  const taken = new Set(r.hand.flat());
  const total = r.haul.reduce((a, b) => a + b, 0);
  if (r.hand.some((h) => h.length !== 3) || taken.size !== CARDS || total !== night.packValue || r.chaseSeat < 0) {
    violation("settleViolations", `night ${night.index}: hands ${r.hand.map((h) => h.length).join("/")}, total ${total} vs ${night.packValue}`);
  }
  return r;
}

// ── Stats ─────────────────────────────────────────────────────────────────

interface Summary {
  n: number;
  mean: number;
  ci95: [number, number];
  median: number;
  sd: number;
  p10: number;
  p90: number;
  min: number;
  max: number;
  pAtLeastPaid: number;
  pAtLeastPaidCi95: [number, number];
  chaseRate: number;
  chaseRateCi95: [number, number];
}

const r4 = (x: number) => Math.round(x * 1e4) / 1e4;
const r5 = (x: number) => Math.round(x * 1e5) / 1e5;

function quantile(sorted: Float64Array, q: number) {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

function proportion(hits: number, n: number): [number, [number, number]] {
  const p = hits / n;
  const h = 1.96 * Math.sqrt((p * (1 - p)) / n);
  return [r5(p), [r5(Math.max(0, p - h)), r5(Math.min(1, p + h))]];
}

/** Hauls in micro-dollars in, dollars out. */
function summarize(haul: Float64Array, chase: Uint8Array): Summary {
  const n = haul.length;
  let sum = 0;
  let paid = 0;
  let chases = 0;
  for (let i = 0; i < n; i++) {
    sum += haul[i];
    if (haul[i] >= SEAT_PRICE) paid++;
    chases += chase[i];
  }
  const mean = sum / n;
  let ss = 0;
  for (let i = 0; i < n; i++) ss += (haul[i] - mean) ** 2;
  const sd = Math.sqrt(ss / (n - 1));
  const half = (1.96 * sd) / Math.sqrt(n);
  const sorted = Float64Array.from(haul).sort();
  const [pPaid, pPaidCi] = proportion(paid, n);
  const [pChase, pChaseCi] = proportion(chases, n);
  return {
    n,
    mean: r4(mean / USD),
    ci95: [r4((mean - half) / USD), r4((mean + half) / USD)],
    median: r4(quantile(sorted, 0.5) / USD),
    sd: r4(sd / USD),
    p10: r4(quantile(sorted, 0.1) / USD),
    p90: r4(quantile(sorted, 0.9) / USD),
    min: r4(sorted[0] / USD),
    max: r4(sorted[n - 1] / USD),
    pAtLeastPaid: pPaid,
    pAtLeastPaidCi95: pPaidCi,
    chaseRate: pChase,
    chaseRateCi95: pChaseCi,
  };
}

interface Paired {
  n: number;
  meanDiff: number;
  /** Unrounded, for the pre-registered sign checks. */
  meanDiffExact: number;
  ci95: [number, number];
  /** Share of nights where the two hauls differ at all. */
  nightsDiffering: number;
}

function paired(a: Float64Array, b: Float64Array): Paired {
  const n = a.length;
  let sum = 0;
  let differ = 0;
  for (let i = 0; i < n; i++) {
    sum += a[i] - b[i];
    if (a[i] !== b[i]) differ++;
  }
  const mean = sum / n;
  let ss = 0;
  for (let i = 0; i < n; i++) ss += (a[i] - b[i] - mean) ** 2;
  const half = (1.96 * Math.sqrt(ss / (n - 1))) / Math.sqrt(n);
  return { n, meanDiff: r4(mean / USD), meanDiffExact: mean / USD, ci95: [r4((mean - half) / USD), r4((mean + half) / USD)], nightsDiffering: r5(differ / n) };
}

// ── Experiments ───────────────────────────────────────────────────────────

interface Sample {
  haul: Float64Array;
  chase: Uint8Array;
}
const sample = (n: number): Sample => ({ haul: new Float64Array(n), chase: new Uint8Array(n) });

/** One seat plays X, rotated through all eight draft positions; the other seven play the field. */
function headToHead(nights: Night[], fieldName: FieldName) {
  const out = {} as Record<StrategyName, { all: Sample; byPosition: number[][] }>;
  for (const name of STRATEGY_NAMES) {
    const all = sample(nights.length);
    const byPosition = Array.from({ length: SEATS }, () => [0, 0]); // [sum, n]
    for (const night of nights) {
      const p = night.index % SEATS;
      const subject = night.order[p];
      const field = FIELDS[fieldName].field(night);
      const seats: Strategy[] = new Array(SEATS);
      let f = 0;
      for (let q = 0; q < SEATS; q++) seats[night.order[q]] = q === p ? STRATEGIES[name] : STRATEGIES[field[f++]];
      const r = draft(night, seats);
      const i = night.index - nights[0].index;
      all.haul[i] = r.haul[subject];
      all.chase[i] = r.chaseSeat === subject ? 1 : 0;
      byPosition[p][0] += r.haul[subject];
      byPosition[p][1]++;
    }
    out[name] = { all, byPosition };
  }
  return out;
}

/** Every seat plays ev; then ev-turn is swapped into each turn seat in turn. */
function positions(nights: Night[]) {
  const n = nights.length;
  const byPos = Array.from({ length: SEATS }, () => sample(n));
  const pickSum = new Array<number>(CARDS).fill(0);
  const pickSlabs = new Array<number>(CARDS).fill(0);
  const pickChase = new Array<number>(CARDS).fill(0);
  const turnPremium = new Float64Array(n);
  const allEv: Strategy[] = new Array(SEATS).fill(STRATEGIES.ev);
  for (const [i, night] of nights.entries()) {
    const r = draft(night, allEv);
    for (let p = 0; p < SEATS; p++) {
      const s = night.order[p];
      byPos[p].haul[i] = r.haul[s];
      byPos[p].chase[i] = r.chaseSeat === s ? 1 : 0;
    }
    for (let k = 0; k < CARDS; k++) {
      pickSum[k] += r.pickValue[k];
      if (r.pickSlab[k]) pickSlabs[k]++;
    }
    pickChase[r.chasePick]++;
    let middle = 0;
    for (let p = 1; p < SEATS - 1; p++) middle += r.haul[night.order[p]];
    turnPremium[i] = (r.haul[night.order[0]] + r.haul[night.order[SEATS - 1]]) / 2 - middle / (SEATS - 2);
  }
  const turnSeats = [0, SEATS - 1].map((p) => {
    const planned = new Float64Array(n);
    for (const [i, night] of nights.entries()) {
      const seats = [...allEv];
      seats[night.order[p]] = STRATEGIES["ev-turn"];
      planned[i] = draft(night, seats).haul[night.order[p]];
    }
    return { position: p + 1, picks: picksAt(p), evTurn: summarize(planned, new Uint8Array(n)), gainOverEv: paired(planned, byPos[p].haul) };
  });
  const premium = summarizeDiff(turnPremium);
  // Each turn seat against the seat next to it in the order, same night.
  const vsNeighbour = [
    { position: SEATS, neighbour: SEATS - 1, ...paired(byPos[SEATS - 1].haul, byPos[SEATS - 2].haul) },
    { position: 1, neighbour: 2, ...paired(byPos[0].haul, byPos[1].haul) },
  ];
  return { byPos, pickSum, pickSlabs, pickChase, turnSeats, premium, vsNeighbour };
}

function summarizeDiff(xs: Float64Array) {
  const n = xs.length;
  const mean = xs.reduce((a, b) => a + b, 0) / n;
  let ss = 0;
  for (const x of xs) ss += (x - mean) ** 2;
  const half = (1.96 * Math.sqrt(ss / (n - 1))) / Math.sqrt(n);
  return { n, mean: r4(mean / USD), ci95: [r4((mean - half) / USD), r4((mean + half) / USD)] as [number, number] };
}

/** Draft position p sits at seat p. */
const IDENTITY = Array.from({ length: SEATS }, (_, q) => q);

/** 1-based pick numbers a draft position gets. */
function picksAt(p: number): number[] {
  const out: number[] = [];
  for (let k = 0; k < CARDS; k++) if (seatForPick(IDENTITY, k) === p) out.push(k + 1);
  return out;
}

/** Buying one $20 pack alone: the same 24 cards cut into eight random 3-card hands, no draft. */
function solo(nights: Night[]) {
  const s = sample(nights.length * SEATS);
  let j = 0;
  for (const night of nights) {
    const cut = streamFor(night, 2).shuffle(Array.from({ length: CARDS }, (_, c) => c));
    for (let h = 0; h < SEATS; h++) {
      let haul = 0;
      let chase = 0;
      for (const c of cut.slice(h * 3, h * 3 + 3)) {
        haul += night.value[c];
        if (night.tier[c] === TIER.CHASE) chase = 1;
      }
      s.haul[j] = haul;
      s.chase[j] = chase;
      j++;
    }
  }
  return s;
}

function pool(samples: Sample[]): Sample {
  const n = samples.reduce((a, s) => a + s.haul.length, 0);
  const out = sample(n);
  let o = 0;
  for (const s of samples) {
    out.haul.set(s.haul, o);
    out.chase.set(s.chase, o);
    o += s.haul.length;
  }
  return out;
}

// ── Run ───────────────────────────────────────────────────────────────────

const t0 = performance.now();
const nights = Array.from({ length: NIGHTS }, (_, i) => buildNight(i));
const tDeal = performance.now();

const h2hRaw = { mixed: headToHead(nights, "mixed"), "all-greedy": headToHead(nights, "all-greedy") };
const pos = positions(nights);
const soloSample = solo(nights);
const tSim = performance.now();

const headToHeadOut = Object.fromEntries(
  (Object.keys(FIELDS) as FieldName[]).map((field) => {
    const raw = h2hRaw[field];
    const strategies = Object.fromEntries(
      STRATEGY_NAMES.map((name) => [
        name,
        {
          ...summarize(raw[name].all.haul, raw[name].all.chase),
          vsGreedy: paired(raw[name].all.haul, raw.greedy.all.haul),
          vsRandom: paired(raw[name].all.haul, raw.random.all.haul),
          meanByPosition: raw[name].byPosition.map(([sum, n]) => r4(sum / n / USD)),
        },
      ]),
    ) as Record<StrategyName, Summary & { vsGreedy: Paired; vsRandom: Paired; meanByPosition: number[] }>;
    return [field, { field: FIELDS[field].label, strategies, evTurnVsEv: paired(raw["ev-turn"].all.haul, raw.ev.all.haul) }];
  }),
) as Record<FieldName, { field: string; strategies: Record<StrategyName, Summary & { vsGreedy: Paired; vsRandom: Paired; meanByPosition: number[] }>; evTurnVsEv: Paired }>;

const byPosition = pos.byPos.map((s, p) => ({ position: p + 1, picks: picksAt(p), ...summarize(s.haul, s.chase) }));
const pooled = pool(pos.byPos);
const pooledSeat = summarize(pooled.haul, pooled.chase);
const soloSummary = summarize(soloSample.haul, soloSample.chase);
const means = byPosition.map((b) => b.mean);
const best = byPosition[means.indexOf(Math.max(...means))];
const worst = byPosition[means.indexOf(Math.min(...means))];

const positionsOut = {
  field: "all-ev (8 ev)",
  byPosition,
  spread: r4(best.mean - worst.mean),
  turnSeatPremium: { ...pos.premium, note: "per night: mean haul of positions 1 and 8 (who pick twice in a row at a turn) minus mean haul of positions 2-7" },
  turnSeatVsNeighbour: pos.vsNeighbour,
  planningTheTurn: pos.turnSeats,
  pickCurve: pos.pickSum.map((sum, k) => ({
    pick: k + 1,
    position: seatForPick(IDENTITY, k) + 1,
    meanValue: r4(sum / NIGHTS / USD),
    slabRate: r5(pos.pickSlabs[k] / NIGHTS),
    chaseRate: r5(pos.pickChase[k] / NIGHTS),
  })),
};

const soloOut = {
  definition: "the same 24-card pack cut into eight random 3-card hands with no draft; expected value 3/24 of the pack = 92% of $20",
  packs: soloSummary.n,
  ...soloSummary,
  draftSeats: {
    "average seat, all-ev table": pooledSeat,
    [`best position (${best.position}), all-ev table`]: summarizeFrom(best),
    [`worst position (${worst.position}), all-ev table`]: summarizeFrom(worst),
    ...Object.fromEntries(STRATEGY_NAMES.map((n) => [`${n}, mixed field`, headToHeadOut.mixed.strategies[n]])),
  },
};

function summarizeFrom({ position, picks, ...s }: (typeof byPosition)[number]): Summary {
  void position;
  void picks;
  return s;
}

// ── Pre-registered checks ─────────────────────────────────────────────────

const H = headToHeadOut;
const both = (f: (field: FieldName) => boolean) => (Object.keys(FIELDS) as FieldName[]).every(f);
const money = (x: number) => `${x < 0 ? "−" : ""}$${Math.abs(x).toFixed(2)}`;
const pct = (p: number) => `${(p * 100).toFixed(1)}%`;
const ciMoney = (c: [number, number]) => `${money(c[0])} to ${money(c[1])}`;
const ciPct = (c: [number, number]) => `${pct(c[0])} to ${pct(c[1])}`;
const perField = (f: (field: FieldName) => string) => `mixed: ${f("mixed")}; all-greedy: ${f("all-greedy")}`;
const chaseLeader = (field: FieldName) => STRATEGY_NAMES.reduce((a, b) => (H[field].strategies[b].chaseRate > H[field].strategies[a].chaseRate ? b : a));
const informed: StrategyName[] = ["greedy", "slab-hunter", "ev", "ev-turn"];

const checks: Record<string, { pass: boolean; observed: string }> = {
  P1: {
    pass: both((f) => H[f].strategies.ev.vsGreedy.ci95[0] > 0),
    observed: perField((f) => `ev − greedy ${money(H[f].strategies.ev.vsGreedy.meanDiff)} (CI ${ciMoney(H[f].strategies.ev.vsGreedy.ci95)})`),
  },
  P2: {
    pass: both((f) => H[f].evTurnVsEv.meanDiffExact >= 0),
    observed: perField((f) => `ev-turn − ev ${money(H[f].evTurnVsEv.meanDiff)} (CI ${ciMoney(H[f].evTurnVsEv.ci95)})`),
  },
  P3: {
    pass: both((f) => informed.every((n) => H[f].strategies[n].vsRandom.ci95[0] > 0)),
    observed: perField((f) => `smallest gap over random ${money(Math.min(...informed.map((n) => H[f].strategies[n].vsRandom.ci95[0])))} (lower CI bound)`),
  },
  P4: {
    pass: both((f) => chaseLeader(f) === "slab-hunter"),
    observed: perField((f) => `${chaseLeader(f)} ${pct(H[f].strategies[chaseLeader(f)].chaseRate)}`),
  },
  P5: {
    pass: both((f) => H[f].strategies["slab-hunter"].sd > H[f].strategies.greedy.sd),
    observed: perField((f) => `slab-hunter ${money(H[f].strategies["slab-hunter"].sd)} vs greedy ${money(H[f].strategies.greedy.sd)}`),
  },
  P6: {
    pass: both((f) => H[f].strategies.ev.ci95[0] > AVERAGE_SEAT / USD),
    observed: perField((f) => `ev ${money(H[f].strategies.ev.mean)} (CI ${ciMoney(H[f].strategies.ev.ci95)})`),
  },
  P7: {
    pass: byPosition[6].chaseRate < byPosition[0].chaseRate && byPosition[7].chaseRate < byPosition[0].chaseRate,
    observed: `position 1 ${pct(byPosition[0].chaseRate)}, 7 ${pct(byPosition[6].chaseRate)}, 8 ${pct(byPosition[7].chaseRate)}`,
  },
  P8: {
    pass: positionsOut.spread > 1,
    observed: `best position ${best.position} ${money(best.mean)}, worst position ${worst.position} ${money(worst.mean)}, spread ${money(positionsOut.spread)}`,
  },
  P9: {
    pass: pos.turnSeats.every((t) => t.gainOverEv.meanDiffExact >= 0),
    observed: pos.turnSeats.map((t) => `position ${t.position} ${money(t.gainOverEv.meanDiff)} (CI ${ciMoney(t.gainOverEv.ci95)})`).join("; "),
  },
  P10: {
    pass:
      soloSummary.ci95[0] <= AVERAGE_SEAT / USD &&
      soloSummary.ci95[1] >= AVERAGE_SEAT / USD &&
      soloSummary.chaseRateCi95[0] <= SOLO_CHASE_RATE &&
      soloSummary.chaseRateCi95[1] >= SOLO_CHASE_RATE,
    observed: `mean ${money(soloSummary.mean)} (CI ${ciMoney(soloSummary.ci95)}), Chase ${pct(soloSummary.chaseRate)} (CI ${ciPct(soloSummary.chaseRateCi95)})`,
  },
  P11: {
    pass: H.mixed.strategies["slab-hunter"].chaseRateCi95[0] > SOLO_CHASE_RATE,
    observed: `${pct(H.mixed.strategies["slab-hunter"].chaseRate)} (CI ${ciPct(H.mixed.strategies["slab-hunter"].chaseRateCi95)})`,
  },
  P12: {
    pass: sanity.shapeViolations === 0 && sanity.settleViolations === 0 && sanity.maxRounding < ROUNDING_BOUND,
    observed: `${sanity.nights.toLocaleString("en-US")} deals and ${sanity.drafts.toLocaleString("en-US")} drafts checked, ${sanity.shapeViolations + sanity.settleViolations} violations; rounding ${sanity.minRounding}–${sanity.maxRounding} micro-dollars`,
  },
};

const template = fs.readFileSync(TEMPLATE, "utf8");
const START = "<!-- results:start -->";
const END = "<!-- results:end -->";
const [head, rest] = template.split(START);
const tail = rest?.split(END)[1] ?? "\n";
const preregistered = [...head.matchAll(/^\| (P\d+) \| (.+?) \| (.+?) \|$/gm)].map(([, id, claim, test]) => ({ id, claim, test, ...checks[id] }));
if (preregistered.length !== Object.keys(checks).length || preregistered.some((p) => p.pass === undefined)) throw new Error("pre-registered table and checks disagree");

const tEnd = performance.now();
const runtime = {
  node: process.version,
  dealSeconds: r4((tDeal - t0) / 1000),
  simulateSeconds: r4((tSim - tDeal) / 1000),
  totalSeconds: r4((tEnd - t0) / 1000),
  drafts: sanity.drafts,
};

const json = {
  generatedBy: "scripts/eval.ts",
  config: {
    nights: NIGHTS,
    seed: 'sha256("oxturn-eval" || le64(i)) for night i',
    seatPriceUsd: SEAT_PRICE / USD,
    seats: SEATS,
    rtpBps: RTP_BPS,
    packTargetUsd: PACK_TARGET / USD,
    averageSeatUsd: AVERAGE_SEAT / USD,
    pack: { cards: CARDS, chaseBps: Number(CHASE_BPS), raresBps: Number(RARES_BPS), commonsBps: Number(COMMONS_BPS), rares: RARES, commons: COMMONS, slabs: SLABS, sealedRares: SEALED_RARES, sealedCommons: SEALED_COMMONS },
    prices: CATALOGUE.map((c, s) => ({ symbol: c.symbol, usd: PRICES_USD[c.symbol], priceRaw: SLOTS[s].priceRaw.toString(), expo: c.expo, decimals: c.decimals, kind: c.kind })),
    strategies: STRATEGY_NAMES,
    fields: Object.fromEntries((Object.keys(FIELDS) as FieldName[]).map((f) => [f, FIELDS[f].label])),
    subjectRotation: "night i: the seat under test sits at draft position (i mod 8) + 1",
  },
  preregistered,
  headToHead: headToHeadOut,
  positions: positionsOut,
  solo: soloOut,
  sanity: {
    nights: sanity.nights,
    drafts: sanity.drafts,
    violations: sanity.shapeViolations + sanity.settleViolations,
    firstViolations: sanity.firstViolations,
    roundingMicros: { min: sanity.minRounding, max: sanity.maxRounding, mean: r4(sanity.sumRounding / sanity.nights), bound: ROUNDING_BOUND },
    chaseBySymbol: sanity.chaseSymbols,
  },
  runtime,
};

// ── Markdown ──────────────────────────────────────────────────────────────

const row = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const strategyTable = (field: FieldName) => {
  const lines = [
    row(["Strategy", "Mean", "95% CI", "Median", "Std dev", "P(haul ≥ $20)", "Chase rate", "vs greedy, paired (95% CI)"]),
    row(["---", "---:", "---:", "---:", "---:", "---:", "---:", "---:"]),
  ];
  for (const n of STRATEGY_NAMES) {
    const s = H[field].strategies[n];
    lines.push(
      row([
        `\`${n}\``,
        money(s.mean),
        ciMoney(s.ci95),
        money(s.median),
        money(s.sd),
        pct(s.pAtLeastPaid),
        pct(s.chaseRate),
        n === "greedy" ? "—" : `${s.vsGreedy.meanDiff >= 0 ? "+" : ""}${money(s.vsGreedy.meanDiff)} (${ciMoney(s.vsGreedy.ci95)})`,
      ]),
    );
  }
  return lines.join("\n");
};

const positionTable = [
  row(["Position", "Picks", "Mean", "95% CI", "Median", "P(haul ≥ $20)", "Chase rate"]),
  row(["---", "---", "---:", "---:", "---:", "---:", "---:"]),
  ...byPosition.map((b) => row([b.position, b.picks.join(", "), money(b.mean), ciMoney(b.ci95), money(b.median), pct(b.pAtLeastPaid), pct(b.chaseRate)])),
].join("\n");

const soloRows: [string, Summary][] = [
  ["Solo $20 pack", soloSummary],
  ["Draft seat, all-ev table (any position)", pooledSeat],
  [`Draft seat, all-ev table, position ${best.position} (best)`, summarizeFrom(best)],
  [`Draft seat, all-ev table, position ${worst.position} (worst)`, summarizeFrom(worst)],
  ...STRATEGY_NAMES.map((n) => [`Draft seat, \`${n}\` vs mixed field`, H.mixed.strategies[n]] as [string, Summary]),
];
const soloTable = [
  row(["Seat", "Mean", "Median", "Std dev", "P(haul ≥ $20)", "Chase rate", "10th–90th pct", "Best haul"]),
  row(["---", "---:", "---:", "---:", "---:", "---:", "---:", "---:"]),
  ...soloRows.map(([label, s]) => row([label, money(s.mean), money(s.median), money(s.sd), pct(s.pAtLeastPaid), pct(s.chaseRate), `${money(s.p10)}–${money(s.p90)}`, money(s.max)])),
].join("\n");

const results = `
## Results

${NIGHTS.toLocaleString("en-US")} nights, ${sanity.drafts.toLocaleString("en-US")} simulated drafts. Money is what a seat leaves with, valued at the deal prices. 95% CIs are normal-approximation; "paired" compares two strategies in the same seat on the same night.

### Pre-registered: outcome

${[row(["#", "Claim", "Outcome", "Observed"]), row(["---", "---", "---", "---"]), ...preregistered.map((p) => row([p.id, p.claim, p.pass ? "**holds**" : "**fails**", p.observed]))].join("\n")}

### 1. Head to head

Against the mixed field:

${strategyTable("mixed")}

Against an all-greedy field:

${strategyTable("all-greedy")}

### 2. Draft position (all-ev table)

${positionTable}

- Spread between the best and worst position: ${money(positionsOut.spread)}.
- Picking twice in a row at a turn, against the seat next door on the same night: ${pos.vsNeighbour.map((v) => `position ${v.position} vs ${v.neighbour} ${v.meanDiff >= 0 ? "+" : ""}${money(v.meanDiff)} (95% CI ${ciMoney(v.ci95)})`).join(", ")}. Positions 1 and 8 together against 2–7: ${pos.premium.mean >= 0 ? "+" : ""}${money(pos.premium.mean)} a night (95% CI ${ciMoney(pos.premium.ci95)}).
- Planning that double pick (\`ev-turn\` in place of \`ev\`): ${pos.turnSeats.map((t) => `position ${t.position} ${t.gainOverEv.meanDiff >= 0 ? "+" : ""}${money(t.gainOverEv.meanDiff)} (95% CI ${ciMoney(t.gainOverEv.ci95)}; changes the haul on ${pct(t.gainOverEv.nightsDiffering)} of nights)`).join(", ")}.

### 3. A draft seat against buying one $20 pack alone

${soloTable}

### 4. Sanity

- ${sanity.nights.toLocaleString("en-US")} deals: one Chase, 5 Rares, 18 Commons; 6 slabs (the Chase, 2 Rares, 3 Commons); the Chase always sealed, always a major (${Object.entries(sanity.chaseSymbols).map(([k, v]) => `${k} ${pct(v / sanity.nights)}`).join(", ")}) and always the most valuable card. Violations: ${sanity.shapeViolations}.
- ${sanity.drafts.toLocaleString("en-US")} drafts: every seat left with exactly 3 cards, every card went once, seat hauls summed to the pack value posted at the deal. Violations: ${sanity.settleViolations}.
- Posted pack value sits under the $147.20 target by ${sanity.minRounding}–${sanity.maxRounding} micro-dollars (mean ${(sanity.sumRounding / sanity.nights).toFixed(1)}), from token amounts rounding down; bound ${ROUNDING_BOUND.toLocaleString("en-US")} (24¢).

Runtime: ${runtime.totalSeconds.toFixed(1)} s on Node ${process.version} (dealing ${runtime.dealSeconds.toFixed(1)} s, drafting ${runtime.simulateSeconds.toFixed(1)} s).
`;

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "eval-draft.json"), JSON.stringify(json, null, 2) + "\n");
fs.writeFileSync(path.join(OUT, "eval-draft.md"), `${head}${START}\n${results}\n${END}${tail}`);

console.log(`${NIGHTS} nights, ${sanity.drafts} drafts in ${runtime.totalSeconds.toFixed(1)} s → ${path.relative(ROOT, OUT)}/eval-draft.{json,md}`);
for (const p of preregistered) console.log(`${p.id} ${p.pass ? "holds" : "FAILS"}  ${p.observed}`);
if (sanity.shapeViolations + sanity.settleViolations > 0) {
  console.error(sanity.firstViolations.join("\n"));
  process.exit(1);
}
