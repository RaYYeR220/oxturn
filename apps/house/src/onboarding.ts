/**
 * Getting a player to their first seat: test USDC on Solana, a private balance
 * opened inside the rollup, and seat deposits the House co-signs and pays the
 * network fees for.
 */
import { PublicKey, TransactionMessage, VersionedTransaction } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createMintToInstruction, createTransferInstruction } from "@solana/spl-token";
import { ensureMagicAtaDestinationIx, withdrawSpl } from "@magicblock-labs/ephemeral-rollups-sdk";
import { STATUS, platformFee, seatDepositTx } from "@oxturn/sdk";
import { base, config, house, houseRollup, log, ox, send, sendBase, short, usd } from "./context.ts";
import { ledger, relayed } from "./ledger.ts";
import { nameOf } from "./roster.ts";
import { store } from "./store.ts";

export class Refusal extends Error {
  constructor(readonly status: number, message: string, readonly extra: Record<string, unknown> = {}) {
    super(message);
  }
}

export function parsePlayer(v: unknown): PublicKey {
  let k: PublicKey;
  try {
    k = new PublicKey(String(v ?? ""));
  } catch {
    throw new Refusal(400, "player must be a base58 public key");
  }
  if (!PublicKey.isOnCurve(k.toBytes())) throw new Refusal(400, "player must be a wallet address");
  return k;
}

/** Sliding one-hour windows. */
class Limiter {
  private hits = new Map<string, number[]>();
  constructor(private perHour: number) {}
  /** Records a hit and says whether it was within the limit. */
  take(key: string): boolean {
    const hourAgo = Date.now() - 3_600_000;
    const arr = (this.hits.get(key) ?? []).filter((t) => t > hourAgo);
    if (arr.length >= this.perHour) {
      this.hits.set(key, arr);
      return false;
    }
    arr.push(Date.now());
    this.hits.set(key, arr);
    return true;
  }
  give(key: string) {
    this.hits.get(key)?.pop();
  }
}

const welcomeByIp = new Limiter(config.welcomePerIpHour);
const welcomeAll = new Limiter(config.welcomeGlobalHour);
const relayByPlayer = new Limiter(config.relayPerPlayerHour);
const relayByIp = new Limiter(config.relayPerIpHour);
const relayAll = new Limiter(config.relayGlobalHour);
const withdrawByPlayer = new Limiter(10);
const withdrawAll = new Limiter(200);

async function baseUsdc(owner: PublicKey): Promise<bigint> {
  try {
    return BigInt((await base.getTokenAccountBalance(ox.usdcAta(owner), "confirmed")).value.amount);
  } catch {
    return 0n;
  }
}

const welcoming = new Map<string, Promise<WelcomeResult>>();

export interface WelcomeResult {
  ok: true;
  already: boolean;
  baseUsdc: string;
  signatures: { mint?: string; welcome?: string };
}

/**
 * Once per wallet: mints test USDC to the player's Solana account, then opens
 * their private balance inside the rollup with a small transfer from the House.
 * After that first in-rollup transfer, a deposit reaches the rollup in seconds.
 */
export async function welcome(player: PublicKey, opts: { ip?: string; regular?: boolean } = {}): Promise<WelcomeResult> {
  const k = player.toBase58();
  const running = welcoming.get(k);
  if (running) return running;
  const w = store.welcomed[k];
  if (w?.welcomeSig) return { ok: true, already: true, baseUsdc: (await baseUsdc(player)).toString(), signatures: { mint: w.mintSig, welcome: w.welcomeSig } };
  if (!opts.regular) {
    const ip = opts.ip ?? "local";
    if (!welcomeByIp.take(ip)) throw new Refusal(429, "too many welcomes from this address, try again later");
    if (!welcomeAll.take("all")) {
      welcomeByIp.give(ip);
      throw new Refusal(429, "the House is busy welcoming players, try again in a few minutes");
    }
  }
  const p = doWelcome(player, !!opts.regular).finally(() => welcoming.delete(k));
  welcoming.set(k, p);
  return p;
}

