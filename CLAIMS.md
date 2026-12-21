# Claims ledger

Every public statement about Oxturn, the evidence behind it, and how to reproduce it.

Tiers: **REPRODUCIBLE** (re-run a script in this repo) · **VERIFIED-LIVE** (a link on chain) · **MODELED** (simulation) · **NOT-CLAIMED** (we don't say this).

| Claim | Tier | Evidence | Reproduce |
|---|---|---|---|
| The same program runs on mainnet with real money: a full night with real USDC seats, a pack of real tokens, VRF in the mainnet private rollup, the referee crank, delivery and close, re-derived from its seed | VERIFIED-LIVE | [PROOF-mainnet.md](PROOF-mainnet.md), [results/e2e-mainnet.json](results/e2e-mainnet.json) | `NETWORK=mainnet SEAT_PRICE=250000 npx tsx scripts/e2e.ts` (spends real money) |
| Each seat is paid by a MagicBlock private payment with a 2.5% platform fee to the fee vault | VERIFIED-LIVE | [PROOF.md](PROOF.md) § Eight seats | `npx tsx scripts/e2e.ts` |
| The pack and seat order come from VRF requested inside the private rollup when the 8th seat sells | VERIFIED-LIVE | `take_seat` requests randomness; `on_rip` callback; [PROOF.md](PROOF.md) | `scripts/e2e.ts` |
| Nobody, the House included, can read the sealed pack before it rips or a slab before it's picked | VERIFIED-LIVE | the seal's permission has no members; outsider read in [results/e2e-latest.json](results/e2e-latest.json) `sealHiddenFromOutsiders` | `scripts/e2e.ts` |
| The commitment to the pack is posted to Solana during the draft and matches the pack after the night | REPRODUCIBLE | `verifyNight` check "the seal posted at the deal matches the pack" | `npx tsx packages/cli/src/main.ts verify <id>` |
| Every card of a closed night re-derives from the published seed and the posted prices | REPRODUCIBLE | `packages/sdk/src/pack.ts` = `programs/oxturn/src/pack.rs`, byte-identical over 2,001 seeds | `node --import tsx --test packages/sdk/test/pack.test.ts`, CLI `verify` |
| A Hydra crank owned by the table makes timed-out picks; a direct call is refused | VERIFIED-LIVE | `arm_referee` tx, `referee` refusal in [results/e2e-latest.json](results/e2e-latest.json) | `scripts/e2e.ts` |
| The deployed Pinocchio program behaves like its Anchor reference: same results, account bytes, events and CPIs over 551 comparisons (7 expected differences, documented) | REPRODUCIBLE | README § The program | `bash tests/parity/fetch-fixtures.sh && (cd tests/parity && cargo run --release)` |
| The program is 126,728 bytes (0.327 SOL rent) and uses 1.3–12× fewer CU than the Anchor reference | REPRODUCIBLE | README § The program | `cargo build-sbf --arch v3`, the parity run prints CU |
| Picks confirm in ~450 ms with no fees | REPRODUCIBLE | [results/e2e-latest.json](results/e2e-latest.json) `picks[].ms` | `scripts/e2e.ts` |
| Players own what they draft (private balance, withdrawable to Solana) | VERIFIED-LIVE | `deliver` txs; holdings in [results/smoke-house-latest.json](results/smoke-house-latest.json); Collection page withdraw | app `/collection` |
| Reading the slabs returns $21.73 on a $20 seat, $7.00 more than greedy | MODELED | [results/eval-draft.md](results/eval-draft.md) (pre-registered) | `npx tsx scripts/eval.ts` |
| A slab can't be opened in the block of its pick, so a pick can't be undone after a peek | REPRODUCIBLE | e2e refusals "open a slab in the pick's own slot" (`RevealTooSoon`) and "deliver an unopened slab" (`SlabNotOpen`) | `scripts/e2e.ts` |
| Every attack in the e2e run was refused (11/11) | REPRODUCIBLE | [results/e2e-latest.json](results/e2e-latest.json) `refusals` | `scripts/e2e.ts` |

## NOT-CLAIMED

- That the draft raises your average return. It doesn't: 92% of the seat price on average, the same as a solo pack.
- That every draft position is equal after the rip. Seats 7–8 rarely see the Chase when everyone reads the slabs; only the VRF-drawn order makes it fair before the rip.
- That the enclave can't be peeked into. The commitment proves the slabs never changed, not that nobody saw them; secrecy rests on Intel TDX.
- That devnet cards are worth money. They are twins priced by real feeds ([MOCKS.md](MOCKS.md)). Mainnet cards are real tokens, but mainnet has had one proof night, not public play.
- That the referee crank can't stall. If MagicBlock's public cranker doesn't show up, anyone can make the timed-out pick after a 10-second grace period.
