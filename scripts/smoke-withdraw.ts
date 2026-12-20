/**
 * A player with no SOL takes tokens home: the House builds the withdrawal and
 * signs it as fee payer, the player signs as owner.
 *
 *   HOUSE_URL=https://… npx tsx scripts/smoke-withdraw.ts keys/e2e/p0.json
 */
import { VersionedTransaction } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { sendRaw } from "@oxturn/sdk";
import { client, loadKeypair, log } from "./lib.ts";

const HOUSE = process.env.HOUSE_URL ?? "http://127.0.0.1:8787";
const ox = client();
const k = loadKeypair(process.argv[2] ?? "keys/e2e/p0.json");
const mint = ox.usdcMint;
const amount = 100_000n; // $0.10
const ata = getAssociatedTokenAddressSync(mint, k.publicKey);
const before = await ox.base.getTokenAccountBalance(ata).then((b) => BigInt(b.value.amount)).catch(() => 0n);
const sol = await ox.base.getBalance(k.publicKey);
log("player", k.publicKey.toBase58(), "SOL lamports", sol, "base tUSDC", before.toString());
const r = await fetch(`${HOUSE}/api/relay/withdraw`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ player: k.publicKey.toBase58(), mint: mint.toBase58(), amount: amount.toString() }) });
const j = await r.json();
if (!r.ok) throw new Error(JSON.stringify(j));
const tx = VersionedTransaction.deserialize(Buffer.from(j.tx, "base64"));
tx.sign([k]);
const s = await sendRaw(ox.base, tx.serialize(), 75_000);
log("withdrawal confirmed", s.ms, "ms", s.signature);
for (let i = 0; i < 40; i++) {
  const after = await ox.base.getTokenAccountBalance(ata).then((b) => BigInt(b.value.amount)).catch(() => 0n);
  if (after >= before + amount) {
    log("on Solana:", (after - before).toString(), "base units; player SOL unchanged:", (await ox.base.getBalance(k.publicKey)) === sol);
    process.exit(0);
  }
  await new Promise((res) => setTimeout(res, 1000));
}
throw new Error("withdrawal did not reach the Solana account in 40 s");
