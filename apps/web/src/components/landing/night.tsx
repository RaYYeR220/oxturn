"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { ApiTable, HouseEvent, Lobby } from "@/lib/house";

/**
 * One drafted night, in the shape the landing's replay draws: who sat where, the 24 cards in
 * rip order, and the 24 picks with the odds line before and after each one.
 */
export type Tier = "Common" | "Rare" | "Chase";

export interface NightCard {
  pos: number;
  token: string;
  amountText: string;
  usd: number;
  tier: Tier;
  slab: number | null;
}

export interface SlabView {
  /** Unopened slabs. */
  left: number;
  chaseFound: boolean;
  /** Chase odds per unopened slab, in %, while the Chase is still sealed. */
  pct: number | null;
  /** Average value of an unopened slab, $. */
  avgSlab: number;
  best: NightCard | null;
}

export interface NightPick {
  n: number;
  round: number;
  /** Draft seat 1–8 (the VRF order). */
  seat: number;
  handle: string;
  pos: number;
  fromSlab: number | null;
  token: string;
  amountText: string;
  usd: number;
  tier: Tier;
  secsUsed: number | null;
  auto: boolean;
  lastCard: boolean;
  oddsAfter: string;
  oddsPctAfter: number | null;
  turn: string | null;
  /** What the table showed while this seat was on the clock. */
  before: SlabView;
}

export interface Night {
  /** A real closed table from the House, or the illustrative example night. */
  real: boolean;
  id: number | null;
  title: string;
  seatUsd: number;
  packUsd: number;
  joinOrder: { handle: string; seat: number }[];
  seatOrder: string[];
  pack: NightCard[];
  picks: NightPick[];
}

type RawPick = Omit<NightPick, "oddsAfter" | "oddsPctAfter" | "before" | "turn" | "round" | "lastCard">;

const TURN = (n: number) => (n === 8 || n === 9 ? "seat 8 picks twice" : n === 16 || n === 17 ? "seat 1 picks twice" : null);

/** The odds line and the slab maths after `k` picks, from the cards alone. */
export function slabView(pack: NightCard[], taken: Set<number>): SlabView {
  const slabs = pack.filter((c) => c.slab !== null);
  const open = slabs.filter((c) => !taken.has(c.pos));
  const opened = slabs.filter((c) => taken.has(c.pos));
  const total = slabs.reduce((a, c) => a + c.usd, 0);
  const left = open.length;
  const chaseFound = opened.some((c) => c.tier === "Chase");
  const avgSlab = left ? (total - opened.reduce((a, c) => a + c.usd, 0)) / left : 0;
  const best = pack.filter((c) => c.slab === null && !taken.has(c.pos)).sort((a, b) => b.usd - a.usd)[0] ?? null;
  return { left, chaseFound, pct: !chaseFound && left ? Math.round(100 / left) : null, avgSlab, best };
}

export function oddsText(v: SlabView): string {
  if (!v.left) return "All slabs open";
  if (!v.chaseFound) return `Chase sealed in 1 of ${v.left} slab${v.left === 1 ? "" : "s"}`;
  return `Chase is out · ${v.left} slab${v.left === 1 ? "" : "s"} left`;
}

function annotate(base: Omit<Night, "picks">, raw: RawPick[]): Night {
  const taken = new Set<number>();
  const picks = raw.map((p) => {
    const before = slabView(base.pack, taken);
    taken.add(p.pos);
    const after = slabView(base.pack, taken);
    return { ...p, round: Math.floor((p.n - 1) / 8) + 1, lastCard: p.n === 24, turn: TURN(p.n), before, oddsAfter: oddsText(after), oddsPctAfter: after.pct };
  });
  return { ...base, picks };
}

/** Amounts the way the app prints them. */
export function amountText(n: number): string {
  if (n === 0) return "0";
  if (n >= 100_000) return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (n >= 1_000) return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  if (n >= 10) return n.toLocaleString("en-US", { maximumFractionDigits: 2 });
  if (n >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: 3 });
  return n.toLocaleString("en-US", { maximumSignificantDigits: 3 });
}

const shortKey = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const tierOf = (s: string | null): Tier => (s === "Chase" ? "Chase" : s === "Rare" ? "Rare" : "Common");

