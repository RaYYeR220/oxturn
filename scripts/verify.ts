/** npx tsx scripts/verify.ts <table id> — checks a closed night from public data. */
import { verifyNight } from "@oxturn/sdk";
import { client } from "./lib.ts";

const id = Number(process.argv[2] ?? 2);
const r = await verifyNight(client(), id);
console.log(`table ${r.id} ${r.table.toBase58()} (read from ${r.source})`);
for (const c of r.checks) console.log(`${c.ok ? "✓" : "✗"} ${c.name} — ${c.detail}`);
console.log(`solana history: ${r.solanaHistory.length} transactions`);
for (const s of r.solanaHistory) console.log(`  ${s.time ? new Date(s.time * 1000).toISOString() : "?"} ${s.signature}`);
console.log(r.ok ? "VERIFIED" : "NOT VERIFIED");
process.exit(r.ok ? 0 : 1);
