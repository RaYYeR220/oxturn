/**
 * Buys the House's mainnet pack stock with USDC through Jupiter.
 *
 *   NETWORK=mainnet HELIUS_API_KEY=… npx tsx scripts/buy-inventory.ts [usdPerMajor=6] [usdPerOther=1.5]
 */
import { VersionedTransaction } from "@solana/web3.js";
import { sendRaw } from "@oxturn/sdk";
import { MAINNET_MINTS } from "./mainnet-catalogue.ts";
import { NET_NAME, baseConnection, loadKeypair, log, sleep } from "./lib.ts";

if (NET_NAME !== "mainnet") throw new Error("run with NETWORK=mainnet");
const USDC = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const JUP = "https://lite-api.jup.ag/swap/v1";
const base = baseConnection();
const house = loadKeypair("keys/house.json");
const perMajor = Number(process.argv[2] ?? 6);
const perOther = Number(process.argv[3] ?? 1.5);

for (const [symbol, mint] of Object.entries(MAINNET_MINTS)) {
  if (!mint) continue;
  const usd = symbol === "BTC" || symbol === "ETH" ? perMajor : perOther;
  const amount = Math.round(usd * 1e6);
  const quote = await (await fetch(`${JUP}/quote?inputMint=${USDC}&outputMint=${mint}&amount=${amount}&slippageBps=100`)).json();
  if (!quote.outAmount) throw new Error(`${symbol}: no route ${JSON.stringify(quote).slice(0, 200)}`);
  const swap = await (
    await fetch(`${JUP}/swap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ quoteResponse: quote, userPublicKey: house.publicKey.toBase58(), wrapAndUnwrapSol: false, dynamicComputeUnitLimit: true }),
    })
  ).json();
  const tx = VersionedTransaction.deserialize(Buffer.from(swap.swapTransaction, "base64"));
  tx.sign([house]);
  const r = await sendRaw(base, tx.serialize(), 90_000);
  log(`bought ${symbol} for $${usd}: ${quote.outAmount} base units`, r.signature);
  await sleep(1500);
}
