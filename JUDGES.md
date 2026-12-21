# Review Oxturn in five minutes

No wallet, no install, no faucet. Your browser gets a guest key and $100 of test USDC on arrival. Prefer to watch first? The 2:54 demo: https://youtu.be/IwYefVDmvP4

## 1. Play a night (about two minutes)

1. Open **https://oxturn.vercel.app/lobby** and press **Take a seat · $20** on any open table.
2. Watch the three steps: *private payment on Solana* (your USDC moves into your private balance through MagicBlock's private payment route, 2.5% to the fee vault) → *in your private balance* (~1.5 s later) → *seated* (in the private rollup).
3. The House's regulars fill the other seats within a minute. When the eighth seat sells, the pack **rips**: VRF inside the enclave draws 24 cards and the seat order.
4. When you're on the clock you have ten seconds. Six cards are **sealed slabs** — the odds line tells you where the Chase can still be and what the average open slab is worth against the best card you can see. Take one.
5. Let one of your picks run out: the table's **Hydra referee crank** picks for you, and the card says so.
6. When the night closes, open **Collection**: your cards are in your private balance, valued live. Press **Withdraw to Solana** on one — the House pays the network fee.
7. Press **Verify this night**: every card is re-derived from the published seed in your browser.

## 2. Check the claims (three minutes)

| What | Where |
|---|---|
| Every transaction of a full reference night, linked | [PROOF.md](PROOF.md) |
| Each claim, its evidence tier and how to reproduce it; what we do **not** claim | [CLAIMS.md](CLAIMS.md) |
| What is real and what is simulated on devnet | [MOCKS.md](MOCKS.md) |
| Re-derive any closed night from Solana alone | https://oxturn.vercel.app/verify or `npx tsx packages/cli/src/main.ts verify <id>` |
| The strategy eval (pre-registered, 20,000 nights) | [results/eval-draft.md](results/eval-draft.md) |
| End-to-end run with 9 attacks refused | [results/e2e-latest.json](results/e2e-latest.json) |
| Live House stats (nights, private payments, fees to the vault, VRF rips, referee picks) | https://35-205-23-31.sslip.io/api/stats |

## 3. Addresses for the on-chain check

The same addresses are active on devnet and mainnet (a proof night with real money: [PROOF-mainnet.md](PROOF-mainnet.md)).

- Program: `9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB` — delegations, VRF requests, private payments (each seat payment carries a `chip_in` instruction of this program).
- Relayer / fee payer: `MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6` — co-signs every seat's private payment and every withdrawal.
- Fee vault owner: `9pF4NJH4TdJG5V6p2JBT17T9BthfrmiRZAaJ8Th885Eu` — owns the `platformFeeAccount` on both networks (devnet `FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5`, mainnet USDC `2pzD96iiNEADNRzXHggmHxodNbY8zaQKgEvWnBjAeip3`); every seat pays 2.5% into it.

## 4. Where the code is

- `programs/oxturn/src/instructions/` — the instructions (Pinocchio); `pack.rs` — the draw; `checks.rs` — every account check. `programs/oxturn-anchor` is the Anchor reference it is tested against (`tests/parity`).
- `packages/sdk/src/payments.ts` — the seat's private payment with the platform fee.
- `apps/house/src/keeper.ts` — deal, post the seal, arm the referee, deliver, close.
- `apps/web/src/app/(app)/table/[id]` — the table room.
