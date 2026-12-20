/**
 * The House's view of every table: polled from the private rollup while a table
 * is live there, read from Solana once it has been handed back. Each change it
 * sees becomes an event, tagged with the transaction behind it when the House
 * can see that transaction.
 */
import { PublicKey, type AccountInfo } from "@solana/web3.js";
import { CATALOGUE, NONE, STATUS, TIER_NAME, decodeTable, seatForPick, type TableView } from "@oxturn/sdk";
import { base, houseRollup, log, ox, short, usd } from "./context.ts";
import { nameOf } from "./roster.ts";
import { store, type HouseEvent } from "./store.ts";

export const ledger = {
  tables: new Map<number, TableView>(),
  /** Where each table's current view came from. */
  source: new Map<number, "rollup" | "solana">(),
  /** Closed on Solana or cancelled: nothing more will change. */
  final: new Set<number>(),
  created: 0,
  /** Latest rollup slot and the observed time per slot. */
  slot: 0,
  slotMs: 10,
  ready: false,
};

/**
 * Signatures of transactions the House or a regular sent, keyed by what they do.
 * A player's own rollup transactions are private to them, so their client holds
 * those signatures; the feed carries the change without one.
 */
const known = new Map<string, string>();
export function knowSig(key: string, sig: string) {
  known.set(key, sig);
}
/** Auto-picks the House made, as `id:k`. */
export const autoMade = new Set<string>();
/** Seat deposits the House co-signed for players, as `table:player`, until the seat shows up. */
export const relayed = new Map<string, number>();

let lastHouseRead = 0;
const lastBaseCheck = new Map<number, number>();
let lastSlotAt = 0;

const programId = ox.programId;
const decodeAny = (address: PublicKey, info: AccountInfo<Buffer> | null): TableView | null => {
  if (!info || info.data.length < 8) return null;
  try {
    return decodeTable(address, info.data);
  } catch {
    return null;
  }
};

/** Startup: every table ever opened, read once from Solana. */
export async function backfill() {
  const { tablesCreated } = await ox.houseState();
  ledger.created = tablesCreated;
  lastHouseRead = Date.now();
  const ids = Array.from({ length: tablesCreated }, (_, i) => i);
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const addrs = chunk.map((id) => ox.tableAddress(id));
    const infos = await base.getMultipleAccountsInfo(addrs, "confirmed");
    infos.forEach((info, j) => {
      const id = chunk[j];
      if (!info || !info.owner.equals(programId)) return; // in the rollup: read there
      const v = decodeAny(addrs[j], info);
      if (!v) return;
      ledger.tables.set(id, v);
      ledger.source.set(id, "solana");
      if (v.status === STATUS.CLOSED || v.status === STATUS.CANCELLED) ledger.final.add(id);
    });
  }
  await refresh(true);
  ledger.ready = true;
  log(`ledger: ${tablesCreated} tables, ${ledger.final.size} finished`);
}

/** One pass: rollup reads for live tables, Solana reads for the ones handed back. */
export async function refresh(initial = false) {
  if (Date.now() - lastHouseRead > 3000) {
    lastHouseRead = Date.now();
    ox.houseState()
      .then((h) => (ledger.created = Math.max(ledger.created, h.tablesCreated)))
      .catch(() => {});
  }
  const ids: number[] = [];
  for (let id = 0; id < ledger.created; id++) if (!ledger.final.has(id)) ids.push(id);
  const er = await houseRollup.get();
  const addrs = ids.map((id) => ox.tableAddress(id));
  const [infos, slot] = await Promise.all([ids.length ? er.getMultipleAccountsInfo(addrs, "confirmed") : Promise.resolve([]), er.getSlot("confirmed")]);
  const now = Date.now();
  if (ledger.slot && slot > ledger.slot && lastSlotAt) {
    const per = (now - lastSlotAt) / (slot - ledger.slot);
    if (per > 0 && per < 1000) ledger.slotMs = ledger.slotMs * 0.9 + per * 0.1;
  }
  ledger.slot = slot;
  lastSlotAt = now;

  const needBase: number[] = [];
  ids.forEach((id, j) => {
    const info = infos[j];
    const v = info && info.owner.equals(programId) ? decodeAny(addrs[j], info) : null;
    if (v) {
      apply(id, v, "rollup", initial);
      // A closed night is committed back to Solana; watch for it to land there.
      if (v.status === STATUS.CLOSED) needBase.push(id);
    } else {
      needBase.push(id);
    }
  });
  for (const id of needBase) {
    if (now - (lastBaseCheck.get(id) ?? 0) < 2000) continue;
    lastBaseCheck.set(id, now);
    const addr = ox.tableAddress(id);
    base
      .getAccountInfo(addr, "confirmed")
      .then((info) => {
        if (!info || !info.owner.equals(programId)) return;
        const v = decodeAny(addr, info);
        if (!v) return;
        if (v.status === STATUS.CLOSED) {
          if (!ledger.final.has(id)) {
            ledger.final.add(id);
            if (!store.meta(id).closedAt) store.setMeta(id, { closedAt: Date.now() });
            store.setMeta(id, { onSolana: true });
          }
          apply(id, v, "solana", initial);
        } else if (!ledger.tables.has(id) || ledger.source.get(id) === "solana") {
          // Opened on Solana, not yet handed to the rollup.
          apply(id, v, "solana", initial);
        }
      })
      .catch(() => {});
  }
}