/** A closed table from the House → a Night. Null if anything the replay needs is missing. */
export function nightFromTable(t: ApiTable, events: HouseEvent[]): Night | null {
  const cards = t.cards;
  if (!cards || cards.length !== 24 || !t.order || t.order.length !== 8 || t.seats.length !== 8 || t.picksMade !== 24) return null;
  if (cards.some((c) => c.symbol === null || c.value === null || c.uiAmount === null || c.pickNo === null || c.pickedBy === null)) return null;
  const order = t.order;
  const handleOf = (seatIdx: number) => {
    const s = t.seats.find((x) => x.seat === seatIdx);
    return s ? s.name ?? shortKey(s.player) : `seat ${seatIdx + 1}`;
  };
  const draftSeat = (seatIdx: number) => order.indexOf(seatIdx) + 1;
  let slabNo = 0;
  const pack: NightCard[] = cards.map((c, i) => ({
    pos: i + 1,
    token: c.symbol!,
    amountText: amountText(Number(c.uiAmount)),
    usd: Number(c.value) / 1e6,
    tier: tierOf(c.tierName),
    slab: c.sealed ? ++slabNo : null,
  }));
  if (slabNo !== 6) return null;

  // time on the clock per pick, from the House's record of the picks
  const at = new Map<number, { at: number; auto: boolean }>();
  for (const e of events) if (e.kind === "pick" && typeof e.data?.k === "number") at.set(e.data.k as number, { at: e.at, auto: !!e.data.auto });
  const dealtAt = events.find((e) => e.kind === "dealt")?.at ?? t.times.dealtAt ?? null;

  const raw: RawPick[] = [];
  for (let k = 0; k < 24; k++) {
    const i = cards.findIndex((c) => c.pickNo === k);
    if (i < 0) return null;
    const c = cards[i];
    const card = pack[i];
    const prev = k === 0 ? dealtAt : at.get(k - 1)?.at ?? null;
    const cur = at.get(k);
    const secs = cur && prev ? Math.min(10, Math.max(0, (cur.at - prev) / 1000)) : null;
    raw.push({
      n: k + 1,
      seat: draftSeat(c.pickedBy!),
      handle: handleOf(c.pickedBy!),
      pos: card.pos,
      fromSlab: card.slab,
      token: card.token,
      amountText: card.amountText,
      usd: card.usd,
      tier: card.tier,
      secsUsed: secs,
      auto: cur?.auto ?? false,
    });
  }
  const joinOrder = [...t.seats].sort((a, b) => a.seat - b.seat).map((s) => ({ handle: handleOf(s.seat), seat: draftSeat(s.seat) }));
  return annotate(
    {
      real: true,
      id: t.id,
      title: `Table ${t.id}`,
      seatUsd: Number(t.seatPrice) / 1e6,
      packUsd: pack.reduce((a, c) => a + c.usd, 0),
      joinOrder,
      seatOrder: order.map(handleOf),
      pack,
    },
    raw,
  );
}

// ── the illustrative example night (prices at Dec 20 spot), used when the House is unreachable ──
const EX_PACK: [string, string, number, Tier, number | null][] = [
  ["BTC", "0.00021", 9.76, "Rare", null], ["BONK", "1,500,000", 3.03, "Common", null], ["POPCAT", "105", 2.58, "Common", 1], ["JTO", "20", 3, "Common", null],
  ["PYTH", "70", 3.08, "Common", null], ["ETH", "0.0072", 11.18, "Rare", null], ["SOL", "0.18", 10.8, "Rare", 2], ["POPCAT", "120", 2.95, "Common", null],
  ["SOL", "0.05", 3, "Common", null], ["JUP", "15", 2.97, "Common", null], ["BONK", "1,200,000", 2.42, "Common", 3], ["RAY", "2.3", 2.97, "Common", null],
  ["WIF", "26", 3.02, "Common", null], ["BTC", "0.00097", 45.08, "Chase", 4], ["ETH", "0.0019", 2.95, "Common", null], ["JUP", "52", 10.31, "Rare", null],
  ["SOL", "0.045", 2.7, "Common", null], ["JTO", "17", 2.55, "Common", null], ["RAY", "7.6", 9.8, "Rare", 5], ["PYTH", "58", 2.55, "Common", null],
  ["RAY", "2", 2.58, "Common", null], ["WIF", "22", 2.55, "Common", 6], ["BTC", "0.000062", 2.88, "Common", null], ["JUP", "13", 2.58, "Common", null],
];
const EX_SEATS = ["ines", "oswin", "koa", "fern", "dre", "mika", "pell", "tanuki"];
// [draft seat, pack position, seconds on the clock, referee pick]
const EX_PICKS: [number, number, number, boolean][] = [
  [1, 6, 3.8, false], [2, 16, 2.9, false], [3, 3, 6.4, false], [4, 1, 2.2, false], [5, 7, 7.1, false], [6, 5, 4, false], [7, 2, 3.3, false], [8, 13, 1.9, false],
  [8, 14, 8.7, false], [7, 11, 5.5, false], [6, 9, 2.6, false], [5, 4, 3, false], [4, 19, 6.8, false], [3, 10, 2.4, false], [2, 12, 3.1, false], [1, 15, 4.4, false],
  [1, 8, 1.7, false], [2, 23, 2.8, false], [3, 17, 3.6, false], [4, 24, 2, false], [5, 21, 2.7, false], [6, 18, 10, true], [7, 22, 1.5, false], [8, 20, 0, false],
];

