/**
 * Checks a closed night from public data only: the table record Solana holds
 * after the night closes, the catalogue, and the seed the table published.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import { CARDS, CATALOGUE, NONE, SEATS, STATUS } from "./constants";
import { commitment, deal, saltOf, seatForPick } from "./pack";
import type { Oxturn, TableView } from "./client";

export interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

export interface VerifyReport {
  table: PublicKey;
  id: number;
  source: "solana" | "rollup";
  checks: Check[];
  ok: boolean;
  view: TableView;
  /** Base-layer signatures that touched the table, oldest first. */
  solanaHistory: { signature: string; slot: number; time: number | null }[];
}

const usd = (micros: bigint) => `$${(Number(micros) / 1e6).toFixed(2)}`;

export async function verifyNight(ox: Oxturn, id: number, rollup?: Connection): Promise<VerifyReport> {
  const address = ox.tableAddress(id);
  let view = await ox.fetchTable(ox.base, address);
  let source: VerifyReport["source"] = "solana";
  if ((!view || view.status !== STATUS.CLOSED) && rollup) {
    const live = await ox.fetchTable(rollup, address);
    if (live) {
      view = live;
      source = "rollup";
    }
  }
  if (!view) throw new Error(`table ${id} not found`);
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });

  add("night is closed and its seed published", view.status === STATUS.CLOSED, `status ${view.status}${view.status === STATUS.CLOSED ? "" : " (not closed yet: the seed stays sealed)"}`);

  if (view.status === STATUS.CLOSED) {
    const slots = CATALOGUE.map((c, i) => ({ decimals: c.decimals, expo: c.expo, kind: c.kind, priceRaw: view!.dealPrices[i], active: view!.dealPrices[i] > 0n }));
    const target = (view.seatPrice * BigInt(SEATS) * BigInt(view.rtpBps)) / 10_000n;
    const re = deal(view.seed, target, slots);
    const mismatched = re.cards.map((c, i) => ({ c, o: view!.cards[i], i })).filter(({ c, o }) => o.slot !== c.slot || o.tier !== c.tier || o.amount !== c.amount || o.sealed !== c.sealed);
    add("every card re-derives from the seed and the posted prices", mismatched.length === 0, mismatched.length ? `${mismatched.length} cards differ (first at position ${mismatched[0].i})` : `24/24 cards match; pack ${usd(re.cards.reduce((a, c) => a + c.value, 0n))}`);
    add("seat order re-derives from the seed", re.order.every((s, i) => s === view!.order[i]), `order ${view.order.map((s) => s + 1).join("·")}`);
    add("salt comes from the seed", Buffer.from(saltOf(view.seed)).equals(Buffer.from(view.salt)), "salt = sha256(seed ‖ \"salt\")");
    const com = commitment(address, view.salt, view.order, re.cards.map((c) => ({ mint: ox.mints[c.slot], amount: c.amount, tier: c.tier, sealed: c.sealed })));
    add("the seal posted at the deal matches the pack", Buffer.from(com).equals(Buffer.from(view.commitment)), `commitment ${Buffer.from(view.commitment).toString("hex").slice(0, 16)}…`);
    const chase = view.cards.find((c) => c.tier === 2);
    add("exactly one Chase, dealt face down", view.cards.filter((c) => c.tier === 2).length === 1 && !!chase?.sealed, chase ? `Chase ${CATALOGUE[chase.slot].symbol} ${usd(chase.value)}` : "no Chase");
  }

  const picked = view.cards.filter((c) => c.pickedBy !== NONE);
  const wrongTurn = picked.filter((c) => seatForPick(view!.order, c.pickNo) !== c.pickedBy);
  add("every pick was made by the seat on the clock", wrongTurn.length === 0, `${picked.length}/${CARDS} picked, ${view.autoPicks} by the clock`);
  const perSeat = Array.from({ length: SEATS }, (_, s) => picked.filter((c) => c.pickedBy === s).length);
  add("each seat drafted three cards", view.status !== STATUS.CLOSED || perSeat.every((n) => n === 3), perSeat.join(" "));
  add("every card was delivered", view.status !== STATUS.CLOSED || view.delivered === CARDS, `${view.delivered}/${CARDS}`);

  const sigs = await ox.base.getSignaturesForAddress(address, { limit: 50 }).catch(() => []);
  const solanaHistory = sigs.reverse().map((s) => ({ signature: s.signature, slot: s.slot, time: s.blockTime ?? null }));

  return { table: address, id, source, checks, ok: checks.every((c) => c.ok), view, solanaHistory };
}
