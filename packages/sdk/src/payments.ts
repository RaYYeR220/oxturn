/**
 * Seat money enters the rollup as a MagicBlock private payment: the player's
 * USDC moves from Solana into their own private balance through the eSPL
 * shuttle, paying Oxturn's platform fee on the way. One transaction carries the
 * fee, the private transfer and a `chip_in` note naming the table, so the
 * payment, the fee and the program all show up together on Solana.
 */
import { Connection, PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";
import { createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { transferSpl } from "@magicblock-labs/ephemeral-rollups-sdk";
import { PLATFORM_FEE_BPS } from "./constants";
import type { Oxturn } from "./client";

export interface SeatDeposit {
  tx: VersionedTransaction;
  amount: bigint;
  fee: bigint;
}

export const platformFee = (amount: bigint, bps = PLATFORM_FEE_BPS) => (amount * bps) / 10_000n;

/**
 * Builds (unsigned) the deposit for one seat. `payer` pays the network fee and
 * the eSPL setup rent and must co-sign; the player signs as the token owner.
 */
export async function seatDepositTx(
  ox: Oxturn,
  p: { player: PublicKey; payer: PublicKey; amount: bigint; tableId: number; feeBps?: bigint },
): Promise<SeatDeposit> {
  const fee = platformFee(p.amount, p.feeBps);
  const playerAta = getAssociatedTokenAddressSync(ox.usdcMint, p.player);
  const ixs: TransactionInstruction[] = [];
  if (fee > 0n) ixs.push(createTransferInstruction(playerAta, ox.feeVault, p.player, fee));
  ixs.push(
    ...(await transferSpl(p.player, p.player, ox.usdcMint, p.amount, {
      visibility: "private",
      fromBalance: "base",
      toBalance: "ephemeral",
      payer: p.payer,
      validator: ox.net.teeValidator,
      initIfMissing: true,
      initAtasIfMissing: true,
      initVaultIfMissing: false,
    })),
  );
  ixs.push(await ox.chipInIx(p.player, p.tableId, p.amount));
  const lut = (await ox.base.getAddressLookupTable(ox.net.lookupTable)).value;
  const { blockhash } = await ox.base.getLatestBlockhash("confirmed");
  const msg = new TransactionMessage({ payerKey: p.payer, recentBlockhash: blockhash, instructions: ixs }).compileToV0Message(lut ? [lut] : []);
  return { tx: new VersionedTransaction(msg), amount: p.amount, fee };
}

/** Sends a signed transaction and polls until it is confirmed, resending every 2 s. */
export async function sendRaw(conn: Connection, raw: Uint8Array, timeoutMs = 60_000): Promise<{ signature: string; ms: number }> {
  const t0 = performance.now();
  const signature = await conn.sendRawTransaction(raw, { skipPreflight: false, maxRetries: 0 });
  const end = Date.now() + timeoutMs;
  let last = Date.now();
  for (;;) {
    const st = (await conn.getSignatureStatuses([signature])).value[0];
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
      if (st.err) throw new Error(`${signature} failed: ${JSON.stringify(st.err)}`);
      return { signature, ms: Math.round(performance.now() - t0) };
    }
    if (Date.now() > end) throw new Error(`${signature} not confirmed in time`);
    if (Date.now() - last > 2_000) {
      last = Date.now();
      conn.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
    }
    await new Promise((r) => setTimeout(r, 300));
  }
}
