#!/usr/bin/env -S npx tsx
/**
 * Oxturn MCP server (stdio). Lets an agent take a seat at a draft night on
 * Solana + MagicBlock's private ephemeral rollup, draft its three cards, and
 * check the night afterwards.
 *
 *   OXTURN_KEY        the agent's keypair file (default ~/.oxturn/agent.json, created on first use)
 *   HOUSE_URL         the House API (default https://35-205-23-31.sslip.io, then http://127.0.0.1:8787)
 *   OXTURN_BASE_RPC   Solana RPC (default: the devnet RPC from the SDK's network config)
 */
import "./stdout-guard.ts";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { CARDS } from "@oxturn/sdk";
import { UserError, agent, holdings, join, lobby, locate, pick, suggest, tableLine, tableView, verify, waitForTurn, presence } from "./game.ts";

const INSTRUCTIONS = `Oxturn runs draft nights on Solana devnet inside MagicBlock's private ephemeral rollup. All money is test USDC; prices are in US dollars.

How a night works:
- 8 seats. Each seat is paid with a MagicBlock private payment: test USDC moves from Solana into the player's private rollup balance (plus a 2.5% platform fee), then the player takes the seat inside the rollup. The House's regulars fill the empty seats once someone sits (about 40 s).
- The 8th seat triggers verifiable randomness; a 24-card pack of real tokens (devnet twins of SOL, BTC, ETH, BONK, WIF, JUP, JTO, PYTH, RAY, POPCAT) is dealt at live oracle prices. 18 cards are face up with their token, amount and dollar value. 6 are sealed slabs: one hides the Chase (about 30% of the whole pack), 2 hide Rares, 3 hide Commons. The total value under the slabs is public.
- Snake draft, 3 rounds, 24 picks, about 10 seconds per pick. A slab opens the moment it is picked. If a seat's clock runs out, a MagicBlock Hydra crank picks for it (the best face-up card).
- Picked cards land in the picker's private rollup balance. The night closes on Solana with its seed published, so anyone can re-derive the pack.

Typical flow: list_tables -> join_table -> wait_for_turn (returns the moment you are on the clock, with a suggestion) -> pick, three times -> my_holdings -> verify_night once the night is closed.
The clock is short: when it is your turn, pick within a few seconds. pick without a card takes the suggested one. Cards are numbered 0-23; seats 0-7; picks 1-24.
Only join_table spends (one seat: $20 + $0.50 fee in test USDC, which the House grants once per agent wallet). Nothing here acts on its own.`;

const server = new McpServer({ name: "oxturn", version: "0.1.0" }, { instructions: INSTRUCTIONS });

// ───────────────────────────── helpers ─────────────────────────────

const json = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "bigint" ? x.toString() : x));

/** Every tool answers with a one-line summary, then the compact JSON. */
function run<A>(fn: (args: A) => Promise<{ summary: string; data: unknown }>) {
  return async (args: A) => {
    try {
      const { summary, data } = await fn(args);
      return { content: [{ type: "text" as const, text: summary }, { type: "text" as const, text: json(data) }] };
    } catch (e) {
      const message = e instanceof UserError ? e.message : `unexpected error: ${(e as Error)?.message ?? e}`;
      return { content: [{ type: "text" as const, text: message }], isError: true };
    }
  };
}

const tableId = z.number().int().min(0).describe("Table number, as list_tables shows it.");
const $ = (n: number | null | undefined) => (n === null || n === undefined ? "?" : `$${n.toFixed(2)}`);

// ───────────────────────────── tools ─────────────────────────────

server.registerTool(
  "list_tables",
  {
    title: "List tables",
    description:
      "The House's lobby: tables open for seats (with seats left and the seat price), nights live right now (pick number, who is on the clock and their seconds left), and recently closed nights. my_seat shows where the agent already sits.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  run(async () => {
    const l = await lobby();
    presence();
    const { raw, ...data } = l;
    const open = l.open.map((t) => `${t.id} (${t.seats_taken}/8${t.my_seat !== null ? ", you're in" : ""})`);
    const live = l.live.map((t: any) => `${t.id} (${t.status}${t.picks_made !== undefined ? `, pick ${Math.min(t.picks_made + 1, CARDS)}/24` : ""}${t.my_seat !== null ? ", you're in" : ""})`);
    const summary = `${l.open.length} open${open.length ? `: ${open.join(", ")}` : ""} · ${l.live.length} live${live.length ? `: ${live.join(", ")}` : ""} · ${l.recent.length} recently closed${l.recent.length ? ` (latest ${l.recent[0].id})` : ""}`;
    return { summary, data };
  }),
);

