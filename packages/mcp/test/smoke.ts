/**
 * Smoke test: starts the MCP server over stdio with the official client and
 * plays one whole night as an agent: list_tables → join_table → get_table until
 * it is on the clock → suggest_pick → pick (three times; one wait uses
 * wait_for_turn) → my_holdings → verify_night once the night has closed.
 *
 *   HOUSE_URL=http://127.0.0.1:8787 npx tsx packages/mcp/test/smoke.ts
 *   npx tsx packages/mcp/test/smoke.ts --read-only     # reads only, spends nothing
 *
 * A fresh agent keypair is written to the system temp folder unless OXTURN_KEY is set.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const READ_ONLY = process.argv.includes("--read-only");
const EXPECTED = ["list_tables", "get_table", "join_table", "suggest_pick", "wait_for_turn", "pick", "my_holdings", "verify_night"];
const dir = path.join(os.tmpdir(), "oxturn-smoke");
fs.mkdirSync(dir, { recursive: true });
const key = process.env.OXTURN_KEY ?? path.join(dir, READ_ONLY ? "reader.json" : `agent-${Date.now()}.json`);

type ToolResult = { content: { type: string; text?: string }[]; isError?: boolean };
const t0 = Date.now();
const clock = () => `[${((Date.now() - t0) / 1000).toFixed(1).padStart(6)}s]`;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const transcript: { at: number; tool: string; args: unknown; summary: string; ms: number }[] = [];

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["--import", "tsx", path.join(pkg, "src/index.ts")],
  cwd: pkg,
  env: { ...(process.env as Record<string, string>), OXTURN_KEY: key, HOUSE_URL: process.env.HOUSE_URL ?? "http://127.0.0.1:8787" },
  stderr: "inherit",
});
const client = new Client({ name: "oxturn-smoke", version: "0.1.0" });

async function call(name: string, args: Record<string, unknown> = {}, quiet = false): Promise<any> {
  const s = Date.now();
  const r = (await client.callTool({ name, arguments: args }, undefined, { timeout: 180_000 })) as ToolResult;
  const ms = Date.now() - s;
  const texts = r.content.filter((c) => c.type === "text").map((c) => c.text ?? "");
  assert.ok(!r.isError, `${name} returned an error: ${texts.join(" ")}`);
  const [summary, body] = texts;
  transcript.push({ at: s - t0, tool: name, args, summary, ms });
  if (!quiet) console.log(`${clock()} ${name}(${JSON.stringify(args)}) ${ms} ms\n         ${summary}`);
  return JSON.parse(body);
}

async function readOnly() {
  const lobby = await call("list_tables");
  const recent = lobby.recent[0];
  assert.ok(recent, "no recently closed night to read");
  const t = await call("get_table", { id: recent.id });
  assert.equal(t.picks.length, 24);
  await call("suggest_pick", { id: recent.id });
  const v = await call("verify_night", { id: recent.id });
  for (const c of v.checks) console.log(`           ${c.ok ? "✓" : "✗"} ${c.name} — ${c.detail}`);
  assert.equal(v.ok, true);
  await call("my_holdings");
}

async function playNight() {
  const T: Record<string, number> = {};
  await call("list_tables");
  const joined = await call("join_table");
  const id: number = joined.table;
  const mySeat: number = joined.seat;
  Object.assign(T, joined.timings ?? {});
  const seatedAt = Date.now();

  const myPicks: { pick: number; card: number; symbol: string | null; usd: number | null; fromSlab: boolean; ms: number | null; by: "agent" | "crank"; secondsLeft: number | null }[] = [];
  const handled = new Set<number>();
  let usedWait = false;
  let lastStatus = "";
  let closedAt = 0;
  let view: any;
  let polls = 0;
  let pollErrors = 0;
  for (;;) {
    try {
      view = await call("get_table", { id }, true);
    } catch (e) {
      // Logged; fatal after five.
      if (++pollErrors >= 5) throw e;
      console.log(`${clock()} get_table error #${pollErrors}: ${(e as Error).message}`);
      await sleep(1000);
      continue;
    }
    polls++;
    if (view.status !== lastStatus) {
      console.log(`${clock()} table ${id} is ${view.status} (${view.seats_taken}/8 seated)`);
      if (view.status !== "open" && !T.fill_ms) T.fill_ms = Date.now() - seatedAt;
      if (view.status === "drafting") {
        T.dealt_after_seat_ms = Date.now() - seatedAt;
        console.log(`         seats: ${view.seats.map((s: any) => `${s.seat}:${s.name ?? s.player.slice(0, 4)}`).join(" ")} · order ${view.order.join(",")} · pack $${view.pack_usd} · slabs $${view.slabs_usd} · your picks ${view.my_picks.join(", ")}`);
      }
      if (view.status === "drafted") T.draft_ms = Date.now() - seatedAt - (T.dealt_after_seat_ms ?? 0);
      if (view.status === "closed" && !closedAt) closedAt = Date.now();
      lastStatus = view.status;
    }
    if (view.my_turn && !handled.has(view.picks_made)) {
      handled.add(view.picks_made);
      console.log(`${clock()} on the clock at pick ${view.picks_made + 1}/24 with ${view.seconds_left} s left`);
      const s = await call("suggest_pick", { id });
      const p = await call("pick", { id, card: s.suggestion.card });
      myPicks.push({ pick: p.pick, card: p.card, symbol: p.got?.symbol ?? null, usd: p.got?.usd ?? null, fromSlab: !!p.got?.from_slab, ms: p.ms, by: "agent", secondsLeft: view.seconds_left });
      continue;
    }
    // Between picks, block on wait_for_turn once instead of polling.
    if (view.status === "drafting" && myPicks.length >= 1 && view.my_next_pick !== null && !usedWait && !view.my_turn) {
      usedWait = true;
      const w = await call("wait_for_turn", { id, timeout_s: 90 });
      if (w.reason === "your turn") {
        handled.add(w.table.picks_made);
        const p = await call("pick", { id, card: w.suggestion.card });
        myPicks.push({ pick: p.pick, card: p.card, symbol: p.got?.symbol ?? null, usd: p.got?.usd ?? null, fromSlab: !!p.got?.from_slab, ms: p.ms, by: "agent", secondsLeft: w.table.seconds_left });
      }
      continue;
    }
    if (closedAt && (view.read_from === "solana" || Date.now() - closedAt > 60_000)) break;
    if (view.status === "cancelled") throw new Error(`table ${id} was cancelled`);
    if (Date.now() - seatedAt > 15 * 60_000) throw new Error("the night did not finish in 15 minutes");
    await sleep(300);
  }
  T.night_ms = Date.now() - seatedAt;
  T.settled_after_close_ms = view.read_from === "solana" ? Date.now() - closedAt : -1;

  // Picks the clock made for the agent, if any.
  for (const p of view.picks.filter((p: any) => p.seat === mySeat)) {
    if (!myPicks.some((m) => m.pick === p.pick)) myPicks.push({ pick: p.pick, card: p.card, symbol: p.symbol, usd: p.usd, fromSlab: !!p.slab, ms: null, by: "crank", secondsLeft: null });
  }
  myPicks.sort((a, b) => a.pick - b.pick);
  console.log(`${clock()} ${view.status}, settled on Solana: ${view.read_from === "solana"} · ${polls} get_table polls`);

  const h = await call("my_holdings");
  const v = await call("verify_night", { id });
  for (const c of v.checks) console.log(`           ${c.ok ? "✓" : "✗"} ${c.name} — ${c.detail}`);

  const drafted = view.picks.filter((p: any) => p.seat === mySeat);
  const result = {
    table: id,
    seat: mySeat,
    picks: myPicks,
    haul_usd: Math.round(drafted.reduce((a: number, p: any) => a + (p.usd ?? 0), 0) * 100) / 100,
    holdings: h.private,
    verify: { ok: v.ok, passed: v.passed, read_from: v.read_from },
    timings: T,
    pickLatencyMs: myPicks.filter((p) => p.ms !== null).map((p) => p.ms),
    getTablePolls: polls,
    getTableErrors: pollErrors,
  };
  console.log(JSON.stringify(result, null, 2));
  fs.writeFileSync(path.join(dir, "smoke-latest.json"), JSON.stringify({ result, transcript }, null, 2));

  assert.equal(view.status, "closed");
  assert.equal(drafted.length, 3, "the agent should have drafted three cards");
  assert.ok(myPicks.filter((p) => p.by === "agent").length >= 2, "the agent made fewer than two of its picks itself");
  assert.ok(drafted.every((p: any) => p.delivered), "every drafted card should be delivered");
  for (const p of drafted) {
    const row = h.private.find((r: any) => r.symbol === p.symbol);
    assert.ok(row && Number(row.amount) > 0, `${p.symbol} should be in the agent's private balance`);
  }
  assert.equal(v.ok, true, "verify_night should pass");
}

async function main() {
  await client.connect(transport);
  const info = client.getServerVersion();
  console.log(`${clock()} connected to ${info?.name} ${info?.version} (agent key ${key})`);
  const { tools } = await client.listTools();
  const names = tools.map((t) => t.name);
  console.log(`${clock()} tools: ${names.join(", ")}`);
  assert.deepEqual([...names].sort(), [...EXPECTED].sort());
  for (const t of tools) assert.ok((t.description ?? "").length > 60, `${t.name} needs a description`);
  if (READ_ONLY) await readOnly();
  else await playNight();
  console.log(`${clock()} SMOKE GREEN`);
  await client.close();
}

main().catch(async (e) => {
  console.error(`${clock()} SMOKE RED:`, e?.message ?? e);
  fs.writeFileSync(path.join(dir, "smoke-latest.json"), JSON.stringify({ error: String(e?.message ?? e), transcript }, null, 2));
  await client.close().catch(() => {});
  process.exit(1);
});
