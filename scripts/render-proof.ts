/**
 * Writes PROOF.md: every claim about the reference night as a clickable link,
 * built from results/e2e-latest.json and the table's history on Solana.
 *
 *   npx tsx scripts/render-proof.ts
 */
import fs from "node:fs";
import path from "node:path";
import { CATALOGUE, MAGICBLOCK, TIER_NAME, verifyNight } from "@oxturn/sdk";
import { NET, NET_NAME, ROOT, client } from "./lib.ts";

const MAIN = NET_NAME === "mainnet";
const e2e = JSON.parse(fs.readFileSync(path.join(ROOT, MAIN ? "results/e2e-mainnet.json" : "results/e2e-latest.json"), "utf8"));
const CL = MAIN ? "" : "?cluster=devnet";
const ox = client();
const sol = (sig: string) => `[${sig.slice(0, 8)}…](https://explorer.solana.com/tx/${sig}${CL})`;
const acc = (a: string) => `[\`${a}\`](https://explorer.solana.com/address/${a}${CL})`;
const tee = encodeURIComponent(NET.teeRpc);
const roll = (sig: string) => `[${sig.slice(0, 8)}…](https://explorer.solana.com/tx/${sig}?cluster=custom&customUrl=${tee})`;

const id: number = e2e.table.id;
const r = await verifyNight(ox, id);
const v = r.view;
const usd = (m: bigint | string) => `$${(Number(m) / 1e6).toFixed(2)}`;

const lines: string[] = [];
lines.push(MAIN ? `# Proof — mainnet` : `# Proof`, ``);
lines.push(MAIN
  ? `A proof night on Solana mainnet with real money: table ${id}, eight seats at $0.25 in real USDC, a pack of real tokens (cbBTC, Wormhole ETH, BONK, JUP), played end to end by \`NETWORK=mainnet scripts/e2e.ts\` on ${e2e.finishedAt?.slice(0, 10)}. Same program, same address as on devnet. The devnet reference night is in [PROOF.md](PROOF.md).`
  : `Every line links to the chain. The reference night is table ${id} on devnet, played end to end by \`scripts/e2e.ts\` on ${e2e.finishedAt?.slice(0, 10)}; re-run \`npx tsx packages/cli/src/main.ts verify ${id}\` to check it yourself. A proof night with real money on mainnet is in [PROOF-mainnet.md](PROOF-mainnet.md).`, ``);
lines.push(`Links marked *rollup* point at MagicBlock's private rollup (\`${NET.teeRpc}\`). It shows outsiders only what each account's permission allows, so some of them open redacted — that is the privacy working.`, ``);
lines.push(`## Deployment`, ``);
lines.push(`- Program: ${acc(ox.programId.toBase58())}`);
lines.push(`- House (PDA): ${acc(ox.house.toBase58())} · authority / fee payer ${acc(ox.houseAuthority.toBase58())}`);
lines.push(`- Fee vault (platform fee token account): ${acc(ox.feeVault.toBase58())}`);
lines.push(`- Stock pool (PDA, private in the rollup): ${acc(ox.poolAddress().toBase58())}`);
lines.push(`- MagicBlock programs used: eSPL / private payments ${acc(MAGICBLOCK.esplProgram.toBase58())}, VRF ${acc(MAGICBLOCK.vrfProgram.toBase58())}, Hydra (rollup) \`${MAGICBLOCK.hydraEphemeral.toBase58()}\`, delegation ${acc(MAGICBLOCK.delegationProgram.toBase58())}, pricing oracle ${acc(MAGICBLOCK.oracleProgram.toBase58())}`, ``);

lines.push(`## Table ${id}, start to finish`, ``);
lines.push(`Table account ${acc(r.table.toBase58())}. Its history on Solana (open → delegate → dealt table committed during the draft → closed and handed back):`, ``);
for (const h of r.solanaHistory) lines.push(`- ${h.time ? new Date(h.time * 1000).toISOString().replace(".000", "") : "?"} · ${sol(h.signature)}`);
lines.push(``, `### Eight seats, eight private payments`, ``);
lines.push(`Each seat: a private payment on Solana (USDC into the player's private balance, 2.5% to the fee vault, House as fee payer), then \`take_seat\` in the rollup.`, ``);
e2e.seats.forEach((s: any, i: number) => lines.push(`${i + 1}. payment ${sol(s.depositSig)} (${s.deposit} ms) · in the private balance +${s.arrive} ms · seat ${roll(s.seatSig)} *rollup* (${s.seat} ms)`));
lines.push(``, `Fee vault collected ${usd(e2e.feeVault.collected)} from this table.`, ``);
lines.push(`### The rip and the deal`, ``);
lines.push(`- The eighth \`take_seat\` requested VRF inside the enclave; the callback wrote the seed into the sealed account.`);
lines.push(`- Deal ${roll(e2e.deal.dealSig)} *rollup*: pack ${usd(e2e.deal.packValue)}, slabs together ${usd(e2e.deal.slabsValue)}, seat order ${e2e.deal.order.map((s: number) => s + 1).join("·")}.`);
lines.push(`- Commitment posted to Solana: ${roll(e2e.deal.postSig)} *rollup* (commit), commitment \`${Buffer.from(v.commitment).toString("hex")}\`.`);
lines.push(`- Referee crank armed: ${roll(e2e.deal.armSig)} *rollup* — Hydra crank \`${e2e.deal.crank}\`.`, ``);
lines.push(`### Twenty-four picks`, ``);
lines.push(`| # | Seat | Card | Was | Tier | Value | Tx |`, `|---|---|---|---|---|---|---|`);
for (const p of e2e.picks) {
  const c = v.cards[p.card];
  lines.push(`| ${p.k + 1} | ${p.seat + 1} | ${CATALOGUE[c.slot].symbol} ${c.amount} | ${p.sealed ? "slab" : "face up"} | ${TIER_NAME[c.tier]} | ${usd(BigInt(p.value))} | ${p.auto ? "referee crank" : roll(p.sig)} |`);
}
lines.push(``, `### Checks from public data`, ``);
for (const c of r.checks) lines.push(`- ${c.ok ? "✓" : "✗"} ${c.name} — ${c.detail}`);
lines.push(``, `### Refused`, ``);
for (const x of e2e.refusals) lines.push(`- ${x.ok ? "✓" : x.refused ? "✓ (refused earlier)" : "✗"} ${x.case} → \`${x.expected}\`${x.note ? ` — ${x.note}` : ""}`);
lines.push(``, `### Privacy`, ``);
lines.push(`- Seal readable by an outsider: ${e2e.sealHiddenFromOutsiders ? "no" : "yes"}.`);
lines.push(`- An outsider reading a player's private token balance sees: \`${e2e.outsiderSeesHolding}\`.`);
fs.writeFileSync(path.join(ROOT, MAIN ? "PROOF-mainnet.md" : "PROOF.md"), lines.join("\n") + "\n");
console.log(`wrote ${MAIN ? "PROOF-mainnet.md" : "PROOF.md"} for table`, id, r.ok ? "(verified)" : "(NOT verified)");
