# Proof

Every line links to the chain. The reference night is table 1 on devnet, played end to end by `scripts/e2e.ts` on 2026-12-20; re-run `npx tsx packages/cli/src/main.ts verify 1` to check it yourself. A proof night with real money on mainnet is in [PROOF-mainnet.md](PROOF-mainnet.md).

Links marked *rollup* point at MagicBlock's private rollup (`https://devnet-tee.magicblock.app`). It shows outsiders only what each account's permission allows, so some of them open redacted — that is the privacy working.

## Deployment

- Program: [`9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB`](https://explorer.solana.com/address/9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB?cluster=devnet)
- House (PDA): [`8ZnooxHPCF6HCYN5YPvdHD4etcoCrZFJgQdDJNTDZMcF`](https://explorer.solana.com/address/8ZnooxHPCF6HCYN5YPvdHD4etcoCrZFJgQdDJNTDZMcF?cluster=devnet) · authority / fee payer [`MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6`](https://explorer.solana.com/address/MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6?cluster=devnet)
- Fee vault (platform fee token account): [`FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5`](https://explorer.solana.com/address/FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5?cluster=devnet)
- Stock pool (PDA, private in the rollup): [`7AZ4ASkSnmJxv1cBp7r8MCNUo1ZQAcrp41qb9qFChuXR`](https://explorer.solana.com/address/7AZ4ASkSnmJxv1cBp7r8MCNUo1ZQAcrp41qb9qFChuXR?cluster=devnet)
- MagicBlock programs used: eSPL / private payments [`SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2`](https://explorer.solana.com/address/SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2?cluster=devnet), VRF [`Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz`](https://explorer.solana.com/address/Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz?cluster=devnet), Hydra (rollup) `eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf`, delegation [`DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh`](https://explorer.solana.com/address/DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh?cluster=devnet), pricing oracle [`PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd`](https://explorer.solana.com/address/PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd?cluster=devnet)

## Table 1, start to finish

Table account [`8sTbkRTabagQsKxzT6GABHYe4GTFBHkiC1XbmuFHxHZP`](https://explorer.solana.com/address/8sTbkRTabagQsKxzT6GABHYe4GTFBHkiC1XbmuFHxHZP?cluster=devnet). Its history on Solana (open → delegate → dealt table committed during the draft → closed and handed back):

- 2026-12-20T20:28:03Z · [5aSQiYMT…](https://explorer.solana.com/tx/5aSQiYMTewi6KatfcU9sciTiEvLhmPyKYXtHHLKqQDCgkD6mkS5yXXcGk1GPwkGjDNGkvX24arLiuBwyoR8Uzqry?cluster=devnet)
- 2026-12-20T20:28:04Z · [4f53eLvV…](https://explorer.solana.com/tx/4f53eLvVmqDJpufZSje3W3fxhKhWYxYrfjjpMfsj9zEamQMtRDucUg2D3sDpAWNP1DYBLmmGENcnqLbJNpLAzHUN?cluster=devnet)
- 2026-12-20T20:28:38Z · [yyV7CrT1…](https://explorer.solana.com/tx/yyV7CrT1QEWwUfG9kvY4JeMGrQCkJ4zKM1DNhRDHWEVHpwMxytX3QLRQ6gavMYNCXVomK4TJgQHyZvHnrRbxz3Q?cluster=devnet)
- 2026-12-20T20:29:50Z · [4gkdTJVE…](https://explorer.solana.com/tx/4gkdTJVEKM7eHiwCdycPUEd4vGu6v9QUzmeLrCTAg9enhLMZgcAZpE66QJ1TZK6vaz2VN1rpJpsfZzhgmdWq7eHg?cluster=devnet)

### Eight seats, eight private payments

Each seat: a private payment on Solana (USDC into the player's private balance, 2.5% to the fee vault, House as fee payer), then `take_seat` in the rollup.

1. payment [3Zmngxh1…](https://explorer.solana.com/tx/3Zmngxh1CcbJsDF74Dj3ffxLQn6K3qNEvRXVk7mfMS5weV4qmbgkNTZhFgg6LepAdK23atRdyjtGXs4DXvP6JmJ2?cluster=devnet) (1283 ms) · in the private balance +1095 ms · seat [2Zr8o1EZ…](https://explorer.solana.com/tx/2Zr8o1EZJGh7BZSYqorwwdGGGoAU2W3peyU1QKt9kdyVghNzie4m33RoPBgNFW7hPNRJ4CHjNmuiiNtZUipKujSK?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (616 ms)
2. payment [2DZow93Z…](https://explorer.solana.com/tx/2DZow93ZF2t3YdMd22E7anP35Ry9U92Gyu7XziD1LHYPbkJSxwRRdqUfx3Snw5x8U8jmsxFgbhpMvhomCrscp1ea?cluster=devnet) (890 ms) · in the private balance +1104 ms · seat [o3cDByuM…](https://explorer.solana.com/tx/o3cDByuMwHQXm6NoECvw11WJfttHT1gjijsG96AqcEBbjkHS1JWQMkQdsJQheXU8zr41Maq8APKFgwLhXdCCkW2?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (450 ms)
3. payment [LJzHju14…](https://explorer.solana.com/tx/LJzHju14Zc6PqszhdpFVEXutMG7yfYz6Uuy61S9YWHpqNq3uW71ySxVw6qwLeAuLrbUU1S8dg7Hrjj6Mw6Ubbom?cluster=devnet) (824 ms) · in the private balance +1505 ms · seat [4fMjRdRg…](https://explorer.solana.com/tx/4fMjRdRgEspq6tCmnFY4PRPkV1kjf36Rx51QR1uH9VCtELbDBxc4g46F6jxA4sumBzKwokzLS74Lypp7eUM4ssrj?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (450 ms)
4. payment [2Ae5GZsP…](https://explorer.solana.com/tx/2Ae5GZsPkwTJXKcaFavSrhcUNnebGAFJcMg11jiA9A2b2xGc4zQGgm5FaE1i7skhFAopbCgHkKZnB4r83RUL9YQm?cluster=devnet) (878 ms) · in the private balance +1521 ms · seat [pNtjsdZ3…](https://explorer.solana.com/tx/pNtjsdZ3oM7EAsFkjpQQtDW1aRarVUW1SV7bgbX3XTXYh9niThMM7odWdrhZ5UpTG7rbb8LJJQtEXah8Y7pFSG1?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (450 ms)
5. payment [Xe6ayR76…](https://explorer.solana.com/tx/Xe6ayR76WF7pokh7vSmrcuChhAWDyAKnNcdq3Yvc3fnS4XTXWm7J6bdNCwLuPyUr4GsWKkEHbn1ufQBGTCCcxKk?cluster=devnet) (861 ms) · in the private balance +1523 ms · seat [iGeWadNp…](https://explorer.solana.com/tx/iGeWadNpFfVeZHe6xNX3rNGGwhhC62hrMx2XEwK34s52iu5mLvfYbXkDmL4CqBvvDWagThsXyTMraUodyXFCEkP?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (451 ms)
6. payment [4DwZkbDG…](https://explorer.solana.com/tx/4DwZkbDGPcAuFj7dNuBXyEbRDHDwkRuQ8v6a33EKDybqbmJ6wKYcmjutJUouAxFqq5HG9GiiE7nxdCiGmtAATWgP?cluster=devnet) (843 ms) · in the private balance +1527 ms · seat [3nhMX9oc…](https://explorer.solana.com/tx/3nhMX9ocfuo5reh53cUqB4kcMPTnS8MkPX8Di6sZcxongTqQqHT5x4KGNzMAFMnJP8N6eFy4pfbEP2oEqw17Hu6p?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (446 ms)
7. payment [4CrPgEEG…](https://explorer.solana.com/tx/4CrPgEEGSSjrdBmSX4zcTctWDvdqL2JnwLAXnQ3q9hyMZ9DVt9wEgfEcmBQ7AbaUsw1MzipLqxBEEZnoNYXQ97is?cluster=devnet) (845 ms) · in the private balance +1526 ms · seat [5hAJ8FQ9…](https://explorer.solana.com/tx/5hAJ8FQ9mP6kBwWeYuXGKDxtS8KAxdPKpjJ6JzQYp42NFpymWcKUgW8usnfdLpyUxX9pXp8F7oLV58vFrdPU1EZB?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (451 ms)
8. payment [4b9BQyDV…](https://explorer.solana.com/tx/4b9BQyDVr9x7TCUVHXzK7x9Zbfo51pxobhNjZvFV2Mwu7PGXAgwRYFGRfU8b6obsJ9dzfetD1Z4EqmmV9ZjdKiNu?cluster=devnet) (1307 ms) · in the private balance +1089 ms · seat [4YSvTyXJ…](https://explorer.solana.com/tx/4YSvTyXJTtjYuGgM6Hw4QGhQFpb3M7qegTPHRKBfG9wAapuXdTtaWjax5VZ69dJXhVZZvgPhFKaEE1LgLhAkybS8?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (449 ms)

Fee vault collected $4.00 from this table.

### The rip and the deal

- The eighth `take_seat` requested VRF inside the enclave; the callback wrote the seed into the sealed account.
- Deal [kKAvGVVZ…](https://explorer.solana.com/tx/kKAvGVVZX6yk5aLXAYiS9vpV5ewnjsbTSAaXkobT4d4xL76MYa98ERB8dkxDXPKPv9LferXz413VqUNqsasUMMs?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup*: pack $147.20, slabs together $71.93, seat order 3·6·1·2·8·7·5·4.
- Commitment posted to Solana: [335xufYG…](https://explorer.solana.com/tx/335xufYGMWZg6PLjyCeMEmPBHRB7urmeHrpUTnKSi5WUiaZ1BZuzGbnv5uvpmYpVHNxJ6SE74TJ1scWH7NjC7osW?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (commit), commitment `96e7927f5ca714b962789a8573c268548c8417bc25499e81def12cae12a19bb7`.
- Referee crank armed: [5aZWdwci…](https://explorer.solana.com/tx/5aZWdwciAtcBVrMD3X9vg1MwJ5qMXzi6smE6i6azd7JHzGKdNCY3w1uKLMWc23w7PRorhJiiaqaYcMsevTBd6xJf?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* — Hydra crank `7fbmGvBYZkFWxx9JLU1VeQKzfAPcNAoDnnG27Pg8n4RK`.

### Twenty-four picks

| # | Seat | Card | Was | Tier | Value | Tx |
|---|---|---|---|---|---|---|
| 1 | 3 | BTC 15572 | slab | Rare | $7.29 | [8Mxfp8PS…](https://explorer.solana.com/tx/8Mxfp8PS2dgo6kt3p3HuFTYr4Uz4XyHdmA42eaUNEaqtFbs5tv8A5q4UVWHwmQHU8ooVAZSazZbxcPHPZbTDKtx?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 2 | 6 | SOL 164126502 | face up | Rare | $9.91 | [5CXTdy2S…](https://explorer.solana.com/tx/5CXTdy2S4ZLH15WkqDAj1DxkxBxkSSSUz3jdipAvAYGeEXYbSy6uWsmWZGUAr6CftWTGwDrWEzrrN6FkUNEahk4Z?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 3 | 1 | ETH 2845709 | slab | Chase | $44.16 | [4itsLEeH…](https://explorer.solana.com/tx/4itsLEeHpyW6bZ1ndLfgDKRcYFLc4GLEvWFXi22cXNNBuphtUbeZZmBd29G9RCrnSEQ25gJZmPhzvZm7vWca3ZjB?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 4 | 2 | JTO 59944478250 | face up | Rare | $9.02 | [3ZrLMYMR…](https://explorer.solana.com/tx/3ZrLMYMRetdezUSxvD6WMvKcXfzxJSnBTdaqteuytH1BXeuiaGKtDFfx42rkPUvSauQetaz4jfymDEmWKEyArVac?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 5 | 8 | RAY 5936231 | face up | Rare | $7.63 | [123aTmSW…](https://explorer.solana.com/tx/123aTmSWkzRmXbZRGYJGLP6HgeEaC79NwLQrapQ3kPAqL2YNoyPfQFyxrmxVJtEkbrkTevBrxXD5hphiJjWubXAJ?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 6 | 7 | SOL 70023939 | face up | Common | $4.23 | referee crank |
| 7 | 5 | PYTH 73808781 | slab | Common | $3.22 | [4LpWFr4c…](https://explorer.solana.com/tx/4LpWFr4cHsCJnk3jBa3pLuqUhXy9YpjqUChvMTLgywuCmQS7z3415qeEjoCVQK567SxTkDGTdiZSkunhsv484YtW?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 8 | 4 | SOL 69859438 | face up | Common | $4.22 | [2ppSH6kv…](https://explorer.solana.com/tx/2ppSH6kviZm9p6VHpJfMKdEPWUhhqGBvwmDHNkhwWAgcKSRKWRCFS3UbW3qWs44Jhth6C6VLdvbjsMTFXoZ8Kqj8?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 9 | 4 | SOL 69475596 | face up | Common | $4.19 | [5xjvvsJT…](https://explorer.solana.com/tx/5xjvvsJTeChVZi1T4s4CXou9z94HqKjCkKTRauE2sUKQQm3xuDiaAg6gX8whKPm8F6cohpYqTnpxjspEwMPbetd5?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 10 | 5 | SOL 59440835 | slab | Common | $3.59 | [3X5gyJ82…](https://explorer.solana.com/tx/3X5gyJ824eiGrDDCd7uqSpJyLmtUNxh1mmyYV7Xa77LwNJZ9MAaP1fyN6RW6PY1kajEK5UskCzUhkde9bJEaSYKy?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 11 | 7 | WIF 28761938 | slab | Common | $3.36 | [67e7XKxh…](https://explorer.solana.com/tx/67e7XKxh96LQgo7s7EdTt5t5rvgXuiC1mhTMn8WYcwokudRuXQTCdxT9qeMxjAxqFZWrAYgAZYzuPHb5NGXiq7U1?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 12 | 8 | JUP 21083502 | face up | Common | $4.17 | [5RMWUzH6…](https://explorer.solana.com/tx/5RMWUzH6w6wqEXMNYpdGerMRFi6V5a8WbxfBdVyv2LX7RjozKEjBEMY76tBE9SSFqFvbgFvFrZc67GH6ZqMMdnBC?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 13 | 2 | JUP 20330522 | face up | Common | $4.02 | [5sFm5x4n…](https://explorer.solana.com/tx/5sFm5x4nerZ5oQcF5gLXGRjrRhueXDUvTQSCk9uuhuNd6My6VCYYun5qSg1GkJapKvLP2GLcq71rXsjHoH56GcXc?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 14 | 1 | RAY 8030555 | slab | Rare | $10.32 | [3pCqTjGd…](https://explorer.solana.com/tx/3pCqTjGdcxbQr7ovHAP68967gKW7GirarCZpZEYhuKFW3tqypxPsCVteYVB3HyY1o3AXfqq4u2x5n3ncqbXQZPQF?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 15 | 6 | ETH 227997 | face up | Common | $3.54 | [zq57QAnp…](https://explorer.solana.com/tx/zq57QAnpyusT8QtSvFVXK5N8RT4uo3kBQcXogBAX8ahiGbWKkqcz45YzqYXBRAKTHJ3BidQxvaqhVwbVY7f2U1q?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 16 | 3 | SOL 55218557 | face up | Common | $3.33 | [5BHhcCP9…](https://explorer.solana.com/tx/5BHhcCP9auPeSVajLTHPSJVdP1rK1unbWAeb87Wc7jtFd65B3oJz6Dfkk4B4AKtUCSpjMJ6sr4xn4Dzt8hsK5Jmd?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 17 | 3 | BTC 6436 | face up | Common | $3.01 | [5FfyQPZK…](https://explorer.solana.com/tx/5FfyQPZKWouSqrdTGEmWuvJ5CX7tyu2QnHJnyRJj6T9UFe3CqH6bnREDY4hRvXB2LGfHbHhakQVoub7GjRNbKsbw?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 18 | 6 | PYTH 64402519 | face up | Common | $2.81 | [2tLkgDB1…](https://explorer.solana.com/tx/2tLkgDB17F2kShtrijcnp7EhsZ81iGE6CeErLLRB4LNBZRejko3NR6Xn53Hcu64WvQ5bPF74z5vPiem5YJnwtS2C?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 19 | 1 | WIF 23094560 | face up | Common | $2.70 | [4qUw3Z3V…](https://explorer.solana.com/tx/4qUw3Z3VreJhz818q6gJGXFSUKhpbsGdeLj54SuVA42S3jKMXui4CwcUVcyzQSvh3y4qmPUuMJNHDBBeFKo9dBw7?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 20 | 2 | BTC 5545 | face up | Common | $2.59 | [2pTPJxVm…](https://explorer.solana.com/tx/2pTPJxVmNUZL18f2G6pH3dR22NiMYV7sFWumyEVEdKaWQqPN9kkDepmYwHPgv66ZkpuEqh7aaW2rj6xHpo2C7v2S?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 21 | 8 | POPCAT 103764040743 | face up | Common | $2.58 | [4yC3zLJh…](https://explorer.solana.com/tx/4yC3zLJhaj5USyF9Lo9AZxoDg3LzHcJ3fJyGm8ANtqgkJjwKkTXgM6vVZC57fSmfZbBbRm56t9o7WcWPTtXSd21p?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 22 | 7 | SOL 41893720 | face up | Common | $2.53 | [5P6zbLvP…](https://explorer.solana.com/tx/5P6zbLvPXxUZ1Ykfd2TALPMLJVyjthS5A6JMA28sRUPzRFpyTbkvTkcRsjwK4qyWY1XfihzRKsmpECcohQLhSFmC?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 23 | 5 | BONK 120987633557 | face up | Common | $2.45 | [3iRy6GjC…](https://explorer.solana.com/tx/3iRy6GjCyY5zQfMamt1UpH1JBPK6C7hUg35Ns3Ece7x1HWUqfUSfHqgf6FjFEqCDQhmZYm7zGLHNYnhBocE1nH9N?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 24 | 4 | SOL 38822969 | face up | Common | $2.34 | [2fGtzUDv…](https://explorer.solana.com/tx/2fGtzUDvmXA3mhpSVf9jpwJmXD183bV7TXSctwUMSiF81Tv6hrxbw4d8GhqqvS3gAgbKJxZqzUHYvaddeRCn4sQY?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |

### Checks from public data

- ✓ night is closed and its seed published — status 5
- ✓ every card re-derives from the seed and the posted prices — 24/24 cards match; pack $147.20
- ✓ seat order re-derives from the seed — order 3·6·1·2·8·7·5·4
- ✓ salt comes from the seed — salt = sha256(seed ‖ "salt")
- ✓ the seal posted at the deal matches the pack — commitment 96e7927f5ca714b9…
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
- ✓ open a slab in the pick's own slot → `RevealTooSoon`
- ✓ deliver an unopened slab → `SlabNotOpen`
- ✓ pick a card already taken → `CardTaken`
- ✓ manual timed-out pick inside the referee's grace → `ClockRunning`
- ✓ close before delivery → `NotDelivered`
- ✓ deliver twice → `AlreadyDelivered`

### Privacy

- Seal readable by an outsider: no.
- An outsider reading a player's private token balance sees: `0`.
