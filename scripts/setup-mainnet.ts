/**
 * Mainnet setup: the House with a real-token catalogue, its private stock pool
 * in the rollup, and the platform-fee vault on real USDC. Idempotent.
 *
 *   NETWORK=mainnet HELIUS_API_KEY=… npx tsx scripts/setup-mainnet.ts
 *
 * Native SOL can't sit in a private rollup balance, so the SOL slot stays off
 * on mainnet and the Chase is dealt in BTC (cbBTC) or ETH (Wormhole).
 * Run scripts/buy-inventory.ts first so the House holds the tokens.
 */
import { PublicKey } from "@solana/web3.js";
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import { delegateSpl, ensureMagicAtaDestinationIx } from "@magicblock-labs/ephemeral-rollups-sdk";
import fs from "node:fs";
import { CATALOGUE, Oxturn, PROGRAM_ID, sendAndConfirm, type Deployment } from "@oxturn/sdk";
import { DEPLOYMENT_FILE, NET, NET_NAME, baseConnection, er, loadKeypair, log, sendBase, sleep } from "./lib.ts";

if (NET_NAME !== "mainnet") throw new Error("run with NETWORK=mainnet");

export const MAINNET_MINTS: Record<string, string | null> = {
  SOL: null,
  BTC: "cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij",
  ETH: "7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b963voxs",
  BONK: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
  WIF: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm",
  JUP: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
  JTO: "jtojtomepa8beP8AuQc6eXt5FriJwfFMwQx2v2f9mCL",
  PYTH: "HZ1JovNiVvGrGNiiYvEozEVgZ58xaU3RKwX8eACQBCt3",
  RAY: "4k3Dyjzvzp8eMZWUXbBCjEvwSkkk59S5iCNLY3QrkX6R",
  POPCAT: "7GCihgDB8fe6KNjn2MYtkzZcRjQy3t9GHdC8uHYmW2hr",
};
const USDC = new PublicKey("EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v");
/** House's own rollup USDC: welcomes come out of it and seat money lands in it. */
const USDC_IN_ROLLUP = BigInt(process.env.USDC_IN_ROLLUP ?? 1_000_000);

const base = baseConnection();
const house = loadKeypair("keys/house.json");
const feeOwner = loadKeypair("keys/fee-vault.json");

async function main() {
  log("mainnet · house", house.publicKey.toBase58(), "program", PROGRAM_ID.toBase58());
  let dep: Deployment;
  if (fs.existsSync(DEPLOYMENT_FILE)) dep = JSON.parse(fs.readFileSync(DEPLOYMENT_FILE, "utf8"));
  else {
    dep = {
      network: "mainnet",
      programId: PROGRAM_ID.toBase58(),
      houseAuthority: house.publicKey.toBase58(),
      house: Oxturn.houseAddress(house.publicKey).toBase58(),
      usdcMint: USDC.toBase58(),
      mints: CATALOGUE.map((c) => MAINNET_MINTS[c.symbol] ?? PublicKey.default.toBase58()),
      feeVaultOwner: feeOwner.publicKey.toBase58(),
      feeVault: getAssociatedTokenAddressSync(USDC, feeOwner.publicKey).toBase58(),
    };
    fs.writeFileSync(DEPLOYMENT_FILE, JSON.stringify(dep, null, 2) + "\n");
    log("wrote", DEPLOYMENT_FILE);
  }
  const ox = new Oxturn(dep, base);
  const active = CATALOGUE.map((c) => (MAINNET_MINTS[c.symbol] ? new PublicKey(MAINNET_MINTS[c.symbol]!) : null));

  if (!(await base.getAccountInfo(ox.feeVault))) {
    await sendBase(base, [createAssociatedTokenAccountIdempotentInstruction(house.publicKey, ox.feeVault, feeOwner.publicKey, USDC)], [house], "fee vault");
    log("fee vault", ox.feeVault.toBase58());
  }
  if (!(await base.getAccountInfo(ox.house))) {
    log("init_house", (await sendBase(base, [await ox.initHouseIx(house.publicKey, USDC, active)], [house], "init_house")).signature);
  }
  const poolInfo = await base.getAccountInfo(ox.poolAddress());
  if (poolInfo && poolInfo.owner.equals(PROGRAM_ID)) {
    log("delegate_pool", (await sendBase(base, [await ox.delegatePoolIx(house.publicKey)], [house], "delegate_pool")).signature);
    await sleep(3000);
  }

  const ehouse = await er(house);
  await sendAndConfirm(ehouse, [await ox.poolPermissionIx(house.publicKey)], [house], { label: "pool permission" });
  log("pool ledger is private");

  // Everything the House holds of each catalogue token goes into the pool.
  const pool = ox.poolAddress();
  for (let i = 0; i < CATALOGUE.length; i++) {
    const mint = active[i];
    if (!mint) continue;
    const have = await base.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, house.publicKey)).then((b) => BigInt(b.value.amount)).catch(() => 0n);
    if (have === 0n) {
      log("no", CATALOGUE[i].symbol, "on Solana; skipping");
      continue;
    }
    const ixs = await delegateSpl(house.publicKey, mint, have, { validator: NET.teeValidator, payer: house.publicKey, initIfMissing: true, initVaultIfMissing: true, initAtasIfMissing: true });
    log("deposited", CATALOGUE[i].symbol, have.toString(), (await sendBase(base, ixs, [house], `deposit ${CATALOGUE[i].symbol}`)).signature.slice(0, 16));
    await sleep(2500);
    const r = await sendAndConfirm(
      ehouse,
      [ensureMagicAtaDestinationIx(house.publicKey, pool, mint), createTransferInstruction(ox.ata(house.publicKey, mint), ox.ata(pool, mint), house.publicKey, have)],
      [house],
      { label: `fund pool ${CATALOGUE[i].symbol}` },
    );
    log("pool +", CATALOGUE[i].symbol, r.signature.slice(0, 16));
  }

  const usdcDeposit = await delegateSpl(house.publicKey, USDC, USDC_IN_ROLLUP, { validator: NET.teeValidator, payer: house.publicKey, initIfMissing: true, initVaultIfMissing: true, initAtasIfMissing: true });
  log("house rollup USDC +", USDC_IN_ROLLUP.toString(), (await sendBase(base, usdcDeposit, [house], "deposit USDC")).signature.slice(0, 16));
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
