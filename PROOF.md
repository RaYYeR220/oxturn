# Proof

Every line links to the chain. The reference night is table 0 on devnet, played end to end by `scripts/e2e.ts` on 2026-12-20; re-run `npx tsx packages/cli/src/main.ts verify 0` to check it yourself.

Links marked *rollup* point at MagicBlock's private rollup (`https://devnet-tee.magicblock.app`). It shows outsiders only what each account's permission allows, so some of them open redacted — that is the privacy working.

## Deployment

- Program: [`9ypdPAJuErLwwxM4StV4bKrpkqVxqyHGNbERxxeZG2CR`](https://explorer.solana.com/address/9ypdPAJuErLwwxM4StV4bKrpkqVxqyHGNbERxxeZG2CR?cluster=devnet)
- House (PDA): [`2MZDZRrR8s5WaDZnJsTAvmAuCZVa222wygLDRGeyn8Qt`](https://explorer.solana.com/address/2MZDZRrR8s5WaDZnJsTAvmAuCZVa222wygLDRGeyn8Qt?cluster=devnet) · authority / fee payer [`MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6`](https://explorer.solana.com/address/MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6?cluster=devnet)
- Fee vault (platform fee token account): [`FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5`](https://explorer.solana.com/address/FTZ8jm1edvD6z7fLszMiQUeCDN1KAfTVZAhqMzY87Zw5?cluster=devnet)
- Stock pool (PDA, private in the rollup): [`DhJd5bFfj1AoMhVGJrwKUhVTGKZ1LRQgBEbPGmBUnjQ5`](https://explorer.solana.com/address/DhJd5bFfj1AoMhVGJrwKUhVTGKZ1LRQgBEbPGmBUnjQ5?cluster=devnet)
- MagicBlock programs used: eSPL / private payments [`SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2`](https://explorer.solana.com/address/SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2?cluster=devnet), VRF [`Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz`](https://explorer.solana.com/address/Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz?cluster=devnet), Hydra (rollup) `eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf`, delegation [`DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh`](https://explorer.solana.com/address/DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh?cluster=devnet), pricing oracle [`PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd`](https://explorer.solana.com/address/PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd?cluster=devnet)

## Table 0, start to finish

Table account [`8BT5XsMpWkdkaqhdxyW6Y3ZuK5kMhiDkhjmcHPqhsdwp`](https://explorer.solana.com/address/8BT5XsMpWkdkaqhdxyW6Y3ZuK5kMhiDkhjmcHPqhsdwp?cluster=devnet). Its history on Solana (open → delegate → dealt table committed during the draft → closed and handed back):

- 2026-12-20T16:48:31Z · [2tAbgFNJ…](https://explorer.solana.com/tx/2tAbgFNJpRydE8HK6hBRdh2ekPMtYM2AParWTAeYTsoZmBy1b78JHgwEKVjGtSWk99pwaAfcv1xDojsNKqcrZLe9?cluster=devnet)
- 2026-12-20T16:48:32Z · [4k93ErYf…](https://explorer.solana.com/tx/4k93ErYfSgK5A46VM9V8gE6vrgqNwiGe6esZ7QJLskyEXmWazePLKApfHCW9Qfv1Losrpph1bJAENcSegEJzUgiT?cluster=devnet)
- 2026-12-20T16:49:07Z · [RtzRtTWv…](https://explorer.solana.com/tx/RtzRtTWvTiUYQfuGphEuMU37r8S1KiEnW8qvKyKCEuZmnWc47eTfGW9PWoJpT5TbP1ofLRnU8nMXwnFrfdoScbR?cluster=devnet)
- 2026-12-20T16:50:11Z · [27gTMU25…](https://explorer.solana.com/tx/27gTMU25q8USKhkGUgqY7JWZC4qLu7foGcfYuqNz32YsUjrZdehhrx6QU8P52gWb1d5oJs6SEcH4js7iosWGmbbW?cluster=devnet)

### Eight seats, eight private payments

Each seat: a private payment on Solana (USDC into the player's private balance, 2.5% to the fee vault, House as fee payer), then `take_seat` in the rollup.

1. payment [3nLgKNmv…](https://explorer.solana.com/tx/3nLgKNmvbufmruDVxVq7CbGGbBBx1RfDXe1wFJtV5BD8RdKJBU7hadvWnVtVGdi7iabgrK6hAUXJz763Gi8JGq4N?cluster=devnet) (852 ms) · in the private balance +1523 ms · seat [2n5QMtQx…](https://explorer.solana.com/tx/2n5QMtQxJRrv4EWNG8M7Ct7k32Vus4Efm5yDzVQMStieCjaZ5oFK5wMww5Wh5oX6KzCce53rDdcaXar4cmZk4jRC?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (638 ms)
2. payment [39gAbNJT…](https://explorer.solana.com/tx/39gAbNJT1aHSWhDuUgLTSy51GgWp6JwoWxZrFnyAJArbkN5Ws5zL5eMA14hELfiQL2XhbseyK7ag7vveah4kmY8n?cluster=devnet) (879 ms) · in the private balance +1530 ms · seat [KMheXW78…](https://explorer.solana.com/tx/KMheXW78bYaYWFAaVe5P9qcF5KonZLPP4drDkryjeksmEiL69xV5QSEB1P1ubXHTeTKoTYkhtj1HXmwWYKpi9Tj?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (453 ms)
3. payment [VP4gbMS1…](https://explorer.solana.com/tx/VP4gbMS1CoKQG24wTf3ijWdBN9MfWAHRvDAGCiVmahN6AEraWVmpbXuSje7kLAefh9HuBR4DapNUX71eDG68F8y?cluster=devnet) (1242 ms) · in the private balance +1092 ms · seat [5U1zTcGy…](https://explorer.solana.com/tx/5U1zTcGy7KxZcesYbbGsRn552rdJSwRs3chQyNXgV56ksxpLTMc3a2zg1bZSMH1N4Z6JX2jWShRzNKQa92G7uTUf?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (451 ms)
4. payment [5hpC3idc…](https://explorer.solana.com/tx/5hpC3idc5kba7enwkswhQP8NsU13oxVK3R3c9nT4hVuqsVXAn8WahxKCVNJ6Dt2bfuBY7xKMgaSJhYdTY4hapPUg?cluster=devnet) (1233 ms) · in the private balance +1103 ms · seat [7sTsgQkQ…](https://explorer.solana.com/tx/7sTsgQkQv51NGqkJ3kwsjV7zoev79ASy8kgeCK6guTf8BDAhYPUFrWLufjYavXkmVNPXAuQxw2LBRrxUtjvLqVc?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (453 ms)
5. payment [4tKsMijh…](https://explorer.solana.com/tx/4tKsMijhrBhKrvjX1MqS3WZGfJ2gN15h32ipTABqmNVoTSMVmB1WVAYuoTeGbD7sErfMCRjAhke15Rb6M2W1WSRn?cluster=devnet) (1243 ms) · in the private balance +1087 ms · seat [j6Lt9ok3…](https://explorer.solana.com/tx/j6Lt9ok36LZAGC1Q3SkPz7iTwpRWTeq4fs1BpiRMNmtE4D5U3xD3AmDCK6N3rB9bbMSpqLQUmbZhH2h1wLNeKcR?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (734 ms)
6. payment [5h1dAKbL…](https://explorer.solana.com/tx/5h1dAKbLFmyafXJmwWJPKs1CDM114eXh8465QPiHkqdf6g1BJ15F6fR2T7ewPKBGwinQrg68LofL8Tzo3J7ST1o3?cluster=devnet) (933 ms) · in the private balance +1555 ms · seat [2XvjHBqj…](https://explorer.solana.com/tx/2XvjHBqjD9A6HDJo6mw1jUR89S9rAU1voTAKXCxRV5h1usp4HSJMuSP5bUKN9sacHPEYzxgwimKQKUnAECXadit4?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (463 ms)
7. payment [3Pn7cVmX…](https://explorer.solana.com/tx/3Pn7cVmXfVeh2cbxoQ4tMNYPkM6pCBLXXYHogwAkqdfmLRNZzRFcrwMwZ449k67JByoQBu2kRQvuLETeRFCrXr9w?cluster=devnet) (1226 ms) · in the private balance +1114 ms · seat [4R6iTGmX…](https://explorer.solana.com/tx/4R6iTGmXvvaPsTvVsJnq8CGP8zxZehGvNfxsrFGiBs8Cq7NYUbZWeC3bVHamvEqCcPf45AMD1FcmGWJ8XyQsCF99?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (463 ms)
8. payment [543DQSgW…](https://explorer.solana.com/tx/543DQSgWJ6jC727VqU2E83gscoYwarnk36qXAZYnNjdKZSz47iCvfPHPsnq5RW1WNKF8GdDZLEyNmUKLmsviDCwh?cluster=devnet) (1262 ms) · in the private balance +1532 ms · seat [Kh1Z4o7b…](https://explorer.solana.com/tx/Kh1Z4o7b57w2TtZC5qixyqBvos2yh8YxmpJRDVBdDMHtqpnPoESha656gy9UX8EEMyYnAniEm29JTgkADVyukFj?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (459 ms)

Fee vault collected $4.00 from this table.

### The rip and the deal

- The eighth `take_seat` requested VRF inside the enclave; the callback wrote the seed into the sealed account.
- Deal [2Rd22tcF…](https://explorer.solana.com/tx/2Rd22tcFwG1sRKzwiWaWYWb7zZDy7NpVcsKYN62htoDViy2v5VzRG81FKRsfeHqm9fs9uK7oRMScaApXnUNh8wC2?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup*: pack $147.20, slabs together $65.71, seat order 8·6·1·4·2·7·5·3.
- Commitment posted to Solana: [64GQF8FU…](https://explorer.solana.com/tx/64GQF8FU8ECG7qubkfpM6xDwVccwQSVvCPHeZk1FPgsE2buWsuzSebuuNgu4fLyGL5DBcB8wL1d7rBiq3Cf59C35?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* (commit), commitment `5371ca9d4a800eb5f2500029a2fcb60a766ace2fc4a87a4368e33bb798a37402`.
- Referee crank armed: [4mnXMpY5…](https://explorer.solana.com/tx/4mnXMpY55TWV4koPzei7z8qo9iXxwFbSCm4dhPd6HcTREJKwgJ2SGmxj8QwpDMVU7YTSAiJKcYe852hpZojPBWB8?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) *rollup* — Hydra crank `GcaAa4D4NpGVkBJxgLfKZVe3QshmT14yF9dJHhfbjudh`.

### Twenty-four picks

| # | Seat | Card | Was | Tier | Value | Tx |
|---|---|---|---|---|---|---|
| 1 | 8 | SOL 187690018 | face up | Rare | $11.22 | [43qh64tr…](https://explorer.solana.com/tx/43qh64trUUJ4c1HxTqzePfmzEMeAkAsh53e36n5FhfkxNSepQHkj2zoT3DTvSDApZfoubJKVhakQkqByPQLqrqNx?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 2 | 6 | JUP 55562832 | face up | Rare | $10.90 | [2kmzXHdd…](https://explorer.solana.com/tx/2kmzXHddKj3MAoVCai2B2rFLfrvVmsHeWPZBJLXa9m6aPYHhZkyFe2CHCGjLpnovZfLscWMCQnJBs8N4ouURsdST?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 3 | 1 | BONK 332131306081 | slab | Rare | $6.66 | [3bShEfZv…](https://explorer.solana.com/tx/3bShEfZvXmeqGcbCRhFvcmSJkRSpfRiSfJ6nzo5SzD5uq5qdsXn85SStTCjTN3dAfZ3edPy31MERoLXqia8F1hBd?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 4 | 4 | JTO 58464880139 | face up | Rare | $8.70 | [4H3xNqBB…](https://explorer.solana.com/tx/4H3xNqBBBePm8CpXLLiPiYwaHYZX9aBK2umX3mBeQQRGehYnuw3UPKTFAn2KwZVJc3gLkhj7Ufcqfou4irMavAhM?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 5 | 2 | RAY 3598459 | face up | Common | $4.60 | [4cvZpX5h…](https://explorer.solana.com/tx/4cvZpX5hsGhQPnvN9kdBgmbPSdAfVemTzSjh5b2hxKyeKpG7nCfxfJahF7RtHCfmwADvq9cqrPot53NhZBwrFKv4?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 6 | 7 | JTO 30576058769 | face up | Common | $4.55 | referee crank |
| 7 | 5 | WIF 57805003 | slab | Rare | $6.68 | [4SgZ4v7h…](https://explorer.solana.com/tx/4SgZ4v7hUwq2euJNyusAcYE4ZiF6mJzJCKWoTw6f99rFLeki6g5g8he3u7pPqZzx1tuxkvabaYHXt1nB5pAJAvi?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 8 | 3 | WIF 22646885 | slab | Common | $2.62 | [3Z85ypvr…](https://explorer.solana.com/tx/3Z85ypvr7cQGUb6BZaxJNdyftBCLwFW9MeyGzRg6JRKUEVfuo3Ag9Fb6qSoGaUxZRsovo7dWeTbprfQrDwnGeo6V?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 9 | 3 | RAY 2221166 | slab | Common | $2.84 | [4qKdkmqn…](https://explorer.solana.com/tx/4qKdkmqndZ4dm4Q1vzhABLdFya3nK9v234KiAF4pGgdMVuTfe28QjPxNT2TZmG67jTYXRHNgnYtdwdDDUobegXYU?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 10 | 5 | BTC 94923 | slab | Chase | $44.16 | [5cEsGEyo…](https://explorer.solana.com/tx/5cEsGEyosz5f7PeZphYNka49R9tETZJ1DDKRwtgBaVVvfoiwsfveGUSeRp9TVsRqx4VpXiNj75ebPtTcucKFRQrF?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 11 | 7 | WIF 23801059 | slab | Common | $2.75 | [5AA2aWPq…](https://explorer.solana.com/tx/5AA2aWPqnF7wrS8C2hvvoDTfa5TaDHNaZXmZcWy54Fc1FxsqRyz8kLhWsrPGTxe7ZHc6daQXXHuubKyHAPBW94wB?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 12 | 2 | BTC 8298 | face up | Common | $3.86 | [49okYNKy…](https://explorer.solana.com/tx/49okYNKyAFjcyLduQmwgpB69wX5mENGYn7wAcqNq3eeFs15ZdoNfgJYVv2neeBPWjKF8p4W5YDLTBCpS3s8ueaVZ?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 13 | 4 | POPCAT 153781684088 | face up | Common | $3.75 | [4xQrUYaC…](https://explorer.solana.com/tx/4xQrUYaCY1hhKrUzMmv5cgzfpPjYdwE6q4kXUTqscWaxv8mr2hZSMsAaMXySdn75sJcu7Wafamu6Qiy8Cfamm2jS?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 14 | 1 | JTO 24252530078 | face up | Common | $3.61 | [4Sje7WVu…](https://explorer.solana.com/tx/4Sje7WVuGj2cW7xirb4XJ4E7sncjhRfopJwaNUtR9x6yaT4jw9XRKdU1QfwmutXT4sbhrQvHXoxVY82GCNcGiY8Z?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 15 | 6 | BTC 7523 | face up | Common | $3.50 | [3zyujFbo…](https://explorer.solana.com/tx/3zyujFbomvPSDeuEXHv4JVUs9iRopT5tUJVKNBwpfLUoEGFhG9b25NPrzpDuNWM5xcZJXBQEwP8mMatjbokqY8fv?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 16 | 8 | RAY 2650159 | face up | Common | $3.38 | [GnA94uBK…](https://explorer.solana.com/tx/GnA94uBKRcjRLT1aTFfQugx65Pd7iAfd4jDfszYotvkLDMcWuG1iMphV3w37chZUXe8NFmaM62RawGZXMWuXJCM?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 17 | 8 | JUP 17218844 | face up | Common | $3.38 | [5ApPHWBw…](https://explorer.solana.com/tx/5ApPHWBwJTAdYvnBTLTAAErVxSZiRx5aLkqpjKcPwxqpUvvEJuFzFdGAuSj6f2hPPacGdGpfrM5RCpUNAt3be2oH?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 18 | 6 | PYTH 76520610 | face up | Common | $3.33 | [4uREuPaJ…](https://explorer.solana.com/tx/4uREuPaJT98yadoMznB6wZccavNehjFHCehuiu9vxuShyXPvGxdNgydkxWcHaSdMfm7W1mKGyK9wbxHtpdnxSfy9?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 19 | 1 | ETH 191642 | face up | Common | $2.95 | [5fNzLVo1…](https://explorer.solana.com/tx/5fNzLVo17SUgoSbJjB3Lix8rhTkZN1Yq9BKGfUbiMZsJ4MpuXvRe3c8aKgqQJqTVfwDwVBg2c7h3pXFx5E5TkKno?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 20 | 4 | BTC 6198 | face up | Common | $2.88 | [G4PZwcNL…](https://explorer.solana.com/tx/G4PZwcNLbfUNpFD9sPKgqbr8UJ8zP7nFiQyEVAAHdYiC9cgLTbegKJN3RKF2Jrx5fWuJrh3bfqraxanPDCTzWGh?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 21 | 2 | ETH 186957 | face up | Common | $2.88 | [67dKR7Mh…](https://explorer.solana.com/tx/67dKR7MhRD5YRQLzduQw1tNK1qxW7Pnj2xTXrKvxZS5tELCsVcbNKnbRvxdqCQKjhG7W9m9tyRtgjABQZzy3jRWn?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 22 | 7 | BTC 6152 | face up | Common | $2.86 | [yeaTEvXZ…](https://explorer.solana.com/tx/yeaTEvXZwop2mSf4NoKzsKtMUVzYLEKF2oyFN9SuTJCfEG8KkW9BRwaVRAq43sD1Q4xidcph6Mtu1tfYCTPR4EA?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 23 | 5 | RAY 2029248 | face up | Common | $2.59 | [4eRpWkDF…](https://explorer.solana.com/tx/4eRpWkDF8asArjejEZtheJB4dNpxRrtxpDHvofC7Pu8E3tzxUjsq3CV13vNJCzboypgmTH9mEis7odr2VXbEg2rT?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |
| 24 | 3 | BONK 127765553339 | face up | Common | $2.56 | [3nH7e1Gr…](https://explorer.solana.com/tx/3nH7e1GrUHKDLyKk9xujT9NubsTSqm5JLSBNvMvzais8u1U7shwAqNf3int1qJNqSGiXqvnUfKKHpkNkTdHPcX5F?cluster=custom&customUrl=https%3A%2F%2Fdevnet-tee.magicblock.app) |

### Checks from public data

- ✓ night is closed and its seed published — status 5
- ✓ every card re-derives from the seed and the posted prices — 24/24 cards match; pack $147.20
- ✓ seat order re-derives from the seed — order 8·6·1·4·2·7·5·3
- ✓ salt comes from the seed — salt = sha256(seed ‖ "salt")
- ✓ the seal posted at the deal matches the pack — commitment 5371ca9d4a800eb5…
- ✓ exactly one Chase, dealt face down — Chase BTC $44.16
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
