# What is real and what is simulated

| Thing | Devnet | Notes |
|---|---|---|
| Oxturn program | **real**, deployed | `9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB` |
| MagicBlock private rollup (TEE), delegation, commits | **real** | `devnet-tee.magicblock.app`, validator `MTEW…3xzo` |
| VRF (seed for every pack and seat order) | **real** | MagicBlock VRF queue served inside the rollup |
| Hydra referee crank | **real** | MagicBlock's public cranker triggers it |
| Private payments + platform fee to the fee vault | **real** | MagicBlock eSPL private route; fee vault `FTZ8…Zw5` |
| Oracle prices | **real** | MagicBlock pricing oracle (Pyth Lazer) read inside the rollup |
| USDC used for seats | **test mint** (tUSDC `4BnQ…kSK`) | Devnet has no spendable USDC for strangers; the House mints tUSDC to guests. Same 6 decimals; 1 tUSDC is treated as $1. |
| Tokens in the pack (SOL, BTC, ETH, BONK, WIF, JUP, JTO, PYTH, RAY, POPCAT) | **twins** — test mints with the real decimals | Priced by the **real** feed for that token, so every card's $ value is live and true for the real asset. |
| The eight regulars at the tables | **real accounts run by the House** | They pay real private payments and pick with fixed published styles (greedy, slab hunter, ev, collector). They make a solo visitor's night start; they are labelled as regulars everywhere. |
| The 20,000-night eval | **simulation** | Same `deal()` as the program, deterministic seeds, prices fixed at Dec 20. |
| Hero animation on the landing page | **real replay** | Replays the latest closed table from the House's record (its seats, its 24 cards at their deal values, the pick order, the slabs, the Chase), compressed to about 30 seconds; the time shown per pick is the gap between picks. If the House can't be reached it falls back to an example night labelled "Example night · prices illustrative". |

On **mainnet** the same program ran a proof night with nothing simulated: real USDC for the seats, real cbBTC, Wormhole ETH, BONK and JUP in the pack ([PROOF-mainnet.md](PROOF-mainnet.md)).

Nothing in the app is mocked: every table, card, pick, balance and stat comes from the chain or the House service's record of chain events.
