"use client";
/**
 * What a player does, signed in the browser with their own key:
 * take a seat (a private payment from Solana into their private balance, then
 * `take_seat` inside the rollup), pick a card, withdraw tokens to Solana.
 */
import { PublicKey, Transaction, VersionedTransaction } from "@solana/web3.js";
import { AccountLayout } from "@solana/spl-token";
import { isMagicAtaTokenAccount, withdrawSpl } from "@magicblock-labs/ephemeral-rollups-sdk";
import { IDL, sendAndConfirm, sendRaw, type TableView } from "@oxturn/sdk";
import { NET, ox, playerKey, rollupAsPlayer } from "@/lib/chain";
import { refusal, rememberNight } from "@/lib/format";
import { HouseError, house } from "@/lib/house";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
export const PROGRAM_ERRORS = (IDL as unknown as { errors: { code: number; name: string; msg: string }[] }).errors;

/** The player's private balance of `mint` inside the rollup, or null when no private balance exists yet. */
export async function privateBalance(mint: PublicKey, owner = playerKey().publicKey): Promise<bigint | null> {
  const er = await rollupAsPlayer();
  const info = await er.getAccountInfo(ox().ata(owner, mint), "confirmed");
  // Until a private balance exists, the rollup shows a copy of the Solana account at the same address.
  if (!info || !isMagicAtaTokenAccount(info.data)) return null;
  return AccountLayout.decode(info.data).amount;
}

export type SeatStep = "welcome" | "payment" | "arriving" | "seating" | "seated";

export interface SeatResult {
  depositSig?: string;
  seatSig: string;
  amount?: bigint;
  fee?: bigint;
  depositMs?: number;
  arriveMs?: number;
  seatMs: number;
}

/**
 * The guest's way to a seat:
 * 1. once per wallet, the House mints test USDC on Solana and opens a private balance in the rollup;
 * 2. the seat money moves from Solana into that private balance as a MagicBlock private payment,
 *    paying the platform fee to the fee vault (the House co-signs as fee payer; the player signs and submits);
 * 3. once it arrives, `take_seat` inside the rollup moves it to the table.
 */
export async function takeSeat(tableId: number, onStep: (s: SeatStep, info?: Record<string, unknown>) => void): Promise<SeatResult> {
  const o = ox();
  const k = playerKey();
  const me = k.publicKey.toBase58();
  const table = o.tableAddress(tableId);

  let before = await privateBalance(o.usdcMint).catch(() => null);
  if (before === null) {
    onStep("welcome");
    await house.welcome(me);
    const end = Date.now() + 45_000;
    while (before === null) {
      if (Date.now() > end) throw new Error("Your private balance did not open in time. Try again in a moment.");
      await sleep(800);
      before = await privateBalance(o.usdcMint).catch(() => null);
    }
  }

  const live = await o.fetchTable(await rollupAsPlayer(), table);
  if (!live) throw new Error("This table is not in the rollup.");
  const price = live.seatPrice;
  const out: Partial<SeatResult> = {};

  if (before < price) {
    onStep("payment");
    const relay = await house.relaySeat(me, tableId);
    const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(relay.tx), (c) => c.charCodeAt(0)));
    tx.sign([k]);
    const d = await sendRaw(o.base, tx.serialize(), 75_000);
    out.depositSig = d.signature;
    out.depositMs = d.ms;
    out.amount = BigInt(relay.amount);
    out.fee = BigInt(relay.fee);
    onStep("arriving", { depositSig: d.signature, amount: relay.amount, fee: relay.fee });
    const t0 = Date.now();
    for (;;) {
      const now = await privateBalance(o.usdcMint).catch(() => null);
      if (now !== null && now >= before + BigInt(relay.amount)) break;
      if (Date.now() - t0 > 90_000) throw new Error("The payment confirmed on Solana but has not reached your private balance yet.");
      await sleep(200);
    }
    out.arriveMs = Date.now() - t0;
  }

  onStep("seating", { depositSig: out.depositSig, arriveMs: out.arriveMs });
  const er = await rollupAsPlayer();
  const s = await sendAndConfirm(er, await o.takeSeatIxs(k.publicKey, table), [k], { label: "take_seat", timeoutMs: 20_000 });
  rememberNight(me, tableId);
  onStep("seated", { seatSig: s.signature });
  return { ...out, seatSig: s.signature, seatMs: s.ms };
}