function apply(id: number, next: TableView, source: "rollup" | "solana", initial: boolean) {
  const prev = ledger.tables.get(id);
  ledger.tables.set(id, next);
  ledger.source.set(id, source);
  if (next.status === STATUS.CANCELLED) ledger.final.add(id);
  const meta = store.meta(id);
  if (meta.seatChangedAt === undefined) {
    // First sight of a table with seats: count from when it opened.
    store.setMeta(id, { seatChangedAt: next.seatsTaken > 0 ? next.createdAt * 1000 : Date.now() });
  }
  if (!prev || initial) return;
  diff(id, prev, next);
}

const nameOrShort = (addr: string) => nameOf(addr) ?? short(addr);
const sym = (slot: number) => (slot === NONE ? "?" : CATALOGUE[slot]?.symbol ?? "?");

function diff(id: number, prev: TableView, next: TableView) {
  // Seats.
  if (next.seatsTaken !== prev.seatsTaken) store.setMeta(id, { seatChangedAt: Date.now() });
  if (next.seatsTaken > prev.seatsTaken) {
    for (let s = prev.seatsTaken; s < next.seatsTaken; s++) {
      const player = next.seats[s].toBase58();
      const full = s === 7;
      const viaRelay = relayed.delete(`${id}:${player}`);
      if (viaRelay) store.bump("payments");
      store.emit({
        kind: "seat",
        table: id,
        layer: "rollup",
        sig: known.get(`seat:${id}:${player}`) ?? null,
        player,
        name: nameOf(player),
        seat: s,
        text: `${nameOrShort(player)} took seat ${s + 1} at table ${id}${full ? " — table full, VRF requested inside the enclave" : ""}`,
        data: { seatsTaken: s + 1, vrfRequested: full, regular: !!nameOf(player), privatePayment: viaRelay || !!nameOf(player) },
      });
    }
  } else if (next.seatsTaken < prev.seatsTaken) {
    const left = prev.seats.find((p) => !next.seats.some((q) => q.equals(p)));
    if (left) store.emit({ kind: "seat", table: id, layer: "rollup", player: left.toBase58(), name: nameOf(left.toBase58()), text: `${nameOrShort(left.toBase58())} left table ${id}; seat refunded`, data: { left: true, seatsTaken: next.seatsTaken } });
  }
  // Seed in.
  if (prev.status <= STATUS.RIPPING && next.status >= STATUS.SHUFFLED && next.status !== STATUS.CANCELLED) {
    store.setMeta(id, { rippedAt: Date.now() });
    const ev = store.emit({ kind: "ripped", table: id, layer: "rollup", sig: null, text: `Table ${id} ripped: the VRF seed landed in the sealed account`, data: {} });
    rippedEvents.set(id, ev);
    const ms = ripLatency.get(id);
    if (ms !== undefined) describeRip(ev, ms);
  }
  // Dealt.
  if (prev.status < STATUS.DRAFTING && next.status >= STATUS.DRAFTING && next.status !== STATUS.CANCELLED) {
    const faceUp = next.cards.filter((c) => !c.sealed).length;
    store.setMeta(id, { dealtAt: Date.now() });
    store.emit({
      kind: "dealt",
      table: id,
      layer: "rollup",
      sig: known.get(`deal:${id}`) ?? null,
      text: `Table ${id} dealt: 24 cards worth ${usd(next.packValue)} at oracle prices, ${24 - faceUp} sealed slabs worth ${usd(next.slabsValue)} between them`,
      data: { packValue: next.packValue.toString(), slabsValue: next.slabsValue.toString(), order: next.order, commitment: Buffer.from(next.commitment).toString("hex") },
    });
  }
  // Picks.
  if (next.picksMade > prev.picksMade) {
    const autoDelta = next.autoPicks - prev.autoPicks;
    for (let k = prev.picksMade; k < next.picksMade; k++) {
      const i = next.cards.findIndex((c) => c.pickNo === k);
      if (i < 0) continue;
      const c = next.cards[i];
      const seat = seatForPick(next.order, k);
      const player = next.seats[seat].toBase58();
      const auto = autoMade.has(`${id}:${k}`) || (next.picksMade - prev.picksMade === 1 && autoDelta > 0);
      store.emit({
        kind: "pick",
        table: id,
        layer: "rollup",
        sig: known.get(`pick:${id}:${k}`) ?? null,
        player,
        name: nameOf(player),
        seat,
        text:
          c.sealed && !c.revealed
            ? `${nameOrShort(player)} ${auto ? "ran out the clock and was auto-picked" : "picked"} a sealed slab; it opens in the next block`
            : `${nameOrShort(player)} ${auto ? "ran out the clock and was auto-picked" : "picked"} ${c.sealed ? "a slab: " : ""}${TIER_NAME[c.tier] ?? "?"} ${sym(c.slot)} worth ${usd(c.value)}`,
        data: { k, card: i, slot: c.slot, symbol: sym(c.slot), tier: c.tier, tierName: TIER_NAME[c.tier], value: c.value.toString(), amount: c.amount.toString(), wasSealed: c.sealed, auto },
      });
    }
  }
  // Slabs opened (in a later block than their pick).
  next.cards.forEach((c, i) => {
    if (!c.sealed || !c.revealed || prev.cards[i].revealed || c.pickedBy === NONE) return;
    const player = next.seats[c.pickedBy]?.toBase58();
    store.emit({
      kind: "opened",
      table: id,
      layer: "rollup",
      sig: known.get(`open:${id}:${i}`) ?? null,
      player,
      name: player ? nameOf(player) : null,
      seat: c.pickedBy,
      text: `Slab opened for ${player ? nameOrShort(player) : "?"}: ${TIER_NAME[c.tier] ?? "?"} ${sym(c.slot)} worth ${usd(c.value)}`,
      data: { card: i, slot: c.slot, symbol: sym(c.slot), tier: c.tier, tierName: TIER_NAME[c.tier], value: c.value.toString(), amount: c.amount.toString() },
    });
  });
  // Deliveries.
  if (next.delivered > prev.delivered) {
    next.cards.forEach((c, i) => {
      if (!c.delivered || prev.cards[i].delivered) return;
      const player = next.seats[c.pickedBy]?.toBase58();
      store.emit({
        kind: "delivered",
        table: id,
        layer: "rollup",
        sig: known.get(`deliver:${id}:${i}`) ?? null,
        player,
        name: player ? nameOf(player) : null,
        seat: c.pickedBy,
        text: `${player ? nameOrShort(player) : "?"} received ${sym(c.slot)} (${usd(c.value)}) into their private balance`,
        data: { card: i, slot: c.slot, symbol: sym(c.slot), amount: c.amount.toString(), value: c.value.toString() },
      });
    });
  }
  // Closed / cancelled.
  if (prev.status !== STATUS.CLOSED && next.status === STATUS.CLOSED) {
    store.setMeta(id, { closedAt: store.meta(id).closedAt ?? Date.now() });
    store.emit({
      kind: "closed",
      table: id,
      layer: "rollup",
      sig: known.get(`close:${id}`) ?? null,
      text: `Table ${id} closed: seed and salt published, the night committed back to Solana`,
      data: { seed: Buffer.from(next.seed).toString("hex"), salt: Buffer.from(next.salt).toString("hex"), autoPicks: next.autoPicks },
    });
  }
  if (prev.status !== STATUS.CANCELLED && next.status === STATUS.CANCELLED) {
    store.emit({ kind: "cancelled", table: id, layer: "rollup", sig: known.get(`cancel:${id}`) ?? null, text: `Table ${id} cancelled; ${prev.seatsTaken} seat${prev.seatsTaken === 1 ? "" : "s"} refunded`, data: { refunded: prev.seatsTaken } });
  }
}

const ripLatency = new Map<number, number>();
const rippedEvents = new Map<number, HouseEvent>();

function describeRip(ev: HouseEvent, ms: number) {
  ev.data = { ...ev.data, vrfMs: ms };
  ev.text = `Table ${ev.table} ripped: the VRF seed landed in the sealed account ${ms} ms after the eighth seat confirmed`;
  store.patch(ev);
}

/** The VRF round trip for a table, measured by whoever took the eighth seat. */
export function noteRip(id: number, ms: number) {
  ripLatency.set(id, ms);
  store.timing("ripMs", ms);
  const ev = rippedEvents.get(id);
  if (ev) describeRip(ev, ms);
}

/** Tables by phase, for the lobby. */
export function views() {
  return [...ledger.tables.entries()].sort((a, b) => a[0] - b[0]).map(([, v]) => v);
}
