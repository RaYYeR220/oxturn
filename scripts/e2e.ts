/**
 * End-to-end draft night on devnet + the MagicBlock private rollup:
 * eight seats chip in through private payments, the pack rips by VRF in the
 * enclave, the table snake-drafts it (one seat times out and is auto-picked),
 * every card is delivered, the night closes on Solana, and the result is
 * re-derived from the published seed. Also runs the refusals.
 *
 *   npx tsx scripts/e2e.ts
 */
import { Keypair, PublicKey } from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { ensureMagicAtaDestinationIx } from "@magicblock-labs/ephemeral-rollups-sdk";
import fs from "node:fs";
import path from "node:path";
import {
  CARDS,
  CATALOGUE,
  NONE,
  SEATS,
  STATUS,
  TIER,
  commitment,
  deal,
  publicTeeConnection,
  saltOf,
  seatDepositTx,
  seatOnClock,
  sendAndConfirm,
  sendRaw,
  type TableView,
} from "@oxturn/sdk";
import { NET, NET_NAME, ROOT, baseConnection, client, er, loadKeypair, loadOrCreateKeypair, log, sendBase, sleep, waitFor } from "./lib.ts";

const SEAT_PRICE = BigInt(process.env.SEAT_PRICE ?? 20_000_000); // $20 on devnet; $0.50 on mainnet
const RTP_BPS = 9200;
const PICK_SLOTS = 1000; // 10 s, the production clock
const TIMEOUT_PICK = 5; // this pick is left to run out and gets auto-picked

const base = baseConnection();
const ox = client(base);
const house = loadKeypair("keys/house.json");
const players = Array.from({ length: SEATS }, (_, i) => loadOrCreateKeypair(`keys/e2e${NET_NAME === "mainnet" ? "-mainnet" : ""}/p${i}.json`));
const WELCOME = NET_NAME === "mainnet" ? 10_000n : 1_000_000n;
const outsider = Keypair.generate();
const results: Record<string, unknown> = { network: NET_NAME, program: ox.programId.toBase58(), startedAt: new Date().toISOString() };
const refusals: { case: string; expected: string; got: string; ok: boolean }[] = [];

const ERRORS: Record<number, string> = Object.fromEntries(((ox.program.idl as any).errors ?? []).map((e: any) => [e.code, e.name.charAt(0).toUpperCase() + e.name.slice(1)]));

async function expectFail(label: string, expected: string, fn: () => Promise<unknown>) {
  try {
    await fn();
    refusals.push({ case: label, expected, got: "succeeded", ok: false });
    log("✗ REFUSAL MISSING:", label);
  } catch (e: any) {
    const code = /"Custom":(\d+)/.exec(String(e?.message ?? ""))?.[1];
    const msg = `${e?.message ?? e} ${code ? ERRORS[Number(code)] ?? "" : ""} ${(e?.logs ?? []).join(" ")}`;
    const ok = msg.includes(expected);
    refusals.push({ case: label, expected, got: ok ? expected : msg.slice(0, 160), ok });
    log(ok ? "✓ refused:" : "✗ wrong refusal:", label, ok ? "" : msg.slice(0, 200));
  }
}