export interface PickResult {
  sig: string;
  ms: number;
}

/** One pick, signed by the player inside the rollup. Throws a `Refused` when the program says no. */
export async function pick(t: TableView, card: number): Promise<PickResult> {
  const k = playerKey();
  const er = await rollupAsPlayer();
  try {
    const r = await sendAndConfirm(er, [await ox().pickIx(k.publicKey, t.address, card)], [k], { label: "pick", timeoutMs: 15_000 });
    if (t.cards[card].sealed) void openSlabSoon(t, card);
    return { sig: r.signature, ms: r.ms };
  } catch (e) {
    const why = refusal(e, PROGRAM_ERRORS);
    if (why) throw new Refused(why.name, why.msg, (e as { signature?: string }).signature);
    throw e;
  }
}

/**
 * A slab's contents go public only in a later block than its pick, so nobody
 * can peek and undo. The table's referee crank opens it within a tick; the
 * picker's own client also asks right away so the card turns over sooner.
 */
async function openSlabSoon(t: TableView, card: number) {
  const k = playerKey();
  const er = await rollupAsPlayer();
  await new Promise((r) => setTimeout(r, 60));
  try {
    await sendAndConfirm(er, [await ox().openSlabIx(k.publicKey, t.address, card)], [k], { label: "open slab", timeoutMs: 10_000 });
  } catch {
    // Already opened by the crank or the House: nothing to do.
  }
}

export class Refused extends Error {
  constructor(readonly code: string, message: string, readonly signature?: string) {
    super(message);
  }
}

/** Lamports a withdrawal needs on Solana: fees plus the rent of the Solana token account it may create. */
export const WITHDRAW_LAMPORTS = 6_000_000;

/**
 * Moves `amount` of `mint` out of the private balance into the player's own
 * Solana token account. The player pays the Solana fees when they hold SOL;
 * otherwise the House is asked to co-sign as fee payer.
 */
export async function withdraw(mint: PublicKey, amount: bigint, onStep: (s: "signing" | "landing") => void): Promise<{ sig: string }> {
  const o = ox();
  const k = playerKey();
  const owner = k.publicKey;
  const lamports = await o.base.getBalance(owner, "confirmed");
  onStep("signing");
  if (lamports >= WITHDRAW_LAMPORTS) {
    const ixs = await withdrawSpl(owner, mint, amount, { validator: NET.teeValidator, payer: owner, magicAtaSource: true, initAtasIfMissing: true });
    const tx = new Transaction().add(...ixs);
    tx.feePayer = owner;
    tx.recentBlockhash = (await o.base.getLatestBlockhash("confirmed")).blockhash;
    tx.sign(k);
    onStep("landing");
    const r = await sendRaw(o.base, tx.serialize(), 75_000);
    return { sig: r.signature };
  }
  let relayed: { tx: string };
  try {
    relayed = await house.relayWithdraw(owner.toBase58(), mint.toBase58(), amount.toString());
  } catch (e) {
    if (e instanceof HouseError && e.status === 404) throw new NeedsSol();
    throw e;
  }
  const tx = VersionedTransaction.deserialize(Uint8Array.from(atob(relayed.tx), (c) => c.charCodeAt(0)));
  tx.sign([k]);
  onStep("landing");
  const r = await sendRaw(o.base, tx.serialize(), 75_000);
  return { sig: r.signature };
}

export class NeedsSol extends Error {
  constructor() {
    super("Withdrawing pays Solana network fees (about 0.006 devnet SOL). Send a little devnet SOL to this player's address, then try again.");
  }
}
