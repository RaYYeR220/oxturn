"use client";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CATALOGUE, STATUS, decodeTable, type TableView } from "@oxturn/sdk";
import { feedPrice, ox, rollupPublic } from "@/lib/chain";

/**
 * The rollup's slot, estimated between polls at its measured rate (about 100
 * blocks a second), so a pick clock can be drawn every frame without asking the
 * network every frame.
 */
class SlotClock {
  private slot = 0;
  private at = 0;
  private rate = 0.1; // slots per ms
  private started = false;
  start() {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    const sync = async () => {
      try {
        const t0 = performance.now();
        const s = await rollupPublic().getSlot("confirmed");
        const mid = (t0 + performance.now()) / 2;
        if (this.at > 0 && s > this.slot) {
          const measured = (s - this.slot) / (mid - this.at);
          if (measured > 0.02 && measured < 0.3) this.rate = this.rate * 0.7 + measured * 0.3;
        }
        this.slot = s;
        this.at = mid;
      } catch {
        /* keep extrapolating */
      }
    };
    void sync();
    setInterval(sync, 2000);
  }
  now(): number {
    if (!this.at) return 0;
    return Math.floor(this.slot + (performance.now() - this.at) * this.rate);
  }
  /** Milliseconds per rollup block, as measured. */
  get msPerSlot(): number {
    return 1 / this.rate;
  }
}
export const slotClock = new SlotClock();

/** Re-renders at most every `everyMs` with the estimated rollup slot. */
export function useRollupSlot(active = true, everyMs = 50): number {
  const [slot, setSlot] = useState(0);
  useEffect(() => {
    slotClock.start();
    if (!active) return;
    let raf = 0;
    let last = 0;
    const loop = (t: number) => {
      if (t - last >= everyMs) {
        last = t;
        setSlot(slotClock.now());
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, everyMs]);
  return slot;
}

const progress = (t: TableView) => [t.status, t.seatsTaken, t.picksMade, t.delivered, t.cards.filter((c) => c.revealed).length];
/** True when `a` is an earlier state of the same table than `b` (a table only moves forward). */
function behind(a: TableView, b: TableView): boolean {
  const ka = progress(a);
  const kb = progress(b);
  for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] < kb[i];
  return false;
}

/**
 * One table, live from the private rollup (an account subscription plus a
 * poll), and from Solana once the closed night has been committed back there.
 */
export function useTable(id: number | null) {
  const [table, setTableRaw] = useState<TableView | null>(null);
  const setTable = useCallback((next: TableView) => setTableRaw((prev) => (prev && prev.id === next.id && behind(next, prev) ? prev : next)), []);
  const [missing, setMissing] = useState(false);
  const [source, setSource] = useState<"rollup" | "solana" | null>(null);
  const settled = useRef(false);
  const [bump, setBump] = useState(0);
  const refresh = useCallback(() => setBump((b) => b + 1), []);

  useEffect(() => {
    if (id === null || Number.isNaN(id)) return;
    const o = ox();
    const address = o.tableAddress(id);
    let alive = true;
    settled.current = false;
    const load = async () => {
      const [r, b] = await Promise.all([o.fetchTable(rollupPublic(), address).catch(() => null), o.base.getAccountInfo(address, "confirmed").catch(() => null)]);
      if (!alive) return;
      const onSolana = !!b && b.owner.equals(o.programId);
      settled.current = onSolana;
      if (onSolana) {
        setTable(decodeTable(address, b!.data as Buffer));
        setSource("solana");
        setMissing(false);
      } else if (r) {
        setTable(r);
        setSource("rollup");
        setMissing(false);
      } else setMissing(true);
    };
    void load();
    const sub = rollupPublic().onAccountChange(
      address,
      (acc) => {
        if (alive && !settled.current && acc.owner.equals(o.programId)) setTable(decodeTable(address, acc.data as Buffer));
      },
      { commitment: "confirmed" },
    );
    const poll = setInterval(load, 1200);
    return () => {
      alive = false;
      clearInterval(poll);
      void rollupPublic().removeAccountChangeListener(sub);
    };
  }, [id, setTable, bump]);

  return { table, missing, source, refresh };
}

// ── live oracle prices (raw, catalogue order), shared by every component ──
let prices: bigint[] | null = null;
const priceSubs = new Set<() => void>();
let priceTimer: ReturnType<typeof setInterval> | null = null;

async function loadPrices() {
  try {
    const infos = await rollupPublic().getMultipleAccountsInfo(ox().feeds, "confirmed");
    const next = infos.map((a) => (a ? (feedPrice(a.data) ?? 0n) : 0n));
    if (next.some((p) => p > 0n) && (!prices || next.some((p, i) => p !== prices![i]))) {
      prices = next;
      priceSubs.forEach((f) => f());
    }
  } catch {
    /* keep the last prices */
  }
}

function subscribePrices(f: () => void) {
  priceSubs.add(f);
  if (!priceTimer) {
    void loadPrices();
    priceTimer = setInterval(loadPrices, 1000);
  }
  return () => {
    priceSubs.delete(f);
    if (priceSubs.size === 0 && priceTimer) {
      clearInterval(priceTimer);
      priceTimer = null;
    }
  };
}

/** Live prices from MagicBlock's in-rollup oracle (Pyth Lazer feeds), refreshed every second. */
export function usePrices(): bigint[] | null {
  return useSyncExternalStore(subscribePrices, () => prices, () => null);
}

export const SYMBOLS = CATALOGUE.map((c) => c.symbol);
export { STATUS };