async function main() {
  const eh = await er(house);
  const erOf = new Map<string, Awaited<ReturnType<typeof er>>>();
  for (const p of players) erOf.set(p.publicKey.toBase58(), await er(p));
  const fetchT = (addr: PublicKey) => ox.fetchTable(eh, addr);

  // ── base tUSDC for the players ──
  const fund = [];
  for (const p of players) {
    const ata = getAssociatedTokenAddressSync(ox.usdcMint, p.publicKey);
    const bal = await base.getTokenAccountBalance(ata).catch(() => null);
    if (!bal || BigInt(bal.value.amount) < (NET_NAME === "mainnet" ? SEAT_PRICE + SEAT_PRICE / 40n : 2n * SEAT_PRICE)) {
      fund.push(
        createAssociatedTokenAccountIdempotentInstruction(house.publicKey, ata, p.publicKey, ox.usdcMint),
        NET_NAME === "mainnet"
          ? createTransferInstruction(getAssociatedTokenAddressSync(ox.usdcMint, house.publicKey), ata, house.publicKey, SEAT_PRICE + SEAT_PRICE / 40n + 1_000n)
          : createMintToInstruction(ox.usdcMint, ata, house.publicKey, 50_000_000n),
      );
    }
  }
  for (let i = 0; i < fund.length; i += 8) await sendBase(base, fund.slice(i, i + 8), [house], "fund players");
  log("players funded on Solana");

  // A player's private balance is opened by a first transfer inside the rollup
  // (the app's welcome grant); after that every deposit lands in ~2 s.
  for (const p of players) {
    // The rollup shows a read-only clone of the base account until a private
    // balance exists, so a balance read can't tell; the welcome is idempotent.
    await sendAndConfirm(eh, [ensureMagicAtaDestinationIx(house.publicKey, p.publicKey, ox.usdcMint), createTransferInstruction(ox.usdcAta(house.publicKey), ox.usdcAta(p.publicKey), house.publicKey, WELCOME)], [house], { label: "welcome" });
    log("opened private balance", p.publicKey.toBase58().slice(0, 6));
  }

  // ── open + delegate the table ──
  const { tablesCreated: id } = await ox.houseState();
  const table = ox.tableAddress(id);
  await sendBase(base, [await ox.openTableIx({ authority: house.publicKey, id, seatPrice: SEAT_PRICE, rtpBps: RTP_BPS, pickSlots: PICK_SLOTS })], [house], "open_table");
  await sendBase(base, [await ox.delegateTableIx(house.publicKey, id)], [house], "delegate_table");
  log("table", id, table.toBase58(), "opened + delegated");
  await waitFor("table in rollup", () => fetchT(table), 30_000);
  const sp = await sendAndConfirm(eh, [await ox.sealPermissionIx(house.publicKey, table)], [house], { label: "seal_permission" });
  log("seal private", sp.ms, "ms");
  results.table = { id, address: table.toBase58() };

  // ── seats: private payment in, then take the seat ──
  const feeBefore = BigInt((await base.getTokenAccountBalance(ox.feeVault)).value.amount);
  const seatTimes: { deposit: number; arrive: number; seat: number; depositSig: string; seatSig: string }[] = [];
  for (let i = 0; i < SEATS; i++) {
    const p = players[i];
    const pc = erOf.get(p.publicKey.toBase58())!;
    const before = await pc.getTokenAccountBalance(ox.usdcAta(p.publicKey)).then((b) => BigInt(b.value.amount)).catch(() => 0n);
    const { tx } = await seatDepositTx(ox, { player: p.publicKey, payer: house.publicKey, amount: SEAT_PRICE, tableId: id });
    tx.sign([house, p]);
    const d = await sendRaw(base, tx.serialize());
    const t1 = Date.now();
    await waitFor("deposit in rollup", async () => {
      const b = await pc.getTokenAccountBalance(ox.usdcAta(p.publicKey)).then((b) => BigInt(b.value.amount)).catch(() => 0n);
      return b >= before + SEAT_PRICE;
    }, 60_000, 200);
    const arrive = Date.now() - t1;
    if (i === 1) {
      await expectFail("same player takes a second seat", "AlreadySeated", async () =>
        sendAndConfirm(erOf.get(players[0].publicKey.toBase58())!, await ox.takeSeatIxs(players[0].publicKey, table), [players[0]], { label: "dup seat" }),
      );
    }
    const s = await sendAndConfirm(pc, await ox.takeSeatIxs(p.publicKey, table), [p], { label: `take_seat ${i}` });
    seatTimes.push({ deposit: d.ms, arrive, seat: s.ms, depositSig: d.signature, seatSig: s.signature });
    log(`seat ${i}`, p.publicKey.toBase58().slice(0, 6), `deposit ${d.ms} ms → in rollup +${arrive} ms → seat ${s.ms} ms`);
  }
  const feeAfter = BigInt((await base.getTokenAccountBalance(ox.feeVault)).value.amount);
  results.seats = seatTimes;
  results.feeVault = { address: ox.feeVault.toBase58(), collected: (feeAfter - feeBefore).toString() };
  log("fee vault +", Number(feeAfter - feeBefore) / 1e6, "tUSDC");

  // ── rip (VRF in the enclave) ──
  const tRip = Date.now();
  let t = await waitFor("seed", async () => {
    const v = await fetchT(table);
    return v && v.status === STATUS.SHUFFLED ? v : null;
  }, 60_000, 150);
  log("VRF seed arrived", Date.now() - tRip, "ms after the last seat");

  // Outsiders can't read the seal.
  const pub = publicTeeConnection(NET.teeRpc);
  const sealSeen = await pub.getAccountInfo(ox.sealAddress(table)).catch(() => null);
  results.sealHiddenFromOutsiders = !sealSeen || sealSeen.data.every((b) => b === 0);
  log("seal hidden from outsiders:", results.sealHiddenFromOutsiders);

  await expectFail("pick before the deal", "WrongStatus", async () => sendAndConfirm(erOf.get(players[0].publicKey.toBase58())!, [await ox.pickIx(players[0].publicKey, table, 0)], [players[0]], { label: "early pick" }));

  const dealt = await sendAndConfirm(eh, await ox.dealIxs(house.publicKey, table), [house], { label: "deal" });
  log("dealt", dealt.ms, "ms");
  const posted = await sendAndConfirm(eh, [await ox.postSealIx(house.publicKey, table)], [house], { label: "post_seal" });
  log("seal posted to Solana", posted.ms, "ms");
  const armed = await sendAndConfirm(eh, [await ox.armRefereeIx(house.publicKey, table)], [house], { label: "arm_referee" });
  log("referee crank armed", armed.ms, "ms", ox.crankAddress(table).toBase58());
  await expectFail("calling the referee directly (not from its crank)", "IncorrectAuthority", async () => sendAndConfirm(eh, [await ox.refereeIx(table)], [house], { label: "fake referee" }));
  t = (await fetchT(table))!;
  log("pack $", Number(t.packValue) / 1e6, "slabs $", Number(t.slabsValue) / 1e6, "order", t.order.join(","));
  results.deal = { dealSig: dealt.signature, postSig: posted.signature, armSig: armed.signature, crank: ox.crankAddress(table).toBase58(), packValue: t.packValue.toString(), slabsValue: t.slabsValue.toString(), order: t.order };
  const faceUp = t.cards.filter((c) => c.revealed).length;
  log("face-up", faceUp, "sealed", t.cards.filter((c) => c.sealed && !c.revealed).length);

  // ── the draft ──
  const pickLog: { k: number; seat: number; card: number; auto: boolean; ms: number; sig: string; sealed: boolean; tier: number; value: string }[] = [];
  let triedNegatives = false;
  let triedSlab = false;
  const slabOpens: { card: number; ms: number; slotsAfterPick: number }[] = [];
  while (t.status === STATUS.DRAFTING) {
    t = (await fetchT(table))!;
    if (t.status !== STATUS.DRAFTING) break;
    const seat = seatOnClock(t)!;
    const k = t.picksMade;
    const who = players.find((p) => p.publicKey.equals(t.seats[seat]))!;
    const wc = erOf.get(who.publicKey.toBase58())!;
    if (!triedNegatives) {
      triedNegatives = true;
      const other = players.find((p) => !p.publicKey.equals(who.publicKey))!;
      await expectFail("pick out of turn", "NotYourPick", async () => sendAndConfirm(erOf.get(other.publicKey.toBase58())!, [await ox.pickIx(other.publicKey, table, 0)], [other], { label: "out of turn" }));
      await expectFail("auto-pick while the clock runs", "ClockRunning", async () => sendAndConfirm(eh, [await ox.autoPickIx(house.publicKey, table)], [house], { label: "early auto" }));
    }
    let r;
    let auto = false;
    let card: number;
    if (k === TIMEOUT_PICK) {
      // Nobody picks: the referee crank has to.
      const deadline = t.deadline;
      await waitFor("clock to run out", async () => (await eh.getSlot()) > Number(deadline), 30_000, 100);
      await expectFail("manual timed-out pick inside the referee's grace", "ClockRunning", async () => sendAndConfirm(eh, [await ox.autoPickIx(house.publicKey, table)], [house], { label: "manual auto" }));
      const tw = Date.now();
      const after = await waitFor("referee pick", async () => {
        const v = await fetchT(table);
        return v && v.picksMade > k ? v : null;
      }, 30_000, 100);
      const slotNow = await eh.getSlot();
      r = { ms: Date.now() - tw, signature: "by the referee crank" };
      auto = true;
      card = after.cards.findIndex((c) => c.pickNo === k);
      results.referee = { pick: k, autoPicks: after.autoPicks, slotsLateAtMost: slotNow - Number(deadline), seenMsAfterDeadline: r.ms };
      log("referee crank picked for the timed-out seat", `≤${slotNow - Number(deadline)} slots after the deadline`);
    } else {
      // Even seats chase slabs while they're left; odd seats take the best face-up card.
      const open = t.cards.map((c, i) => ({ c, i })).filter(({ c }) => c.pickedBy === NONE);
      const slabs = open.filter(({ c }) => c.sealed && !c.revealed);
      const faces = open.filter(({ c }) => !(c.sealed && !c.revealed)).sort((a, b) => Number(b.c.value - a.c.value));
      card = (seat % 2 === 0 && slabs.length ? slabs[0] : faces[0] ?? slabs[0]).i;
      if (k === 1) {
        const taken = t.cards.findIndex((c) => c.pickedBy !== NONE);
        await expectFail("pick a card already taken", "CardTaken", async () => sendAndConfirm(wc, [await ox.pickIx(who.publicKey, table, taken)], [who], { label: "taken" }));
      }
      const isSlab = t.cards[card].sealed && !t.cards[card].revealed;
      if (isSlab && !triedSlab) {
        triedSlab = true;
        // Peek-and-revert: pick a slab and read it inside the same transaction.
        await expectFail("open a slab in the pick's own slot", "RevealTooSoon", async () =>
          sendAndConfirm(wc, [await ox.pickIx(who.publicKey, table, card), await ox.openSlabIx(who.publicKey, table, card)], [who], { label: "pick+open" }),
        );
        // Delivering right behind the pick, before any tick can open it. Any
        // token accounts will do: the card is refused before they matter.
        const pool = ox.poolAddress();
        const early = await ox.program.methods
          .deliver(card)
          .accountsPartial({ payer: who.publicKey, house: ox.house, table, pool, poolAta: ox.ata(pool, ox.mints[0]), playerAta: ox.usdcAta(who.publicKey), tokenProgram: TOKEN_PROGRAM_ID })
          .instruction();
        await expectFail("deliver an unopened slab", "SlabNotOpen", async () =>
          sendAndConfirm(wc, [await ox.pickIx(who.publicKey, table, card), early], [who], { label: "pick+deliver" }),
        );
      }
      r = await sendAndConfirm(wc, [await ox.pickIx(who.publicKey, table, card)], [who], { label: `pick ${k}` });
      if (isSlab) {
        // From the next slot on, the picker opens it (unless the referee's tick already has).
        const pickedAt = r.slot ?? (await wc.getSlot());
        await waitFor("a later slot", async () => (await wc.getSlot()) > pickedAt, 10_000, 25);
        const o = await sendAndConfirm(wc, [await ox.openSlabIx(who.publicKey, table, card)], [who], { label: `open slab ${card}` });
        slabOpens.push({ card, ms: o.ms, slotsAfterPick: (o.slot ?? pickedAt) - pickedAt });
      }
    }
    t = (await fetchT(table))!;
    const c = t.cards[card];
    pickLog.push({ k, seat, card, auto, ms: r.ms, sig: r.signature, sealed: c.sealed, tier: c.tier, value: c.value.toString() });
    log(`pick ${String(k).padStart(2)} seat ${seat} → card ${String(card).padStart(2)} ${c.sealed ? "SLAB" : "face"} ${["C", "R", "CHASE"][c.tier]} ${CATALOGUE[c.slot].symbol} $${(Number(c.value) / 1e6).toFixed(2)} ${auto ? "(auto)" : ""} ${r.ms} ms`);
  }
  results.picks = pickLog;
  results.slabOpens = slabOpens;
  t = (await fetchT(table))!;
  if (t.cards.some((c) => c.sealed && !c.revealed)) throw new Error("a picked slab is still sealed");

  // ── deliver, close ──
  await expectFail("close before delivery", "NotDelivered", async () => sendAndConfirm(eh, [await ox.closeNightIx(house.publicKey, table)], [house], { label: "early close" }));
  for (let i = 0; i < CARDS; i++) {
    await sendAndConfirm(eh, await ox.deliverIxs(house.publicKey, t, i), [house], { label: `deliver ${i}` });
  }
  log("24 cards delivered");
  await expectFail("deliver twice", "AlreadyDelivered", async () => sendAndConfirm(eh, await ox.deliverIxs(house.publicKey, t, 0), [house], { label: "deliver again" }));
  const closed = await sendAndConfirm(eh, [await ox.closeNightIx(house.publicKey, table)], [house], { label: "close_night" });
  log("closed", closed.ms, "ms");
  const onSolana = await waitFor("table back on Solana", async () => {
    const v = await ox.fetchTable(base, table);
    return v && v.status === STATUS.CLOSED ? v : null;
  }, 90_000, 1000);
  log("table record on Solana, status closed");

  // ── verify from public data only ──
  const infos = CATALOGUE.map((c, i) => ({ decimals: c.decimals, expo: c.expo, kind: c.kind, priceRaw: onSolana.dealPrices[i], active: true }));
  const target = (onSolana.seatPrice * BigInt(SEATS) * BigInt(onSolana.rtpBps)) / 10_000n;
  const re = deal(onSolana.seed, target, infos);
  const sameCards = re.cards.every((c, i) => {
    const o = onSolana.cards[i];
    return o.slot === c.slot && o.tier === c.tier && o.amount === c.amount && o.sealed === c.sealed;
  });
  const sameOrder = re.order.every((s, i) => s === onSolana.order[i]);
  const saltOk = Buffer.from(saltOf(onSolana.seed)).equals(Buffer.from(onSolana.salt));
  const com = commitment(table, onSolana.salt, onSolana.order, re.cards.map((c) => ({ mint: ox.mints[c.slot], amount: c.amount, tier: c.tier, sealed: c.sealed })));
  const comOk = Buffer.from(com).equals(Buffer.from(onSolana.commitment));
  results.verify = { sameCards, sameOrder, saltOk, commitmentOk: comOk, closeSig: closed.signature };
  log("verify: cards", sameCards, "order", sameOrder, "salt", saltOk, "commitment", comOk);

  // Each player now holds their cards in their own private balance.
  const holdings: Record<string, string[]> = {};
  for (let s = 0; s < SEATS; s++) {
    const owner = onSolana.seats[s];
    const pc = erOf.get(owner.toBase58())!;
    const mine = onSolana.cards.filter((c) => c.pickedBy === s);
    holdings[owner.toBase58()] = [];
    for (const c of mine) {
      const b = await pc.getTokenAccountBalance(ox.ata(owner, ox.mints[c.slot])).then((x) => x.value.uiAmountString).catch(() => "unreadable");
      holdings[owner.toBase58()].push(`${CATALOGUE[c.slot].symbol}:${b}`);
    }
  }
  results.holdings = holdings;
  const outsiderView = await pub.getTokenAccountBalance(ox.ata(onSolana.seats[0], ox.mints[onSolana.cards.find((c) => c.pickedBy === 0)!.slot])).then((b) => b.value.amount).catch(() => "unreadable");
  results.outsiderSeesHolding = outsiderView;
  log("outsider view of seat 0 holding:", outsiderView);

  results.refusals = refusals;
  results.ok = sameCards && sameOrder && saltOk && comOk && refusals.every((r) => r.ok);
  results.finishedAt = new Date().toISOString();
  fs.mkdirSync(path.join(ROOT, "results"), { recursive: true });
  fs.writeFileSync(path.join(ROOT, NET_NAME === "mainnet" ? "results/e2e-mainnet.json" : "results/e2e-latest.json"), JSON.stringify(results, null, 2) + "\n");
  log(results.ok ? "E2E GREEN" : "E2E RED", `${refusals.filter((r) => r.ok).length}/${refusals.length} refusals`);
  if (!results.ok) process.exit(1);
}

main().catch((e) => {
  console.error(e?.message ?? e, e?.logs ?? "");
  process.exit(1);
});
