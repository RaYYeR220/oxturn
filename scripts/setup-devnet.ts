/**
 * One-time devnet setup: catalogue twins, the House, its private stock pool in
 * the rollup, and the platform-fee vault. Idempotent; safe to re-run.
 *
 *   npx tsx scripts/setup-devnet.ts
 */
import { PublicKey } from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMint,
  createTransferInstruction,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { delegateSpl, deriveEphemeralAta, ensureMagicAtaDestinationIx } from "@magicblock-labs/ephemeral-rollups-sdk";
import fs from "node:fs";
import { CATALOGUE, MAGICBLOCK, NETWORK, Oxturn, PROGRAM_ID, sendAndConfirm, type Deployment } from "@oxturn/sdk";
import { DEPLOYMENT_FILE, baseConnection, er, loadKeypair, loadOrCreateKeypair, log, sendBase, sleep } from "./lib.ts";

const base = baseConnection();
const house = loadKeypair("keys/house.json");
const feeOwner = loadOrCreateKeypair("keys/fee-vault.json");

// Devnet twins the House already controls (mint authority = House), by symbol.
const EXISTING: Record<string, string> = {
  SOL: "6cQer29knGsiCYjyKG2Qhaj1uW5mS7LY84aDwPRLGdbw",
  BONK: "Duh1QSrqGW9USDzjavDWj8Zhu1JFkFfBq9X2XNZJs8BH",
  WIF: "EcgxFWWge7XJaFpV829226wvANX6kY7EoEAJ8ANztqDg",
  JUP: "HYqdCXZaLq18iwVrZv5uLz7JcvwznXcNtFvsLGDxvssu",
  JTO: "BeTd3KKeL6dkmnNT4v9EKuLdZPDgk6LKZbRtiHFjhy8e",
  PYTH: "AeFuqfUFYSTraXgJYT9ig7eBYmQF3cPB8JkZEnYhfcRw",
  RAY: "c9HDAi8xSHQdiEnsehJw9QS9JjdTZ5nq6eLUaKVbW4i",
  POPCAT: "CpbWZCKKh5HZpxenchn7mStEqapyYqpLmBwGfNXgVVq6",
};
const TUSDC = "4BnQMrHDeCSaZooN1kYUMKAjJK2H6rJw3FmEj3h5pkSK";

// Stock the pool holds inside the rollup, in whole tokens (~$3k–14k each at Dec 20 prices).
const POOL_TOKENS: Record<string, number> = {
  SOL: 200, BTC: 0.3, ETH: 8, BONK: 300_000_000, WIF: 7_500, JUP: 14_000, JTO: 3_200, PYTH: 43_000, RAY: 3_400, POPCAT: 25_000,
};
const USDC_IN_ROLLUP = 2_000; // the House's own rollup USDC (seat money lands here)

const units = (symbol: string, decimals: number, whole: number) =>
  BigInt(Math.round(whole * 10 ** Math.min(decimals, 6))) * 10n ** BigInt(Math.max(decimals - 6, 0));

