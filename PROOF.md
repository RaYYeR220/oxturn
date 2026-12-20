# Proof

Every line links to the chain. The reference night is table 1 on devnet, played end to end by `scripts/e2e.ts` on 2026-12-20; re-run `npx tsx packages/cli/src/main.ts verify 1` to check it yourself.

Links marked *rollup* point at MagicBlock's private rollup (`https://devnet-tee.magicblock.app`). It shows outsiders only what each account's permission allows, so some of them open redacted — that is the privacy working.

## Deployment

- Program: [`8HRJpdHjjT5Y6rHCJy2mPjY7BoECZyTF1XMBScbbMXBH`](https://explorer.solana.com/address/8HRJpdHjjT5Y6rHCJy2mPjY7BoECZyTF1XMBScbbMXBH?cluster=devnet)
- House (PDA): [`4cmtw4zvZ1VCMdACsftDiDMd5a45xZpM6gHC3Uf5PcP3`](https://explorer.solana.com/address/4cmtw4zvZ1VCMdACsftDiDMd5a45xZpM6gHC3Uf5PcP3?cluster=devnet) · authority / fee payer [`MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6`](https://explorer.solana.com/address/MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6?cluster=devnet)
- Fee vault (platform fee token account): [`FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5`](https://explorer.solana.com/address/FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5?cluster=devnet)
- Stock pool (PDA, private in the rollup): [`2mKZxFxbB2CH3nsC6xUbnoNeHE3mDQxq3Xvsfwe2R4ey`](https://explorer.solana.com/address/2mKZxFxbB2CH3nsC6xUbnoNeHE3mDQxq3Xvsfwe2R4ey?cluster=devnet)
- MagicBlock programs used: eSPL / private payments [`SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2`](https://explorer.solana.com/address/SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2?cluster=devnet), VRF [`Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz`](https://explorer.solana.com/address/Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz?cluster=devnet), Hydra (rollup) `eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf`, delegation [`DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh`](https://explorer.solana.com/address/DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh?cluster=devnet), pricing oracle [`PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd`](https://explorer.solana.com/address/PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd?cluster=devnet)

## Table 1, start to finish

Table account [`A7z64gin1po54jFf2HzWVZruaAHajW3rppkPcfY5cmcC`](https://explorer.solana.com/address/A7z64gin1po54jFf2HzWVZruaAHajW3rppkPcfY5cmcC?cluster=devnet). Its history on Solana (open → delegate → dealt table committed during the draft → closed and handed back):

- 2026-12-20T14:34:11Z · [4z5uzqvg…](https://explorer.solana.com/tx/4z5uzqvgXmumReXE4xpz4Jz4494c2nYuxzEfrsB4QQBxUNuXLf667dW3aCJnZeWZue52uANPL8Uj1XL63DEj3Hjm?cluster=devnet)
- 2026-12-20T14:34:12Z · [57iAGKUk…](https://explorer.solana.com/tx/57iAGKUkmaoM8WK84JcV87aznMPQviMEpvkVDZwiVrB6fWcFQd63LRTnSeFKSHsScR6bieKyb3yjnX1H666xzS6i?cluster=devnet)
- 2026-12-20T14:34:48Z · [ydTQPL3C…](https://explorer.solana.com/tx/ydTQPL3CYHrpCmcBBhJiMyRJAqo8AWUF3xjbZie2f59sxeC5uViu1JHQky2xn7pFdT4XkHL1CTA5HnEpLSQQC7w?cluster=devnet)
- 2026-12-20T14:35:53Z · [9CdFGWhn…](https://explorer.solana.com/tx/9CdFGWhnPHFqzmdjxaV8bZtg475sMTFscS2DWT4wkbQ6mpSwT4AD79ARzcHD1ppnXJ9tHWEvTWKb9PtaNQpMwdY?cluster=devnet)

### Eight seats, eight private payments

Each seat: a private payment on Solana (USDC into the player's private balance, 2.5% to the fee vault, House as fee payer), then `take_seat` in the rollup.

1. payment [MkMRnVQD…](https://explorer.solana.com/tx/MkMRnVQDFANhP1hsrENSR5hXaWnyuzzHhstUW2Z7SJZdLCWFZqGN8bQxKth1zoTBc4cydHj5XxQpGTCuAqWvtj1?cluster=devnet) (845 ms) · in the private balance +1550 ms · seat [3Yj2QyFg…](https://explorer.solana.com/tx/3Yj2QyFgf8WxKYtYw6Jq2XMtNA7h7VBWHvKQofEMC3oq31nRVf6pTke5rg479PrDM2XS5nNQHjLvBKNz3kfCpw51?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (660 ms)
2. payment [2H8c3esz…](https://explorer.solana.com/tx/2H8c3eszY8Dudgd8Xnb1wyxoq7CDrCEzvjBw6in2Zt45RRHn2dVWhyARK6WJY9Md73hNT4vt3T4jNZKPv3tmarV1?cluster=devnet) (867 ms) · in the private balance +1532 ms · seat [3EFwrtY4…](https://explorer.solana.com/tx/3EFwrtY46B7GXNLVX2jMPGZaEXkr8QS34JsBMgyWhUGmCwhMnCDEL9PinJ49RuwQ1DeGkyxhSbB7zmwpqvzccvcc?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (450 ms)
3. payment [5Dmdpb33…](https://explorer.solana.com/tx/5Dmdpb338dKvsudNsLfCTE6Ymm24dq5TgmG3kFP9APiZSkGCgjDMKsFWSP7qGRWVAZ93TqpPyKPb3T677w8WkXG6?cluster=devnet) (1184 ms) · in the private balance +1971 ms · seat [3s85qeVS…](https://explorer.solana.com/tx/3s85qeVSUfjLjFUeHEriY8ViRdAtemEHR51WFn7dpZp7v8sr3G7x2GiPA12N1gAG9yhUdwYJRnaFxveJhNMTbF6z?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (453 ms)
4. payment [e8tSHgos…](https://explorer.solana.com/tx/e8tSHgoswYu16bv6YmCPi1joR9wd3Cf8M32DWC6dTB2NhKqVYojmosuqjfF5yHC88MswraVKszaM6Si4Dxi41Pc?cluster=devnet) (842 ms) · in the private balance +1553 ms · seat [2bWXATKS…](https://explorer.solana.com/tx/2bWXATKSb8d7JzuhPDT8ZMT1afA7QwTo5DGHjDHrr2CcYfZnVTheSYqNQzv7DaC9AedWMJpvS6b4Vpw9J2ArRUcQ?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (458 ms)
5. payment [39UpXqkp…](https://explorer.solana.com/tx/39UpXqkp35XFuZqDMw7BaJZ7bzfpyBehUwDUWq2q3rM6KiTrmhJaT3tWFyubJUFxFyRWw2tWBhDw5GB9J2GLcE7J?cluster=devnet) (825 ms) · in the private balance +1524 ms · seat [3q3bneH9…](https://explorer.solana.com/tx/3q3bneH99ETqPK7W4pt4Eu6PBvnEAxFxF3V7BPS4q2yqGpoyJ8rRXsU3FArD91a5jzLJxQ1dYydyf8GLQC2PowJX?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (452 ms)
6. payment [61ddX9Jd…](https://explorer.solana.com/tx/61ddX9Jdejo5q36MkGhqz2wS73YQkM8b3C1Rhfne1Mc6JBidWoeopx3ZUMkZiGGfUphmjk42666FM1Y2HoQzFFsZ?cluster=devnet) (1183 ms) · in the private balance +1529 ms · seat [gXmoC2Xj…](https://explorer.solana.com/tx/gXmoC2XjE2H9jRiU875eRPLCYzmiGzxUkGwqiuMqCC8HozfY1YG4hLj6R2kZCgtNw7Ppo9dQvgGRK9HWWschMN5?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (453 ms)
7. payment [HMR7XqvZ…](https://explorer.solana.com/tx/HMR7XqvZmZanciQqxgU1yEmTqbnPHSZmmeMKxE6H1D4uJdSRBewzf7nWh9RZSr28ug3pGqLMbVvV9V98kwJW6k2?cluster=devnet) (822 ms) · in the private balance +1529 ms · seat [5JkxqvYe…](https://explorer.solana.com/tx/5JkxqvYe5LaXG7zFtQwP7YaGRPP68gPEcE6XcG2dnWEGMLL4iZhGzxuk2sMgjrzbGZ8uEoxswXzEbSFxJkUZNbDY?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (448 ms)
8. payment [A6iL6RYZ…](https://explorer.solana.com/tx/A6iL6RYZ2ymAijQxYYypnPr74iKSSXbWbWYgB2C1mPB16rKACSN1ocL7nXYDHUrfTjHbdH3EddqjwCe2smCn5nJ?cluster=devnet) (1172 ms) · in the private balance +1550 ms · seat [4Kn4CANX…](https://explorer.solana.com/tx/4Kn4CANXJGRsYmvAEtvktk5Pn4oqV5C7w7ptEZKXyRmMJSXqAeLkcHX8qdATPKqKAZ153rj8fd56N1TrXVJPzHSz?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (457 ms)

Fee vault collected $4.00 from this table.

### The rip and the deal

- The eighth `take_seat` requested VRF inside the enclave; the callback wrote the seed into the sealed account.
- Deal [4aNKKPC1…](https://explorer.solana.com/tx/4aNKKPC1vLeqdDXxUxryMhUyKh58xfTLVrcML1hTM9zsbd1pywXkbTdf74oTmq9TN36TwC4hU2c6GUpvQ3Vzhk8K?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup*: pack $147.20, slabs together $73.24, seat order 4·6·5·7·3·2·8·1.
- Commitment posted to Solana: [63piEjEn…](https://explorer.solana.com/tx/63piEjEniSXEeo9AjXKdyRVYEtn87mNbvRfwgcS8v8jTZ5fjXJq1ZWjeMuRWdx4cdzi77tdMbLuH119wT2GuLgjs?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (commit), commitment `4b2086f10dd3997e610ac8bd9213ed8858672913e528f866bb4d4f9ee0eb372e`.
- Referee crank armed: [U67p96zZ…](https://explorer.solana.com/tx/U67p96zZby564r6jwQF5SkfjWs46pTVmCuL2pE7RtFxoc6kfkHeuf4mw8ANYuEq2tQnPNfGYcpbCV56ZEcptrK4?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* — Hydra crank `4zQ37v7VJ99JML44asRdrkxn1LgiKVZ4izzNw92oQUNS`.

### Twenty-four picks

| # | Seat | Card | Was | Tier | Value | Tx |
|---|---|---|---|---|---|---|
| 1 | 4 | JUP 49480544 | face up | Rare | $9.86 | [4NvN4ufm…](https://explorer.solana.com/tx/4NvN4ufmBg997oTaTcBbcUmECJtJzPDmGSMUG5i7t9H1Wmr6aA4RAxkQkgt31TkhDZbyJwK2EUkifxjWyZYfGpry?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 2 | 6 | SOL 138147894 | face up | Rare | $8.30 | [4Y78KGqh…](https://explorer.solana.com/tx/4Y78KGqh85f6LJHV1fuqhP5LDchUUwBUwkgi53sikZjkcRdfxkHiurGQLHYdZM9m5CnsVT7x4xePtpXWCM13Qyuo?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 3 | 5 | JUP 16812947 | slab | Common | $3.35 | [3QP24qKQ…](https://explorer.solana.com/tx/3QP24qKQg7mWSMCEAWzkLDQgJ4PwjG4jmcMCBEAtMTfwGgRYqFjUWG7buZ5FeGLDMLuuYNtAWeoSpA1poR9YaHS4?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 4 | 7 | ETH 2889706 | slab | Chase | $44.16 | [2FVrdgYR…](https://explorer.solana.com/tx/2FVrdgYRFXjeQFyBXzR3sa7KqzEyEbBK5ZBX2NXTJ2hwpin5GGNEFMsPiJfmo39vM4DEj4VzxHr3qJnt1cFQysdd?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 5 | 3 | JUP 50238544 | slab | Rare | $10.01 | [47PmnEso…](https://explorer.solana.com/tx/47PmnEsogHpj7UmKwQtcGhoMhGvoiL22efVCtAdYJ28KeYqfcquCkCrDv766yfzSix7sjRSBdai4w5Edc6ydHudE?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 6 | 2 | BTC 14828 | face up | Rare | $6.85 | referee crank |
| 7 | 8 | WIF 37994921 | face up | Common | $4.41 | [3SqT9JRt…](https://explorer.solana.com/tx/3SqT9JRtoRDit5Xj3f4icqyBhocStfBNAj54L5cTb87ryEJdfSQPL1oUedhb22g6cNibiiUzbnPP1zWnXphTR8z1?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 8 | 1 | WIF 78827347 | slab | Rare | $9.15 | [2L7ivQoT…](https://explorer.solana.com/tx/2L7ivQoTRZTX8Mpde4582bFzKB1YnctnrG5LfQ4oGUuvkTCXzs52fRwctSkD3y9tEBnJxrkyv6uBTKTXnGP9n36L?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 9 | 1 | SOL 41078294 | slab | Common | $2.47 | [5hEEM9V3…](https://explorer.solana.com/tx/5hEEM9V3SBvAkpFPEgLPp1uaFCRMrvzR7SWR2GR3pxt3xsw71brxpYGs2mVosWX1BnezSEKASsZ7MYbusMJhsn8m?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 10 | 8 | SOL 67917633 | face up | Common | $4.08 | [67bXTUbL…](https://explorer.solana.com/tx/67bXTUbLaevSAN64QGZ9KyW3QuLdP3bVoj1euj1r7srpHPzgfgJTSihUu5tyqXA7xaFaFmTysdnnoSydVXZh8Yem?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 11 | 2 | JTO 25023632796 | face up | Common | $3.78 | [4xHMCgLU…](https://explorer.solana.com/tx/4xHMCgLU81WN4VBsRDXyNHndksPZ34MbKXEN93capuBNMR9s88bt6mmGeBSEZM5J67TzTA8J5aYZEbHofpTyLEk4?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 12 | 3 | WIF 35335279 | slab | Common | $4.10 | [gt7kaKVy…](https://explorer.solana.com/tx/gt7kaKVyedNWvdgEUHSzWhjuGEruB71E1dhUt27zKKqXsuvQFJSYNZPguKaPBHy32pq7d7XBPwFdodM8peYPLGx?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 13 | 7 | WIF 32354141 | face up | Common | $3.76 | [4bQnxNV2…](https://explorer.solana.com/tx/4bQnxNV25qJmJsiHRNFQfJdNYgN3gpiUbY45uxbC4NcUTsSFszwaxT1XoPtzdorwbpTwbzjQPN6a2KMH12bnY4Zx?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 14 | 5 | WIF 30922023 | face up | Common | $3.59 | [2DDtxjPb…](https://explorer.solana.com/tx/2DDtxjPbGRzxi6qoysXykpZZ8GmK3zbMBJ24TtNGPD5nxJ3spitEaVtRHvNtQdgKMNcEpdrcrxM8Ubw55YfQ5VjC?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 15 | 6 | PYTH 74769241 | face up | Common | $3.29 | [2uDg1ETi…](https://explorer.solana.com/tx/2uDg1ETiNNqYUKkJ6CHrWaGjRmo6dQBGPAqKcQtsJm9kgjjjueUATQcMNePdT5eE3qT5yun8hk43wcdYxyZ9NYiX?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 16 | 4 | RAY 2540238 | face up | Common | $3.29 | [2bgyaPy8…](https://explorer.solana.com/tx/2bgyaPy8zyg4Sbd7mtuxGjLm52DLuyewZHcuhTntZtr1UEFas7MbcnH6rEQxkTjx2yWD5fdhPVAzmGkYZZ9My5GC?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 17 | 4 | RAY 2422271 | face up | Common | $3.14 | [3khAGBww…](https://explorer.solana.com/tx/3khAGBwwHE2Ju7tQj5LEAKekTkrvtWgMKECrTKndLfNGNe4YuDDHpKwjNMnuMo1XaXbUAmr9GBVwv6jwhi6Bhrkm?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 18 | 6 | JUP 15467228 | face up | Common | $3.08 | [rqo2AgTp…](https://explorer.solana.com/tx/rqo2AgTpWuFXUbSTpg1tQ4eReqxgjj7jeYYNJxY3DjHEaGsyGmHJfZfKkwfHzD6nqsehCBjvNxapVNJ2jmgjCJi?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 19 | 5 | JTO 20054882150 | face up | Common | $3.03 | [4BQUvgWf…](https://explorer.solana.com/tx/4BQUvgWffonqkkhn8hPwpRJPdH1QwZwBWP6zW2XHdpdUgLac3qceoyqSbnwqAMoRCC2nB44RBrXo451gmWJQMZmU?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 20 | 7 | RAY 2335767 | face up | Common | $3.02 | [3SvWUteC…](https://explorer.solana.com/tx/3SvWUteCmM8zpi1bt1sQGb7V8KkxQv48sehu1AaBJCMfPk9C27pYNSJ7VcPitKvQt9Na1yFhGzBW7UYgArbwgK14?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 21 | 3 | RAY 2157499 | face up | Common | $2.79 | [rkCoQ5Vd…](https://explorer.solana.com/tx/rkCoQ5VdR3D58NbHGmGhADtgw5b4MXfYnWYw2xr15wjxngF3NXw4bnbA3Dk9SE4D3yaWBALzy9Kk3xvLMCSSBMy?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 22 | 2 | BTC 5718 | face up | Common | $2.64 | [dmKR9C4Y…](https://explorer.solana.com/tx/dmKR9C4Yz5LjjBfKhw7tuJQoWj77tTFyFTo5ZF1QkmtMykgcuf7x2TLBtdUzhQYa4ks1SgZLNGtX72LcZjr6U8E?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 23 | 8 | POPCAT 105542143271 | face up | Common | $2.61 | [5AwzVDcV…](https://explorer.solana.com/tx/5AwzVDcVxszUhkXN6gYaTfRzo6fosquSUMkgNAZ6d9Qitdh5Leqr4V8eRv8b6Su16yggvxQGASSJ5NXyHJCGkB9D?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 24 | 1 | SOL 40908789 | face up | Common | $2.46 | [3zvTLxY5…](https://explorer.solana.com/tx/3zvTLxY5xQrFizHxuUxKTCFr4wsbzDqfLAfPvMaLWxW9xEpZgYGT6D7vZujqRKxvnudXY5VTbT97FDF6Ec9W8WkN?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |

### Checks from public data

- ✓ night is closed and its seed published — status 5
- ✓ every card re-derives from the seed and the posted prices — 24/24 cards match; pack $147.20
- ✓ seat order re-derives from the seed — order 4·6·5·7·3·2·8·1
- ✓ salt comes from the seed — salt = sha256(seed ‖ "salt")
- ✓ the seal posted at the deal matches the pack — commitment 4b2086f10dd3997e…
- ✓ exactly one Chase, dealt face down — Chase ETH $44.16
- ✓ every pick was made by the seat on the clock — 24/24 picked, 1 by the clock
- ✓ each seat drafted three cards — 3 3 3 3 3 3 3 3
- ✓ every card was delivered — 24/24

### Refused

- ✓ same player takes a second seat → `AlreadySeated`
- ✓ pick before the deal → `WrongStatus`
- ✓ calling the referee directly (not from its crank) → `IncorrectAuthority`
- ✓ pick out of turn → `NotYourPick`
- ✓ auto-pick while the clock runs → `ClockRunning`
- ✓ pick a card already taken → `CardTaken`
- ✓ manual timed-out pick inside the referee's grace → `ClockRunning`
- ✓ close before delivery → `NotDelivered`
- ✓ deliver twice → `AlreadyDelivered`

### Privacy

- Seal readable by an outsider: no.
- An outsider reading a player's private token balance sees: `0`.