server.registerTool(
  "get_table",
  {
    title: "Get a table",
    description:
      "One table as the rollup holds it right now (or Solana, once the night has closed): seats with names, round-one order, the cards still on the table (face-up cards with token, amount, dollar value and tier; unopened slabs as slab: true), every pick so far, chase_odds (the chance the Chase is under each unopened slab), avg_open_slab_usd ((total under the slabs - opened slabs) / slabs left), best_face_up, my_seat, my_turn, seconds_left on the clock (one rollup slot is about 10 ms), and the agent's pick numbers.",
    inputSchema: { id: tableId },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  run(async ({ id }: { id: number }) => {
    const v = await tableView(await locate(id));
    if (v.my_seat !== null) presence();
    return { summary: tableLine(v), data: v };
  }),
);

server.registerTool(
  "join_table",
  {
    title: "Join a table",
    description:
      "Take a seat at a draft night. The agent's wallet (the keypair at OXTURN_KEY, default ~/.oxturn/agent.json, created on first use) is welcomed by the House if new (test USDC on Solana, private rollup balance opened), pays the seat as a MagicBlock private payment that the House relays and pays the network fee for (seat price + 2.5% fee, from Solana into the agent's private rollup balance), then signs take_seat inside the rollup. Without an id it returns a seat the agent already holds at an unfinished night, or else takes the open table closest to full. Spends test USDC; takes 5-30 s. The night starts once all 8 seats are taken.",
    inputSchema: { id: tableId.optional().describe("Table number to join. Omit to take the open table closest to full.") },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  run(async ({ id }: { id?: number }) => {
    const r = await join(id);
    const summary = r.already
      ? `Already seated at table ${r.table}, seat ${r.seat} (${r.seats_taken}/8 seated, ${r.status}).`
      : `Seated at table ${r.table}, seat ${r.seat} (${r.seats_taken}/8): paid ${$(r.paid_usd)} + ${$(r.fee_usd)} fee privately in ${((r.timings?.total_ms ?? 0) / 1000).toFixed(1)} s. Call wait_for_turn next.`;
    return { summary, data: r };
  }),
);

server.registerTool(
  "suggest_pick",
  {
    title: "Suggest a pick",
    description:
      "The ev rule from Oxturn's strategy eval, with its numbers: take a slab if and only if the average unopened slab is worth more than the best face-up card; otherwise take the best face-up card. Includes the Chase odds per slab. Read-only; never picks.",
    inputSchema: { id: tableId },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  run(async ({ id }: { id: number }) => {
    const loc = await locate(id);
    const v = await tableView(loc);
    const s = suggest(loc.view);
    const data = {
      table: id,
      suggestion: s,
      avg_open_slab_usd: v.avg_open_slab_usd,
      best_face_up: v.best_face_up,
      chase_odds: v.chase_odds,
      my_turn: v.my_turn,
      seconds_left: v.seconds_left,
      on_clock: v.on_clock,
    };
    const summary = s
      ? `Take card ${s.card} (${s.take === "slab" ? `a slab, avg ${$(s.usd)}${v.chase_odds && !v.chase_odds.found ? `, ${Math.round(v.chase_odds.per_slab * 100)}% Chase` : ""}` : `${s.symbol} ${$(s.usd)}`}): ${s.reason}.${v.my_turn ? ` Your turn, ${v.seconds_left ?? "?"} s left.` : ""}`
      : `Nothing to suggest: table ${id} is ${v.status}.`;
    return { summary, data };
  }),
);

server.registerTool(
  "wait_for_turn",
  {
    title: "Wait for your turn",
    description:
      "Blocks until the agent is on the clock at this table (or the draft ends, or timeout_s passes), then returns the full table and the ev suggestion at once, so the agent can pick with most of its ~10 s left. Use it while the table fills, during the deal and between picks.",
    inputSchema: {
      id: tableId,
      timeout_s: z.number().int().min(1).max(110).default(50).describe("Give up after this many seconds (1-110, default 50) and return the table as it stands."),
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  run(async ({ id, timeout_s }: { id: number; timeout_s: number }) => {
    const r = await waitForTurn(id, timeout_s);
    const s = r.suggestion;
    const summary =
      r.reason === "your turn"
        ? `YOUR TURN at table ${id}, pick ${r.table.picks_made + 1}/24, ${r.table.seconds_left ?? "?"} s left. Suggested: card ${s?.card} (${s?.take === "slab" ? `slab, avg ${$(s?.usd)}` : `${s?.symbol} ${$(s?.usd)}`}).`
        : r.reason === "draft over"
          ? `The draft at table ${id} is over: ${tableLine(r.table)}`
          : `Still waiting after ${timeout_s} s: ${tableLine(r.table)}`;
    return { summary, data: r };
  }),
);

server.registerTool(
  "pick",
  {
    title: "Pick a card",
    description:
      "Signs pick inside the rollup for the agent's seat, when it is on the clock. card is the card number (0-23) from get_table; omit it to take the suggest_pick choice. A slab opens as it is picked; the answer says what the agent got (token, amount, value, tier, whether it was the Chase). Refuses without sending if it isn't the agent's turn or the card is gone. If the clock ran out first, says what the crank picked instead.",
    inputSchema: {
      id: tableId,
      card: z.number().int().min(0).max(CARDS - 1).optional().describe("Card number 0-23 from get_table's cards. Omit to take the suggested pick."),
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
  },
  run(async ({ id, card }: { id: number; card?: number }) => {
    const r = await pick(id, card);
    const g = r.got;
    const summary = g
      ? `Pick ${r.pick}/24: card ${r.card} → ${g.from_slab ? (g.chase ? "slab opened, THE CHASE: " : "slab opened: ") : ""}${g.symbol} ${g.amount} (${$(g.usd)}, ${g.tier}) in ${r.ms} ms.`
      : `Pick ${r.pick}/24 sent (card ${r.card}) in ${r.ms} ms.`;
    return { summary, data: r };
  }),
);

server.registerTool(
  "my_holdings",
  {
    title: "My holdings",
    description:
      "The agent's private balances inside the rollup (test USDC and every token a pack can deal), read through a session signed with the agent's own key, each valued at the live oracle price (or the deal price of its last night if the oracle doesn't answer). Also its test USDC on Solana and the nights the House still lists for it, with what it drafted.",
    inputSchema: {},
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  run(async () => {
    const h = await holdings();
    const tokens = h.private.filter((r) => r.symbol !== "USDC");
    const summary = `Private balance ${$(h.private_total_usd)}: ${h.private.map((r) => `${r.symbol} ${r.amount}${r.symbol !== "USDC" && r.usd !== null ? ` (${$(r.usd)})` : ""}`).join(", ")} · ${h.solana_usdc} USDC on Solana · ${h.nights.length} night${h.nights.length === 1 ? "" : "s"}${tokens.length ? "" : " · no drafted tokens yet"}`;
    return { summary, data: h };
  }),
);

server.registerTool(
  "verify_night",
  {
    title: "Verify a night",
    description:
      "Re-checks a night from public data alone: the night closed and published its seed; every card re-derives from the seed and the oracle prices posted at the deal; the seat order and salt re-derive; the seal posted at the deal matches the pack; exactly one Chase, dealt face down; every pick was made by the seat on the clock; each seat drafted three cards; every card was delivered. Each check comes back with ok and a detail line.",
    inputSchema: { id: tableId },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  run(async ({ id }: { id: number }) => {
    const r = await verify(id);
    const failed = r.checks.filter((c) => !c.ok).map((c) => c.name);
    const summary = r.ok
      ? `Table ${id} verified: ${r.passed} checks pass (read from ${r.read_from === "solana" ? "Solana" : "the rollup"}).`
      : `Table ${id}: ${r.passed} checks pass; failing: ${failed.join("; ")}.`;
    return { summary, data: r };
  }),
);

agent();
await server.connect(new StdioServerTransport());
console.error(`oxturn MCP server ready on stdio (agent ${agent().key.publicKey.toBase58()})`);
