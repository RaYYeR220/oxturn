# Solana Blitz v11 "Play the Market" — checklist

| Asked for | Where it is |
|---|---|
| Built with the MagicBlock stack ("must integrate MagicBlock's Ephemeral Rollup or VRF") | Private Ephemeral Rollup for every table, seal and pool; VRF inside the enclave for every pack; Hydra crank referee; private payments; in-rollup pricing oracle — [README § stack](README.md#what-each-piece-of-the-magicblock-stack-does-here) |
| The "Draft night" request: *"Eight players chip in $20 each to open one $160 pack none of them would buy alone, then take turns picking the cards"* | 8 seats × $20, a $160 table buying one pack worth 92% of it, snake draft 1→8, 8→1, 1→8 — `programs/oxturn/src/lib.rs` (`take_seat`, `deal`, `pick`) |
| "Users trade, collect, compete and win assets they actually own" | Cards are amounts of real tokens delivered to the picker's private balance and withdrawable to Solana — `/collection` |
| "Zero-fee transactions" | Seats, 24 picks, delivery: all in the rollup, ~450 ms, no fees — [results/e2e-latest.json](results/e2e-latest.json) |
| "VRF" | The pack and the seat order — `take_seat` (8th seat) → `on_rip` |
| "Privacy for fully onchain apps" | The seal and pool have no reader; balances are owner-only; slabs open only when picked; seats paid by private payments |
| Admin check: program delegations, VRF requests, private payments | Program `9XM2…KqxB` on devnet **and mainnet** — [PROOF.md](PROOF.md), [PROOF-mainnet.md](PROOF-mainnet.md) |
| Admin check: relayer wallet signs private payments | `Mxkb…nJt6` co-signs every seat payment and withdrawal |
| Admin check: fee vault receives private payment fees | owner `9pF4…85Eu` (devnet `FTZ8…Zw5`, mainnet USDC `2pzD…ip3`), 2.5% of every seat |
| Creativity | Sealed slabs turn a pack split into a draft with real decisions; the eval shows reading the slabs is worth $7 a night |
| Technical depth | Pinocchio program (127 KB, 1.3–12× fewer CU than its Anchor reference) checked byte-for-byte against that reference in `tests/parity`; 34 Rust tests; byte-identical TS port of the draw; e2e with 11 refused attacks, an adversarial review and its fixes; in-browser verifier; MCP server; Hydra crank referee |
| Showcase of what's possible on Solana | A trustless replacement for card breaks: [README § Why this exists](README.md#why-this-exists) |
| Try it with no setup | https://oxturn.vercel.app/lobby — guest key, $100 test USDC, no wallet needed — [JUDGES.md](JUDGES.md) |
