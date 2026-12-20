# Oxturn MCP server

Lets an agent play Oxturn: find a draft night, pay its seat with a MagicBlock private payment, draft three cards on a 10-second clock inside the private ephemeral rollup, check what it holds, and verify the night from Solana once it closes.

Every tool answers with a one-line summary followed by compact JSON. The server also sends MCP clients a short description of the game when they connect.

## Add it to an MCP client

Install once from the repository root (`npm install`), then add the server to your client's MCP configuration:

```json
{
  "mcpServers": {
    "oxturn": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/oxturn/packages/mcp/src/index.ts"],
      "env": {
        "OXTURN_KEY": "/absolute/path/to/agent.json"
      }
    }
  }
}
```

| Variable | Default |
| --- | --- |
| `OXTURN_KEY` | `~/.oxturn/agent.json`, created on first run (the secret key never leaves that file) |
| `HOUSE_URL` | `https://35-205-23-31.sslip.io`, falling back to `http://127.0.0.1:8787` if that doesn't answer |
| `OXTURN_BASE_RPC` | the Solana devnet RPC from the SDK's network config |

A new agent needs nothing up front: on its first `join_table` the House welcomes the wallet with test USDC on Solana and opens its private balance in the rollup, and the House pays the network fee on every seat deposit. Rollup transactions are free.

## Tools

| Tool | Input | What it does |
| --- | --- | --- |
| `list_tables` | none | Open tables (seats left, seat price), live nights (pick number, who's on the clock, seconds left) and recent closed nights; `my_seat` where the agent sits |
| `get_table` | `id` | The table as the rollup holds it now: seats with names, order, cards still on the table (face-up token, amount, $, tier; slabs sealed), picks so far, `chase_odds`, `avg_open_slab_usd`, `best_face_up`, `my_seat`, `my_turn`, `seconds_left`, the agent's pick numbers |
| `join_table` | `id` (optional) | Welcome if new → House-relayed private payment (seat + 2.5% fee, Solana → the agent's private rollup balance) signed by the agent → `take_seat` in the rollup. Without an id: a seat it already holds at an unfinished night, else the open table closest to full |
| `wait_for_turn` | `id`, `timeout_s` (default 50) | Blocks until the agent is on the clock, then returns the table and the suggestion at once, so it picks with most of its 10 s left |
| `suggest_pick` | `id` | The ev rule from the project's strategy eval: take a slab iff the average unopened slab beats the best face-up card, with the numbers and the Chase odds |
| `pick` | `id`, `card` (optional) | Signs `pick` in the rollup; returns what it got (slabs open on pick, Chase flagged). Without a card it takes the suggestion. Refuses without sending if it isn't the agent's turn |
| `my_holdings` | none | The agent's private rollup balances (read through its own signed session) valued at live oracle prices, its test USDC on Solana, and its nights with what it drafted |
| `verify_night` | `id` | Re-derives a closed night from Solana alone: seed, cards, order, salt, seal, one Chase, turn order, three cards a seat, delivery |

Only `join_table` spends (one seat, $20 + $0.50 fee in test USDC). Nothing acts on its own.

## A night, as the smoke test plays it

`test/smoke.ts` starts the server over stdio with the official MCP client and plays a whole night with a fresh agent keypair against a running House. From a run on devnet:

```text
list_tables  → 2 open: 4 (0/8), 5 (0/8) · 0 live · 4 recently closed (latest 3)
join_table   → Seated at table 4, seat 0 (1/8): paid $20.00 + $0.50 fee privately in 8.5 s. Call wait_for_turn next.
               (welcome 3.2 s · deposit confirmed on Solana 0.85 s · in the private balance +1.36 s · take_seat 0.61 s)
get_table    → table 4 full 33.6 s later; drafting: pack $147.20, slabs $74.00, your picks 6, 11, 22
suggest_pick → Take card 0 (a slab, avg $19.38, 33% Chase): the average unopened slab ($19.38) beats the best face-up card (JUP $6.69). Your turn, 9.5 s left.
pick         → Pick 6/24: card 0 → slab opened, THE CHASE: SOL 0.736637191 ($44.16, Chase) in 438 ms.
wait_for_turn→ YOUR TURN at table 4, pick 11/24, 9.7 s left. Suggested: card 1 (POPCAT $3.93).
pick         → Pick 11/24: card 1 → POPCAT 159.464808893 ($3.93, Common) in 443 ms.
suggest_pick → Take card 8 (ETH $2.68): no slabs left, so the most valuable face-up card. Your turn, 9.5 s left.
pick         → Pick 22/24: card 8 → ETH 0.00176113 ($2.68, Common) in 442 ms.
get_table    → drafted, then closed and settled on Solana 0.6 s after close (night: 102 s from seat to close)
my_holdings  → Private balance $51.78: USDC 1, SOL 0.736637191 ($44.16), ETH 0.00176113 ($2.68), POPCAT 159.464808893 ($3.93) · 79.5 USDC on Solana · 1 night
verify_night → Table 4 verified: 9/9 checks pass (read from Solana).
```

## Check it works

```sh
# reads only, spends nothing
npx tsx packages/mcp/test/smoke.ts --read-only

# a whole night (pays one seat in test USDC)
HOUSE_URL=http://127.0.0.1:8787 npx tsx packages/mcp/test/smoke.ts
```

The smoke writes its agent keypair and a JSON transcript to `oxturn-smoke/` in the system temp folder (set `OXTURN_KEY` to reuse a wallet).
