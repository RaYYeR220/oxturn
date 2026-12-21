# Oxturn

**Eight seats. One pack. You pick.**

Eight players chip in $20 each to open one $160 pack none of them would buy alone, then take turns picking the cards. Every card is an amount of a real token. Six of them stay sealed until someone takes them, and nobody — not the other players, not the house — can see the pack before it rips.

<!-- numbers:headline -->
Read the slabs and a $20 seat returns **$21.73** on average, **$7.00 more** than grabbing the best face-up card (95% CI $6.78–$7.22, 20,000 simulated nights dealt by the program's own draw).
<!-- /numbers:headline -->

[Watch the demo (2:54)](https://youtu.be/IwYefVDmvP4) · [Play a night](https://oxturn.vercel.app/lobby) · [Verify any night](https://oxturn.vercel.app/verify) · [How it works](https://oxturn.vercel.app/how) · [For judges: review in five minutes](JUDGES.md) · [A night on mainnet with real money](PROOF-mainnet.md)

![The table room after a night: 24 cards of real tokens, who drafted each one and when, which were slabs, and the Chase](docs/img/table-room.jpg)

| | |
|---|---|
| ![Landing: the last night drafted, replayed as the pack's dollars pouring into the eight seats](docs/img/landing.jpg) | ![Lobby: tables filling, nights in progress, and live counts of private payments, fees to the vault, VRF rips and referee picks](docs/img/lobby.jpg) |
| The landing replays the last real night: every dot is ten cents of the pack, poured into the seat that drafted it. | The lobby's numbers come from the chain: seats paid by private payment, platform fees in the vault, VRF rips, referee picks. |
| ![Verify: a closed night re-derived in the browser from its published seed, nine checks green](docs/img/verify.jpg) | |
| Any closed night re-derives in your browser from the seed it published. | |

---

## Why this exists

Group pack openings already exist. They're called **breaks**: a breaker opens an expensive box on a livestream, buyers pay for spots, and the cards get split — often in a snake draft. The whole thing runs on trust in the person holding the box, and that trust keeps breaking:

- *"Two major accounts involved in the break had allegedly sold the exact cards being opened… they knew exactly which teams were going to 'hit' and bought into those specific spots."* — Sports Card Radio on a rigged high-end break, Dec 2025 ("the equivalent of insider trading").
- A 2026 complaint against the largest breaking platform alleges sellers *"leak the location of these top cards to favored buyers through private messages before a stream even starts."*
- *"The structural risk in any live-break format is that the buyer cannot see the pack until the breaker chooses to show it."*

In every break, someone sees the pack before you do. In Oxturn nobody does. The pack is drawn by verifiable randomness inside a private rollup the moment the last seat sells, the slabs open only for the seat that takes them, and when the night ends anyone can re-derive every card from the published seed.

## A night at the table

1. **Chip in.** Take one of eight seats for $20. Your money moves from Solana into your own private balance through a MagicBlock private payment (2.5% platform fee to Oxturn's fee vault) and then into the table.
2. **The rip.** When the eighth seat sells, the program asks MagicBlock's VRF — from inside the enclave — for a seed. It deals 24 cards of real tokens at live oracle prices: one **Chase** worth 30% of the pack, five Rares, eighteen Commons. It draws the seat order too.
3. **The draft.** Seats pick in snake order: 1→8, 8→1, 1→8. The last seat of a round picks twice at the turn (the *ox-turn* — a snake draft runs the way an ox ploughs a field). Ten seconds a pick.
4. **The slabs.** Six cards are dealt face down: the Chase, two Rares and three Commons. The table posts what the six are worth together, so you always know the average open slab against the best card you can see. Take the sure card, or the slab.
5. **The referee.** If your ten seconds run out, a MagicBlock **Hydra crank** that belongs to your table picks for you: the best face-up card, or a slab if none is left. Nobody else can make that pick until a grace period passes.
6. **Own it.** Every card you pick lands in your private balance. Withdraw it to your Solana wallet whenever you like.
7. **Check it.** The night closes on Solana with its seed. The commitment to the pack was posted before the draft got going. Anyone can re-derive the pack and check that no slab ever moved.

## Numbers

From the end-to-end run on devnet ([`results/e2e-latest.json`](results/e2e-latest.json)) and a guest's night through the House service ([`results/smoke-house-latest.json`](results/smoke-house-latest.json)):

<!-- numbers:night -->
- Seat paid by a MagicBlock private payment: confirmed on Solana in a median 878 ms, in the player's private rollup balance 1521 ms later, seat taken in 450 ms.
- Platform fee: $4.00 to the fee vault for one 8-seat table (2.5% of each seat).
- Eighth seat → VRF seed inside the enclave: already in by the time the table read back; pack dealt in 953 ms.
- A pick confirms in a median 450 ms (24 picks, 10 s clock, zero fees).
- A seat that ran out of time was picked for by the table's Hydra referee crank within 194 rollup blocks of its deadline; the House's own timed-out pick was refused (inside the grace period).
- Whole night, guest's view (smoke run): 131.6 s from seat to closed; the closed table was readable on Solana 342 ms after close.
- Re-derived from the published seed: cards ✓, seat order ✓, salt ✓, commitment ✓; 11/11 attacks refused.
<!-- /numbers:night -->

What a seat is worth, by how you pick (pre-registered, 20,000 nights, [`results/eval-draft.md`](results/eval-draft.md)):

<!-- numbers:eval -->
| Strategy (vs a mixed table) | Mean haul on $20 | P(haul ≥ $20) | Chase rate |
|---|---|---|---|
| `ev` | $21.73 | 25.5% | 19.4% |
| `greedy` | $14.72 | 0.0% | 0.0% |
| `slab-hunter` | $20.21 | 19.7% | 19.6% |
| `random` | $11.78 | 4.0% | 3.7% |
| solo $20 pack (no draft) | $18.40 | 19.2% | 12.5% |

At a table where everyone else grabs the best face-up card, `ev` averages $35.89.
<!-- /numbers:eval -->

The draft doesn't beat a solo pack on the average — both return 92% of what you paid. It wins on choice: read the slabs and you leave with more; hunt slabs and your Chase odds rise; take the sure cards and your night barely varies.

## What each piece of the MagicBlock stack does here

| Piece | What it does in Oxturn | Without it |
|---|---|---|
| **Private payments** (eSPL, TEE route) + **fee vault** | Every seat is a private payment from Solana into the player's private balance, paying the platform fee to `platformFeeAccount`. The House co-signs as fee payer. | Seat money and the fee would be plain transfers in public view. |
| **Private Ephemeral Rollup** (Intel TDX) | The seal (seed, salt, the six slabs) has no reader at all. Players' balances are owner-only. | Someone — the operator, at least — would know the slabs. |
| **VRF inside the enclave** | Draws the pack and the seat order the instant the eighth seat sells; the callback writes the seed into the sealed account. | A house-chosen pack. |
| **10 ms rollup blocks** | 24 picks on a 10-second clock with no fees and ~450 ms confirmations. | 24 fee-paying Solana transactions per night and a sluggish clock. |
| **Hydra crank** | Each table arms its own referee crank; it wakes every 50 blocks and picks for a seat whose time ran out. Direct calls are refused. | A server would have to referee the clock. |
| **Pricing oracle in the rollup** | Every card is sized and valued at live Pyth Lazer prices read inside the enclave; the prices are posted with the deal. | Values typed in by the house. |
| **Commit / undelegate** | The dealt table (with its commitment) is committed to Solana during the draft; the closed night is committed and handed back for good. | No public record to check against. |

## The program

The program is written in Pinocchio: no framework, every account check spelled out. It speaks exactly the ABI of an Anchor version kept in `programs/oxturn-anchor` (same instruction and account discriminators, Borsh layouts, PDAs and error codes), so one IDL serves both, and `tests/parity` runs the two builds side by side over the same scenario and compares every result, account byte, event and CPI.

| | Anchor reference | Pinocchio (deployed) |
|---|---|---|
| Binary | 578,712 bytes | 126,728 bytes |
| Rent to deploy | 1.49 SOL | 0.327 SOL |
| `take_seat` (8th seat, VRF request) | 37,757 CU | 9,981 CU |
| `deal` (oracle prices, pack draw, commitment) | 122,118 CU | 91,981 CU |
| `pick` | 19,397 CU | 2,464 CU |
| `open_slab` | 19,334 CU | 2,185 CU |
| `referee` (Hydra crank, makes a timed-out pick) | 21,525 CU | 5,966 CU |
| `deliver` | 30,157–34,660 CU | 6,817–15,817 CU |
| `close_night` (commit + undelegate) | 38,521 CU | 3,261 CU |

CU measured in LiteSVM by `tests/parity`, with the MagicBlock programs' own work excluded.

The parity run makes 551 comparisons. Seven differ, all expected: in six failing calls the Anchor build creates accounts before it rejects the arguments (both builds fail with the same error and nothing persists), and the `Dealt` event's commitment hashes the table address, which depends on the program id. One change is deliberate: `delegate_table` refuses a table id that was never opened (in the Anchor build anyone could delegate the next id and block `open_table`).

## Found in our own review

Before the mainnet deploy we had the program reviewed adversarially, and the review found a real hole. Picking a slab used to copy its contents into the public table inside the same instruction. The seat on the clock could therefore pick a slab and add an instruction that fails unless the slab is the Chase — a trailing `deliver` naming the wrong token was enough, no extra program needed — so the whole transaction reverted, the pick was undone and the clock kept running. A few tries and you always draft the Chase.

The fix is a two-step reveal: a picked slab opens only in a later rollup block than the latest pick (the table's referee crank opens it on its next tick, the picker's app asks right away, anyone can call `open_slab`), and `deliver` refuses an unopened slab. The end-to-end run now tries both attacks: opening a slab in the block of its pick (refused, `RevealTooSoon`) and delivering an unopened slab (refused, `SlabNotOpen`). The same review also led to a refund path for a night stuck after the eighth seat (`refund_stuck`), seat money moving only through the table's canonical token account, and a catalogue that refuses duplicate tokens.

## Verify it yourself

```bash
npm install
npx tsx packages/cli/src/main.ts tables          # latest tables
npx tsx packages/cli/src/main.ts table 1         # seats, pack, picks, odds
npx tsx packages/cli/src/main.ts verify 1        # re-derive a closed night from Solana alone
```

Or open [`/verify`](https://oxturn.vercel.app/verify) — the same checks run in your browser.

Agents can play too: [`packages/mcp`](packages/mcp) is an MCP server with `list_tables`, `get_table`, `join_table`, `wait_for_turn`, `suggest_pick`, `pick`, `my_holdings` and `verify_night`.

## Architecture

```
            Solana (base)                                MagicBlock Private Ephemeral Rollup (TEE)
┌────────────────────────────────────┐            ┌──────────────────────────────────────────────────────┐
│ program  oxturn                    │  delegate  │ Table (public)        Seal (no reader)   Pool (no reader)│
│  init_house · open_table ──────────┼───────────▶│  take_seat ──8th──▶ VRF request ─▶ on_rip(seed)        │
│  chip_in (rides with the payment)  │            │  deal (oracle prices, pool stock) ─▶ post_seal ─commit─┼──┐
│ private payment: USDC ─▶ shuttle ──┼──────────▶ │  player's private USDC balance                          │  │
│ platform fee ─▶ fee vault          │            │  pick · referee (Hydra crank) · auto_pick (fallback)    │  │
│                                    │ ◀──commit──┼─ deliver ─▶ players' private balances                 │  │
│ closed table record (seed, salt)   │ ◀─────────┼─ close_night: publish seed+salt, commit + undelegate     │  │
└────────────────────────────────────┘            └──────────────────────────────────────────────────────┘  │
        ▲                                                                                                  │
        └──────────────────────────── dealt table + commitment posted during the draft ◀───────────────────┘

Off-chain: apps/web (Next.js) · apps/house (relayer/fee payer, keeper, table scheduler, regulars, API) · packages/sdk · packages/cli · packages/mcp
```

## Repository

| Path | What |
|---|---|
| `programs/oxturn` | The on-chain program, in Pinocchio (Rust, no framework): 127 KB. `pack.rs` is the pure draw shared with the SDK; 34 unit tests. |
| `programs/oxturn-anchor` | The same program in Anchor, kept as the reference the Pinocchio build is checked against (same IDL, discriminators, layouts, errors). |
| `tests/parity` | Differential harness: runs both builds side by side in LiteSVM and compares results, account bytes, events and CPI bytes. |
| `packages/sdk` | TypeScript client: instructions, reads, the private seat payment, the pack draw (byte-identical to the program's), `verifyNight`. |
| `apps/house` | The House service: guest onboarding, seat relay (fee payer), table scheduler, keeper (deal, post, referee, deliver, close), eight regulars who fill tables, REST + live events. |
| `apps/web` | The app: lobby, table room, collection with withdraw, verify, how it works. |
| `packages/cli`, `packages/mcp` | Command line and MCP server. |
| `scripts` | `setup-devnet.ts`, `e2e.ts`, `smoke-house.ts`, `eval.ts`, `verify.ts`, `redeploy.sh`, `render-readme.ts`. |
| `results` | Every number in this README, as JSON. |

## Run it

```bash
npm install
cargo test --manifest-path programs/oxturn/Cargo.toml      # program unit tests (34)
bash tests/parity/fetch-fixtures.sh && (cd tests/parity && cargo run --release)   # Pinocchio vs Anchor, side by side
node --import tsx --test packages/sdk/test/pack.test.ts    # SDK draw tests
npx tsx scripts/eval.ts                                    # the 20,000-night eval (~7 s)
npx tsx scripts/e2e.ts                                     # a full night on devnet (needs keys/house.json)
npx tsx apps/house/src/index.ts                            # the House service
npm run dev -w @oxturn/web                                 # the app
```

| Env | Where | Default |
|---|---|---|
| `HOUSE_URL` | web | House API base |
| `PORT`, `TARGET_OPEN`, `SEAT_PRICE`, `RTP_BPS`, `PICK_SLOTS`, `BOT_NIGHT_EVERY_MIN`, `MIN_HOUSE_SOL`, `DATA_DIR` | house | 8787, 2, 20000000, 9200, 1000, 20, 1, `.house-data` |
| `BASE_RPC` | scripts, cli | `https://rpc.magicblock.app/devnet` |

Builds: `cargo build-sbf --arch v3` — devnet and mainnet accept SBPF v3 programs only.

## Honest limits

- **The public app runs on devnet.** There the cards are test mints priced by the real oracle feeds, so anyone can play for free. Mainnet runs the same program with real USDC and real tokens; it has had one proof night so far (four tokens in the catalogue, $0.25 seats), and it has no free welcome money. See [MOCKS.md](MOCKS.md) for exactly what is real and what is simulated.
- **Seat position matters.** If every seat reads the slabs perfectly, the slabs go early and seats 7–8 almost never see the Chase (0.7% and 0%); the best and worst draft positions differ by $6.29 on average. The seat order is drawn by VRF, so every seat has the same chance at every position — fair before the rip, not after.
- **The draft doesn't raise your average.** A seat returns 92% of what it paid on average, same as a solo pack. What changes is what your choices are worth.
- **Trust in the enclave.** Slab secrecy rests on the MagicBlock private rollup's Intel TDX enclave. The commitment posted before the draft lets anyone check the slabs never changed, but not that nobody peeked.
- **The House relays seats.** It pays network fees and co-signs seat payments; it can refuse to relay, but it can't take a seat for you, change your pick or move your cards. Players can always build the payment themselves.
- **A brand-new player's first private deposit is slow** (over a minute) until their private balance exists; the app opens it with a small welcome transfer inside the rollup, after which deposits land in ~1.5 s.

## Addresses

The same program, at the same address, runs on devnet (where anyone can play for free) and on mainnet, where a proof night ran with real money: eight seats at $0.25 in real USDC, a pack of real tokens (cbBTC, Wormhole ETH, BONK, JUP) — [PROOF-mainnet.md](PROOF-mainnet.md).

| | Devnet | Mainnet |
|---|---|---|
| Program | `9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB` | same |
| House (PDA) | `8ZnooxHPCF6HCYN5YPvdHD4etcoCrZFJgQdDJNTDZMcF` | same |
| House authority / fee payer | `MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6` | same |
| Fee vault owner | `9pF4NJH4TdJG5V6p2JBT17T9BthfrmiRZAaJ8Th885Eu` | same |
| Fee vault (USDC token account) | `FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5` (test USDC) | `2pzD96iiNEADNRzXHggmHxodNbY8zaQKgEvWnBjAeip3` (USDC) |
| Private rollup validator | `MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo` | same (`mainnet-tee.magicblock.app`) |

## License

MIT