async function main() {
  log("house authority", house.publicKey.toBase58(), "program", PROGRAM_ID.toBase58(), "fee owner", feeOwner.publicKey.toBase58());

  let dep: Deployment | null = fs.existsSync(DEPLOYMENT_FILE) ? JSON.parse(fs.readFileSync(DEPLOYMENT_FILE, "utf8")) : null;
  if (!dep) {
    const mints: string[] = [];
    for (const c of CATALOGUE) {
      if (EXISTING[c.symbol]) {
        mints.push(EXISTING[c.symbol]);
        continue;
      }
      const m = await createMint(base, house, house.publicKey, null, c.decimals);
      mints.push(m.toBase58());
      log("mint", c.symbol, m.toBase58());
    }
    const usdc = new PublicKey(TUSDC);
    dep = {
      network: "devnet",
      programId: PROGRAM_ID.toBase58(),
      houseAuthority: house.publicKey.toBase58(),
      house: Oxturn.houseAddress(house.publicKey).toBase58(),
      usdcMint: usdc.toBase58(),
      mints,
      feeVaultOwner: feeOwner.publicKey.toBase58(),
      feeVault: getAssociatedTokenAddressSync(usdc, feeOwner.publicKey).toBase58(),
    };
    fs.writeFileSync(DEPLOYMENT_FILE, JSON.stringify(dep, null, 2) + "\n");
    log("wrote", DEPLOYMENT_FILE);
  }
  const ox = new Oxturn(dep, base);

  // Fee vault: a plain USDC token account on Solana.
  if (!(await base.getAccountInfo(ox.feeVault))) {
    await sendBase(base, [createAssociatedTokenAccountIdempotentInstruction(house.publicKey, ox.feeVault, feeOwner.publicKey, ox.usdcMint)], [house], "fee vault");
    log("fee vault", ox.feeVault.toBase58());
  }

  if (!(await base.getAccountInfo(ox.house))) {
    const sig = await sendBase(base, [await ox.initHouseIx(house.publicKey, ox.usdcMint, ox.mints)], [house], "init_house");
    log("init_house", sig.signature);
  }
  const poolInfo = await base.getAccountInfo(ox.poolAddress());
  if (poolInfo && poolInfo.owner.equals(PROGRAM_ID)) {
    const sig = await sendBase(base, [await ox.delegatePoolIx(house.publicKey)], [house], "delegate_pool");
    log("delegate_pool", sig.signature);
    await sleep(3000);
  }

  // Base balances for the House: mint what the pool needs plus headroom.
  for (let i = 0; i < CATALOGUE.length; i++) {
    const c = CATALOGUE[i];
    const want = units(c.symbol, c.decimals, POOL_TOKENS[c.symbol] * 2);
    const ata = await getOrCreateAssociatedTokenAccount(base, house, ox.mints[i], house.publicKey);
    if (ata.amount < want) {
      await mintTo(base, house, ox.mints[i], ata.address, house, want - ata.amount);
      log("minted", c.symbol);
    }
  }
  const usdcAta = await getOrCreateAssociatedTokenAccount(base, house, ox.usdcMint, house.publicKey);
  log("house base tUSDC", usdcAta.amount.toString());

  // Into the rollup: House balances for each catalogue mint + USDC.
  const ehouse = await er(house);
  const erBal = async (owner: PublicKey, mint: PublicKey) => {
    try {
      return BigInt((await ehouse.getTokenAccountBalance(ox.ata(owner, mint))).value.amount);
    } catch {
      return 0n;
    }
  };
  const pool = ox.poolAddress();
  const deposits: [PublicKey, bigint, string][] = CATALOGUE.map((c, i) => [ox.mints[i], units(c.symbol, c.decimals, POOL_TOKENS[c.symbol]), c.symbol]);
  deposits.push([ox.usdcMint, BigInt(USDC_IN_ROLLUP) * 10n ** 6n, "USDC"]);
  for (const [mint, amount, symbol] of deposits) {
    const [eata] = deriveEphemeralAta(house.publicKey, mint);
    const eataInfo = await base.getAccountInfo(eata);
    const delegated = !!eataInfo && eataInfo.owner.equals(MAGICBLOCK.delegationProgram);
    const have = delegated ? await erBal(house.publicKey, mint) : 0n;
    const poolHas = symbol === "USDC" ? 0n : await erBal(pool, mint);
    if (poolHas > 0n || have >= amount) continue;
    const ixs = await delegateSpl(house.publicKey, mint, amount - have, {
      validator: NETWORK.teeValidator,
      payer: house.publicKey,
      initIfMissing: true,
      initVaultIfMissing: true,
      initAtasIfMissing: true,
    });
    const sig = await sendBase(base, ixs, [house], `deposit ${symbol}`);
    log("deposited into rollup", symbol, (amount - have).toString(), sig.signature.slice(0, 16));
  }
  await sleep(3000);

  // The pool: rollup-only token accounts owned by the pool PDA, funded by the House.
  await sendAndConfirm(ehouse, [await ox.poolPermissionIx(house.publicKey)], [house], { label: "pool permission" });
  log("pool ledger is private");
  for (let i = 0; i < CATALOGUE.length; i++) {
    const have = await erBal(pool, ox.mints[i]);
    const houseHas = await erBal(house.publicKey, ox.mints[i]);
    if (have > 0n || houseHas === 0n) continue;
    const r = await sendAndConfirm(
      ehouse,
      [ensureMagicAtaDestinationIx(house.publicKey, pool, ox.mints[i]), createTransferInstruction(ox.ata(house.publicKey, ox.mints[i]), ox.ata(pool, ox.mints[i]), house.publicKey, houseHas)],
      [house],
      { label: `fund pool ${CATALOGUE[i].symbol}` },
    );
    log("funded pool", CATALOGUE[i].symbol, r.signature.slice(0, 16), `${r.ms} ms`);
  }
  for (let i = 0; i < CATALOGUE.length; i++) log("pool", CATALOGUE[i].symbol.padEnd(6), (await erBal(pool, ox.mints[i])).toString());
  log("house rollup tUSDC", (await erBal(house.publicKey, ox.usdcMint)).toString());
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
