/**
 * One full night as a brand-new guest, against a running House:
 * welcome → co-signed private-payment deposit → take_seat in the rollup →
 * the regulars fill the table → VRF rip → deal → snake draft (the guest lets
 * one pick run out so the House auto-picks it) → delivery → close.
 *
 *   npx tsx apps/house/src/index.ts           # in one terminal
 *   npx tsx scripts/smoke-house.ts            # in another (HOUSE_URL to point elsewhere)
 */
import { Keypair, VersionedTransaction } from "@solana/web3.js";
import fs from "node:fs";
import path from "node:path";
import { CATALOGUE, sendAndConfirm, sendRaw } from "@oxturn/sdk";
import { ROOT, baseConnection, client, er, log, sleep } from "./lib.ts";

const HOUSE = process.env.HOUSE_URL ?? "http://localhost:8787";
const SKIP_PICK = 1; // the guest's second pick is left to the clock

const base = baseConnection();
const ox = client(base);

async function api<T = any>(p: string, body?: unknown): Promise<T> {
  const r = await fetch(`${HOUSE}${p}`, body === undefined ? {} : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(`${p} → ${r.status} ${JSON.stringify(j)}`);
  return j as T;
}

async function main() {
  const out: Record<string, any> = { house: HOUSE, startedAt: new Date().toISOString(), timings: {} };
  const T = out.timings;
  const guest = Keypair.generate();
  const me = guest.publicKey.toBase58();
  fs.mkdirSync(path.join(ROOT, "keys/smoke"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, `keys/smoke/guest-${Date.now()}.json`), JSON.stringify(Array.from(guest.secretKey)));
  out.guest = me;
  log("guest", me);

  const health = await api("/api/health");
  if (!health.ready) throw new Error("house not ready");
  const statsBefore = await api("/api/stats");

  // ── welcome ──
  let t = Date.now();
  const w = await api("/api/welcome", { player: me });
  T.welcomeMs = Date.now() - t;
  log(`welcome ${T.welcomeMs} ms, Solana tUSDC ${Number(w.baseUsdc) / 1e6}`);
  out.welcome = w;
  await api("/api/presence", { player: me });

  const gs = await er(guest);
  const rollupUsdc = () =>
    gs
      .getTokenAccountBalance(ox.usdcAta(guest.publicKey))
      .then((b) => BigInt(b.value.amount))
      .catch(() => 0n);
  const before = await rollupUsdc();
  log("private balance after welcome", Number(before) / 1e6);

  // ── pick a table ──
  const lobby = await api("/api/tables");
  const table = [...lobby.open].sort((a: any, b: any) => a.seatsTaken - b.seatsTaken)[0];
  if (!table) throw new Error("no open table");
  const id = table.id as number;
  out.table = { id, address: table.address };
  log(`table ${id} (${table.seatsTaken} seated)`);

  // ── co-signed deposit, submitted by the guest ──
  t = Date.now();
  const relay = await api("/api/relay/seat", { player: me, tableId: id });
  T.relayMs = Date.now() - t;
  const tx = VersionedTransaction.deserialize(Buffer.from(relay.tx, "base64"));
  tx.sign([guest]);
  const d = await sendRaw(base, tx.serialize(), 75_000);
  T.depositConfirmMs = d.ms;
  out.depositSig = d.signature;
  t = Date.now();
  for (;;) {
    if ((await rollupUsdc()) >= before + BigInt(relay.amount)) break;
    if (Date.now() - t > 90_000) throw new Error("deposit never reached the rollup");
    await sleep(150);
  }
  T.depositArriveMs = Date.now() - t;
  log(`deposit confirmed on Solana in ${T.depositConfirmMs} ms, in the private balance +${T.depositArriveMs} ms (fee ${Number(relay.fee) / 1e6})`);

  const seat = await sendAndConfirm(gs, await ox.takeSeatIxs(guest.publicKey, ox.tableAddress(id)), [guest], { label: "take_seat" });
  T.takeSeatMs = seat.ms;
  out.seatSig = seat.signature;
  const seatedAt = Date.now();
  log(`take_seat ${seat.ms} ms`);

  // ── watch the night through the House, pick when on the clock ──
  let fullAt = 0;
  let rippedAt = 0;
  let dealtAt = 0;
  let closedAt = 0;
  const myPicks: { k: number; card: number; auto: boolean; ms: number | null; waitedMs?: number; sig?: string }[] = [];
  const handled = new Set<number>();
  let skipStart = 0;
  let lastPresence = Date.now();
  let view: any;
  for (;;) {
    view = (await api(`/api/tables/${id}`)).table;
    if (Date.now() - lastPresence > 30_000) {
      lastPresence = Date.now();
      void api("/api/presence", { player: me }).catch(() => {});
    }
    if (!fullAt && view.seatsTaken === 8) {
      fullAt = Date.now();
      T.fillMs = fullAt - seatedAt;
      log(`table full ${T.fillMs} ms after the guest sat: ${view.seats.map((s: any) => s.name ?? "guest").join(", ")}`);
    }
    if (!rippedAt && view.statusCode >= 2) {
      rippedAt = Date.now();
      T.ripMs = rippedAt - fullAt;
      log(`ripped (seed in) ${T.ripMs} ms after full`);
    }
    if (!dealtAt && view.statusCode >= 3) {
      dealtAt = Date.now();
      T.dealMs = dealtAt - rippedAt;
      log(`dealt: pack $${Number(view.packValue) / 1e6}, slabs $${Number(view.slabsValue) / 1e6}, order ${view.order.join(",")}`);
    }
    if (view.statusCode === 3 && view.clock && view.clock.player === me && !handled.has(view.picksMade)) {
      const k = view.picksMade as number;
      const nth = myPicks.length;
      if (nth === SKIP_PICK) {
        if (!skipStart) {
          skipStart = Date.now();
          log(`pick ${k}: guest lets the clock run (${view.clock.slotsLeft} slots, ~${view.clock.msLeft} ms)`);
        }
      } else {
        handled.add(k);
        const open = view.cards.filter((c: any) => c.pickedBy === null);
        const faces = open.filter((c: any) => !c.hidden).sort((a: any, b: any) => Number(b.value) - Number(a.value));
        const slabs = open.filter((c: any) => c.hidden);
        // First pick: a slab if any (the guest chases); otherwise the best face-up card.
        const choice = nth === 0 && slabs.length ? slabs[0] : faces[0] ?? slabs[0];
        const r = await sendAndConfirm(gs, [await ox.pickIx(guest.publicKey, ox.tableAddress(id), choice.index)], [guest], { label: `pick ${k}` });
        myPicks.push({ k, card: choice.index, auto: false, ms: r.ms, sig: r.signature });
        log(`pick ${k}: guest took card ${choice.index} (${choice.hidden ? "slab" : choice.symbol}) in ${r.ms} ms`);
      }
    }
    if (skipStart && view.statusCode >= 3 && myPicks.length === SKIP_PICK) {
      // Did the House auto-pick for the guest?
      const k = view.cards.filter((c: any) => c.pickedBy !== null && view.seats[c.pickedBy].player === me).map((c: any) => c.pickNo as number).sort((a: number, b: number) => a - b)[SKIP_PICK];
      if (k !== undefined) {
        const card = view.cards.find((c: any) => c.pickNo === k);
        handled.add(k);
        myPicks.push({ k, card: card.index, auto: true, ms: null, waitedMs: Date.now() - skipStart });
        T.autoPickAfterMs = Date.now() - skipStart;
        log(`pick ${k}: auto-picked by the clock after ${T.autoPickAfterMs} ms → ${card.symbol} $${Number(card.value) / 1e6}`);
      }
    }
    if (view.statusCode === 4 && !T.draftMs) {
      T.draftMs = Date.now() - dealtAt;
      log(`draft done in ${(T.draftMs / 1000).toFixed(1)} s, delivering`);
    }
    if (view.statusCode === 5 && !closedAt) {
      closedAt = Date.now();
      T.deliverAndCloseMs = closedAt - (dealtAt + (T.draftMs ?? 0));
      log(`night closed`);
    }
    if (closedAt) {
      // Read Solana itself: the closed table is a plain account of the program again.
      const onBase = await ox.fetchTable(ox.base, ox.tableAddress(id)).catch(() => null);
      if (onBase && onBase.status === 5) {
        view.onSolana = true;
        break;
      }
      if (Date.now() - closedAt > 60_000) break;
    }
    if (Date.now() - seatedAt > 15 * 60_000) throw new Error("night did not finish in 15 minutes");
    await sleep(250);
  }
  T.onSolanaMs = view.onSolana ? Date.now() - closedAt : null;
  T.nightMs = Date.now() - seatedAt;
  log(`closed night on Solana: ${view.onSolana} (${T.onSolanaMs} ms after close)`);

  // ── the guest's haul, in their private balance ──
  const mySeat = view.seats.findIndex((s: any) => s.player === me);
  const mine = view.cards.filter((c: any) => c.pickedBy === mySeat);
  const holdings = [];
  for (const c of mine) {
    const bal = await gs
      .getTokenAccountBalance(ox.ata(guest.publicKey, ox.mints[c.slot]))
      .then((b) => b.value.uiAmountString)
      .catch(() => "unreadable");
    holdings.push({ card: c.index, symbol: CATALOGUE[c.slot].symbol, tier: c.tierName, sealed: c.sealed, amount: c.uiAmount, value: c.value, delivered: c.delivered, privateBalance: bal });
  }
  out.holdings = holdings;
  out.picks = myPicks;
  const events = (await api(`/api/tables/${id}`)).events;
  out.eventKinds = events.reduce((m: Record<string, number>, e: any) => ((m[e.kind] = (m[e.kind] ?? 0) + 1), m), {});
  out.eventsWithSig = events.filter((e: any) => e.sig).length + "/" + events.length;
  const statsAfter = await api("/api/stats");
  out.stats = { before: statsBefore, after: statsAfter };
  log("holdings", JSON.stringify(holdings));
  log("stats", JSON.stringify({ nightsClosed: statsAfter.nightsClosed, seatsSold: statsAfter.seatsSold, privatePaymentsRelayed: statsAfter.privatePaymentsRelayed, feesCollected: statsAfter.feesCollected, vrf: statsAfter.vrfRequests, picks: statsAfter.picks, autoPicks: statsAfter.autoPicks, delivered: statsAfter.cardsDelivered }));
  log("events", JSON.stringify(out.eventKinds), "with signatures", out.eventsWithSig);

  const ok =
    view.statusCode === 5 &&
    mine.length === 3 &&
    mine.every((c: any) => c.delivered) &&
    myPicks.some((p) => p.auto) &&
    holdings.every((h) => h.privateBalance !== "unreadable" && Number(h.privateBalance) > 0) &&
    statsAfter.nightsClosed === statsBefore.nightsClosed + 1;
  out.ok = ok;
  out.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.join(ROOT, "results"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, "results/smoke-house-latest.json"), JSON.stringify(out, null, 2) + "\n");
  log(ok ? "SMOKE GREEN" : "SMOKE RED", JSON.stringify(T));
  if (!ok) process.exit(1);
}

main().catch((e) => {
  console.error(e?.message ?? e, e?.logs ?? "");
  process.exit(1);
});