export function exampleNight(): Night {
  const pack: NightCard[] = EX_PACK.map(([token, amount, usd, tier, slab], i) => ({ pos: i + 1, token, amountText: amount, usd, tier, slab }));
  const raw: RawPick[] = EX_PICKS.map(([seat, pos, secs, auto], k) => {
    const c = pack[pos - 1];
    return { n: k + 1, seat, handle: EX_SEATS[seat - 1], pos, fromSlab: c.slab, token: c.token, amountText: c.amountText, usd: c.usd, tier: c.tier, secsUsed: secs, auto };
  });
  const joins = ["fern", "mika", "dre", "tanuki", "ines", "koa", "oswin", "pell"];
  return annotate(
    {
      real: false,
      id: null,
      title: "Table 117",
      seatUsd: 20,
      packUsd: pack.reduce((a, c) => a + c.usd, 0),
      joinOrder: joins.map((h) => ({ handle: h, seat: EX_SEATS.indexOf(h) + 1 })),
      seatOrder: EX_SEATS,
      pack,
    },
    raw,
  );
}

// ── loading the latest closed night once for the whole landing ──
interface NightState {
  /** False until the House answered or gave up. */
  ready: boolean;
  night: Night;
  /** Where "Watch a night" goes: the live table, else the latest closed one. */
  watchHref: string;
}

const Ctx = createContext<NightState>({ ready: false, night: exampleNight(), watchHref: "/lobby" });
export const useNight = () => useContext(Ctx);

async function getJson<T>(path: string, signal: AbortSignal): Promise<T> {
  const r = await fetch(path, { cache: "no-store", signal });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return (await r.json()) as T;
}

export function NightProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<NightState>(() => ({ ready: false, night: exampleNight(), watchHref: "/lobby" }));
  useEffect(() => {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), 5000);
    let done = false;
    let cancelled = false;
    const finish = (s: Partial<NightState>) => {
      if (done || cancelled) return;
      done = true;
      clearTimeout(timer);
      setState((prev) => ({ ...prev, ...s, ready: true }));
    };
    (async () => {
      try {
        const lobby = await getJson<Lobby>("/api/house/tables", ac.signal);
        const watch = lobby.live[0] ?? lobby.recent[0] ?? null;
        const watchHref = watch ? `/table/${watch.id}` : "/lobby";
        const closed = lobby.recent.filter((t) => t.status === "closed" && t.picksMade === 24 && t.cards?.length === 24);
        for (const t of closed.slice(0, 3)) {
          const events = await getJson<{ table: ApiTable; events: HouseEvent[] }>(`/api/house/tables/${t.id}`, ac.signal)
            .then((x) => x.events)
            .catch(() => [] as HouseEvent[]);
          const night = nightFromTable(t, events);
          if (night) return finish({ night, watchHref });
        }
        finish({ watchHref });
      } catch {
        finish({});
      }
    })();
    return () => {
      cancelled = true;
      ac.abort();
      clearTimeout(timer);
    };
  }, []);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}
