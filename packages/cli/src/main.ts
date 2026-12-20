/**
 * oxturn verify <table>   check a closed night from Solana alone
 * oxturn table <table>    show a table: seats, pack, picks, odds
 * oxturn tables [n]       the latest tables and their state
 */
import { Connection } from "@solana/web3.js";
import {
  CATALOGUE,
  NETWORK,
  NONE,
  Oxturn,
  STATUS_NAME,
  TIER_NAME,
  chaseOdds,
  hauls,
  publicTeeConnection,
  seatOnClock,
  verifyNight,
  type Deployment,
  type TableView,
} from "@oxturn/sdk";
import deployment from "@oxturn/sdk/deployment.devnet.json" with { type: "json" };

const base = new Connection(process.env.BASE_RPC ?? NETWORK.baseRpc, "confirmed");
const ox = new Oxturn(deployment as Deployment, base);
const rollup = publicTeeConnection();
const usd = (m: bigint) => `$${(Number(m) / 1e6).toFixed(2)}`;
const short = (s: string) => `${s.slice(0, 4)}…${s.slice(-4)}`;

async function read(id: number): Promise<TableView | null> {
  const addr = ox.tableAddress(id);
  return (await ox.fetchTable(rollup, addr).catch(() => null)) ?? (await ox.fetchTable(base, addr));
}

function show(t: TableView) {
  console.log(`table ${t.id} · ${STATUS_NAME[t.status]} · ${t.seatsTaken}/8 seats · ${usd(t.seatPrice)} a seat · pack ${usd(t.packValue)} · slabs ${usd(t.slabsValue)}`);
  t.seats.forEach((s, i) => {
    const pos = t.order.indexOf(i);
    console.log(`  seat ${i + 1} ${short(s.toBase58())}${t.status >= 3 && pos >= 0 ? ` · picks #${pos + 1} in round one` : ""}`);
  });
  if (t.status < 3) return;
  t.cards.forEach((c, i) => {
    const face =
      c.sealed && !c.revealed
        ? "▒▒ sealed slab"
        : `${CATALOGUE[c.slot].symbol.padEnd(6)} ${c.amount.toString().padStart(14)} ${usd(c.value).padStart(8)} ${TIER_NAME[c.tier]}${c.sealed ? " (was a slab)" : ""}`;
    console.log(`  ${String(i + 1).padStart(2)} ${face}${c.pickedBy !== NONE ? `  → seat ${c.pickedBy + 1} at pick ${c.pickNo + 1}` : ""}`);
  });
  const o = chaseOdds(t.cards);
  console.log(o.found ? "  the Chase is out" : `  the Chase is under one of ${o.slabsLeft} slabs (${(o.perSlab * 100).toFixed(0)}% each)`);
  const on = seatOnClock(t);
  if (on !== null) console.log(`  on the clock: seat ${on + 1}, pick ${t.picksMade + 1} of 24`);
  hauls(t).forEach((h, s) => {
    if (h.length) console.log(`  seat ${s + 1} haul ${usd(h.reduce((a, c) => a + c.value, 0n))} (${h.map((c) => CATALOGUE[c.slot].symbol).join(", ")})`);
  });
}

const [cmd, arg] = process.argv.slice(2);
if (cmd === "verify" && arg) {
  const r = await verifyNight(ox, Number(arg), rollup);
  console.log(`table ${r.id} ${r.table.toBase58()} (read from ${r.source})`);
  for (const c of r.checks) console.log(`${c.ok ? "✓" : "✗"} ${c.name} — ${c.detail}`);
  console.log(r.ok ? "VERIFIED" : "NOT VERIFIED");
  process.exit(r.ok ? 0 : 1);
} else if (cmd === "table" && arg) {
  const t = await read(Number(arg));
  if (!t) throw new Error("no such table");
  show(t);
} else if (cmd === "tables") {
  const { tablesCreated } = await ox.houseState();
  const n = Math.min(Number(arg ?? 10), tablesCreated);
  for (let id = tablesCreated - 1; id >= tablesCreated - n; id--) {
    const t = await read(id);
    if (t) console.log(`${String(id).padStart(4)} ${STATUS_NAME[t.status].padEnd(9)} ${t.seatsTaken}/8 seats  pack ${usd(t.packValue)}  picks ${t.picksMade}/24`);
  }
} else {
  console.log("usage: oxturn verify <table> | oxturn table <table> | oxturn tables [n]");
}