async function doWelcome(player: PublicKey, regular: boolean): Promise<WelcomeResult> {
  const k = player.toBase58();
  const rec = (store.welcomed[k] ??= { at: Date.now() });
  const ata = ox.usdcAta(player);
  if (!rec.mintSig) {
    const r = await sendBase(
      [createAssociatedTokenAccountIdempotentInstruction(house.publicKey, ata, player, ox.usdcMint), createMintToInstruction(ox.usdcMint, ata, house.publicKey, config.welcomeUsdc)],
      [house],
      "welcome mint",
    );
    rec.mintSig = r.signature;
    store.touch();
  }
  const er = await houseRollup.get();
  const r = await send(
    er,
    [ensureMagicAtaDestinationIx(house.publicKey, player, ox.usdcMint), createTransferInstruction(ox.usdcAta(house.publicKey), ata, house.publicKey, config.welcomeRollupUsdc)],
    [house],
    { label: "welcome transfer" },
  );
  rec.welcomeSig = r.signature;
  rec.at = Date.now();
  store.bump("welcomes");
  const name = nameOf(k);
  store.emit({
    kind: "welcome",
    layer: "solana",
    sig: rec.mintSig,
    player: k,
    name,
    text: `${name ?? short(k)} ${regular ? "joined the regulars" : "walked in"}: ${usd(config.welcomeUsdc)} test USDC on Solana, private balance opened inside the rollup`,
    data: { rollupSig: r.signature, amount: config.welcomeUsdc.toString() },
  });
  log(`welcomed ${name ?? short(k)}`);
  return { ok: true, already: false, baseUsdc: (await baseUsdc(player)).toString(), signatures: { mint: rec.mintSig, welcome: rec.welcomeSig } };
}

/**
 * Builds the private-payment deposit for one seat, signed by the House as fee
 * payer. The player signs as the token owner and submits it to Solana, then
 * takes the seat inside the rollup with the money that just arrived.
 */
export async function relaySeat(player: PublicKey, tableId: number, ip: string) {
  if (!Number.isInteger(tableId) || tableId < 0) throw new Refusal(400, "tableId must be a table number");
  const t = ledger.tables.get(tableId);
  if (!t || ledger.source.get(tableId) !== "rollup") throw new Refusal(404, "no such table in the rollup");
  if (t.status !== STATUS.OPEN) throw new Refusal(409, "this table is no longer selling seats");
  if (!store.meta(tableId).ready) throw new Refusal(409, "this table is still being set up");
  if (t.seatsTaken >= 8) throw new Refusal(409, "every seat is taken");
  if (t.seats.some((s) => s.equals(player))) throw new Refusal(409, "you already hold a seat at this table");
  const k = player.toBase58();
  if (!relayByPlayer.take(k)) throw new Refusal(429, "too many seat deposits for this wallet, try again later");
  if (!relayByIp.take(ip) || !relayAll.take("all")) {
    relayByPlayer.give(k);
    throw new Refusal(429, "the relay is busy, try again in a minute");
  }
  const { tx, amount, fee } = await seatDepositTx(ox, { player, payer: house.publicKey, amount: t.seatPrice, tableId });
  tx.sign([house]);
  const now = Date.now();
  for (const [key, at] of relayed) if (now - at > 15 * 60_000) relayed.delete(key);
  relayed.set(`${tableId}:${k}`, now);
  store.bump("relaysIssued");
  return {
    tx: Buffer.from(tx.serialize()).toString("base64"),
    amount: amount.toString(),
    fee: fee.toString(),
    total: (amount + fee).toString(),
    tableId,
    table: t.address.toBase58(),
    feePayer: house.publicKey.toBase58(),
  };
}

/**
 * Builds a withdrawal from the player's private balance to their own Solana
 * token account, signed by the House as fee payer, so a guest with no SOL can
 * still take their cards home. The player signs as the token owner.
 */
export async function relayWithdraw(player: PublicKey, mintStr: unknown, amountStr: unknown) {
  let mint: PublicKey;
  try {
    mint = new PublicKey(String(mintStr));
  } catch {
    throw new Refusal(400, "mint must be a public key");
  }
  if (!ox.mints.some((m) => m.equals(mint)) && !ox.usdcMint.equals(mint)) throw new Refusal(400, "not a token Oxturn deals");
  let amount: bigint;
  try {
    amount = BigInt(String(amountStr));
  } catch {
    throw new Refusal(400, "amount must be an integer in base units");
  }
  if (amount <= 0n) throw new Refusal(400, "amount must be positive");
  const k = player.toBase58();
  if (!withdrawByPlayer.take(k)) throw new Refusal(429, "too many withdrawals for this wallet, try again later");
  if (!withdrawAll.take("all")) {
    withdrawByPlayer.give(k);
    throw new Refusal(429, "the relay is busy, try again in a minute");
  }
  const ixs = await withdrawSpl(player, mint, amount, { validator: ox.net.teeValidator, payer: house.publicKey, magicAtaSource: true, initAtasIfMissing: true });
  const { blockhash } = await base.getLatestBlockhash("confirmed");
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: house.publicKey, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message());
  tx.sign([house]);
  store.bump("withdrawsRelayed");
  return { tx: Buffer.from(tx.serialize()).toString("base64"), feePayer: house.publicKey.toBase58() };
}

export const seatFee = (price: bigint) => platformFee(price);
