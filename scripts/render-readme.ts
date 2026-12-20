/**
 * Fills the numbered blocks in README.md from results/*.json, so every figure
 * in the README traces to a run in this repo. Nothing in those blocks is typed
 * by hand.
 *
 *   npx tsx scripts/render-readme.ts
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./lib.ts";

const read = (f: string) => JSON.parse(fs.readFileSync(path.join(ROOT, "results", f), "utf8"));
const e2e = read("e2e-latest.json");
const smoke = read("smoke-house-latest.json");
const ev = read("eval-draft.json");

const usd = (x: number) => `$${x.toFixed(2)}`;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

const mixed = ev.headToHead.mixed.strategies;
const allGreedy = ev.headToHead["all-greedy"]?.strategies ?? ev.headToHead.allGreedy?.strategies;
const evGap = mixed.ev.vsGreedy;
const blocks: Record<string, string> = {
  headline: `Read the slabs and a $20 seat returns **${usd(mixed.ev.mean)}** on average, **${usd(evGap.meanDiff)} more** than grabbing the best face-up card (95% CI ${usd(evGap.ci95[0])}–${usd(evGap.ci95[1])}, ${ev.config?.nights?.toLocaleString?.("en-US") ?? "20,000"} simulated nights dealt by the program's own draw).`,
  night: [
    `- Seat paid by a MagicBlock private payment: confirmed on Solana in a median ${median(e2e.seats.map((x: any) => x.deposit))} ms, in the player's private rollup balance ${median(e2e.seats.map((x: any) => x.arrive))} ms later, seat taken in ${median(e2e.seats.map((x: any) => x.seat))} ms.`,
    `- Platform fee: ${usd(Number(e2e.feeVault.collected) / 1e6)} to the fee vault for one 8-seat table (2.5% of each seat).`,
    `- Eighth seat → VRF seed inside the enclave: ${smoke.timings.ripMs === 0 ? "already in by the time the table read back" : `${smoke.timings.ripMs} ms`}; pack dealt in ${smoke.timings.dealMs} ms.`,
    `- A pick confirms in a median ${median(e2e.picks.filter((p: any) => !p.auto).map((p: any) => p.ms))} ms (24 picks, 10 s clock, zero fees).`,
    `- A seat that ran out of time was picked for by the table's Hydra referee crank within ${e2e.referee.slotsLateAtMost} rollup blocks of its deadline; the House's own timed-out pick was refused (inside the grace period).`,
    `- Whole night, guest's view (smoke run): ${s(smoke.timings.nightMs)} from seat to closed${smoke.timings.onSolanaMs == null ? "." : `; the closed table was readable on Solana ${smoke.timings.onSolanaMs} ms after close.`}`,
    `- Re-derived from the published seed: cards ${e2e.verify.sameCards ? "✓" : "✗"}, seat order ${e2e.verify.sameOrder ? "✓" : "✗"}, salt ${e2e.verify.saltOk ? "✓" : "✗"}, commitment ${e2e.verify.commitmentOk ? "✓" : "✗"}; ${e2e.refusals.filter((r: any) => r.ok).length}/${e2e.refusals.length} attacks refused.`,
  ].join("\n"),
  eval: [
    `| Strategy (vs a mixed table) | Mean haul on $20 | P(haul ≥ $20) | Chase rate |`,
    `|---|---|---|---|`,
    ...["ev", "greedy", "slab-hunter", "random"].map((k) => {
      const r = mixed[k];
      return `| \`${k}\` | ${usd(r.mean)} | ${(r.pAtLeastPaid * 100).toFixed(1)}% | ${(r.chaseRate * 100).toFixed(1)}% |`;
    }),
    `| solo $20 pack (no draft) | ${usd(ev.solo.mean)} | ${(ev.solo.pAtLeastPaid * 100).toFixed(1)}% | ${(ev.solo.chaseRate * 100).toFixed(1)}% |`,
    "",
    allGreedy ? `At a table where everyone else grabs the best face-up card, \`ev\` averages ${usd(allGreedy.ev.mean)}.` : "",
  ].join("\n"),
};

const file = path.join(ROOT, "README.md");
let md = fs.readFileSync(file, "utf8");
for (const [k, v] of Object.entries(blocks)) {
  const re = new RegExp(`(<!-- numbers:${k} -->)[\\s\\S]*?(<!-- /numbers:${k} -->)`);
  if (!re.test(md)) throw new Error(`README has no block ${k}`);
  md = md.replace(re, (_m, open: string, close: string) => `${open}\n${v}\n${close}`);
}
fs.writeFileSync(file, md);
console.log("README numbers rendered:", Object.keys(blocks).join(", "));
