# Proof — mainnet

A proof night on Solana mainnet with real money: table 0, eight seats at $0.25 in real USDC, a pack of real tokens (cbBTC, Wormhole ETH, BONK, JUP), played end to end by `NETWORK=mainnet scripts/e2e.ts` on 2026-12-21. Same program, same address as on devnet. The devnet reference night is in [PROOF.md](PROOF.md).

Links marked *rollup* point at MagicBlock's private rollup (`https://mainnet-tee.magicblock.app`). It shows outsiders only what each account's permission allows, so some of them open redacted — that is the privacy working.

## Deployment

- Program: [`9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB`](https://explorer.solana.com/address/9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB)
- House (PDA): [`8ZnooxHPCF6HCYN5YPvdHD4etcoCrZFJgQdDJNTDZMcF`](https://explorer.solana.com/address/8ZnooxHPCF6HCYN5YPvdHD4etcoCrZFJgQdDJNTDZMcF) · authority / fee payer [`MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6`](https://explorer.solana.com/address/MxkbjWpF3RRrk1yaAUjwqCLQpGz8ewTJu65WnWsnJt6)
- Fee vault (platform fee token account): [`2pzD96iiNEADNRzXHggmHxodNbY8zaQKgEvWnBjAeip3`](https://explorer.solana.com/address/2pzD96iiNEADNRzXHggmHxodNbY8zaQKgEvWnBjAeip3)
- Stock pool (PDA, private in the rollup): [`7AZ4ASkSnmJxv1cBp7r8MCNUo1ZQAcrp41qb9qFChuXR`](https://explorer.solana.com/address/7AZ4ASkSnmJxv1cBp7r8MCNUo1ZQAcrp41qb9qFChuXR)
- MagicBlock programs used: eSPL / private payments [`SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2`](https://explorer.solana.com/address/SPLxh1LVZzEkX99H6rqYizhytLWPZVV296zyYDPagv2), VRF [`Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz`](https://explorer.solana.com/address/Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz), Hydra (rollup) `eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf`, delegation [`DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh`](https://explorer.solana.com/address/DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh), pricing oracle [`PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd`](https://explorer.solana.com/address/PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd)

## Table 0, start to finish

Table account [`BTwo3iS2qauuxZDYsrsACogeQ1rWjqeuXzucEcnZoQ1b`](https://explorer.solana.com/address/BTwo3iS2qauuxZDYsrsACogeQ1rWjqeuXzucEcnZoQ1b). Its history on Solana (open → delegate → dealt table committed during the draft → closed and handed back):

- 2026-12-21T22:47:58Z · [3j2PykPj…](https://explorer.solana.com/tx/3j2PykPjwziRmEwNwychAqZnTV21Spbe5cwovRjQpTUTeGjSEhgDPHD79VNh2NG71RjJ8yry9aFSRPYoY6XDpQ6D)
- 2026-12-21T22:47:58Z · [5gdE6MPF…](https://explorer.solana.com/tx/5gdE6MPFfX7Qr18A5kQUFqbVLMSbEVd1NfPYNcN9cKhDr5CJGCXaCxpKsxc72rGrSpcBMaEW56sVK4QnEtaSdBM4)
- 2026-12-21T22:48:33Z · [3wBu1jGC…](https://explorer.solana.com/tx/3wBu1jGCbVG5FLstpLivH4NPXzK4zD7KXC9csmEDiwK6m3jxQZH5zTkoFP2A1y8vn9qQxbEDSgkhodW9jw2NT2Qu)
- 2026-12-21T22:49:42Z · [5horc1hd…](https://explorer.solana.com/tx/5horc1hd1LwfjjRdcrpij7pKscRyGzyDJuT5CUtUi5fyTDT3HEiFihJ2Fsninpdxgcz7Z1cyio3JGCcQdT1G6ona)

### Eight seats, eight private payments

Each seat: a private payment on Solana (USDC into the player's private balance, 2.5% to the fee vault, House as fee payer), then `take_seat` in the rollup.

1. payment [3Gmnvxmc…](https://explorer.solana.com/tx/3GmnvxmcJWBauY5D99s919diMeEMjQHMzJ5UW98svyqyUgbfq2xjg1AUh38FMVVQQnNNuo8QpRFuD1rPBob8Xgy3) (4651 ms) · in the private balance +717 ms · seat [392a9YfH…](https://explorer.solana.com/tx/392a9YfHG7pYECdfK1L9FhXzfyqnRFWFwzRbUZW6GyVHBF66NyMxEcf1YZ72ivNrA2GtVSrtzbpsyMtGxc6tsndg?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (475 ms)
2. payment [5Viogfxg…](https://explorer.solana.com/tx/5ViogfxgT9gVGsyWKXYmXm6jmXbEtTK4nEgzeAdM6ohu7bqNTzcZZngyB1M39AtHiLoxYxuh664nZndpRNF88M8N) (868 ms) · in the private balance +223 ms · seat [V6RsNW57…](https://explorer.solana.com/tx/V6RsNW5745DNncPmWt9np1Pt3gWaQ87TUY1yWZvicbyBg4Xyx5WFiFUTLW5v1KvAwQxV7po3NaF2dsRT5YEn6KF?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (471 ms)
3. payment [3DCLmzGX…](https://explorer.solana.com/tx/3DCLmzGXbXiZCAf9ke3TYXFZvLwUMEUg2mvB2ig4jQp8wJXShxnb92aTzZBRPdg1LY7wYipBcxZxLnhvEiJHMPLb) (423 ms) · in the private balance +220 ms · seat [Cwb8rbyH…](https://explorer.solana.com/tx/Cwb8rbyHizFT5xF4ohEEjys3jbXuLXfVsA7VWbo9TPUtQirbZMsrGqYWd17EusjuzTNWMnJPVRMZFkjn1wdK2CS?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (468 ms)
4. payment [5Q9ByeEE…](https://explorer.solana.com/tx/5Q9ByeEEjwHuLfv1P7BMeNKvLJzmdxtxdNizuSuyaY2vjF8JF81SXiioFYrUDNHhwUA8zRJcKGqWdhC2qn2Ggnu7) (4687 ms) · in the private balance +714 ms · seat [65dFLvVG…](https://explorer.solana.com/tx/65dFLvVGmqfhCjKnkhgJrxQW6oMUsgDeBKtoi5pNVo2o8nc3BqMw6mPCqcdnyYHNkrWyDyw3ML7WW667jjCvashM?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (474 ms)
5. payment [j7P6Hw5f…](https://explorer.solana.com/tx/j7P6Hw5fKwosm7jEHbJ2B5bpJmngFs3BxjGJJXfdnqkFBwjwLbei2wj7EAgmsjzhXcCAo8r1xfVcXHNr1AZtmpK) (522 ms) · in the private balance +221 ms · seat [5C98zvoT…](https://explorer.solana.com/tx/5C98zvoTh6G2VGqwBDNRBHWcDqX9BaNTafgEEH1hRDemZQxEM8TGfTt3iP5Ern8yWG3e8Kz9BfHF92uPmynSezRN?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (457 ms)
6. payment [34MretXx…](https://explorer.solana.com/tx/34MretXx9StGjR1aFjfwTBtDC9vgsz3Bd7zAQC5aUH8sDf491Vtiye6d3CV1iCTuFRTxhWXPSger7n1V3sMnGFNb) (4659 ms) · in the private balance +721 ms · seat [4NFXToAW…](https://explorer.solana.com/tx/4NFXToAWnuxZt2DJL7E8E8U83XsQmYvFZUv8jhcMBbd79MTXozXzAnYbVK3uRLWzLpf9AYmcAJcr5aKa5TBsAuLh?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (462 ms)
7. payment [5CuzVrck…](https://explorer.solana.com/tx/5CuzVrckPSKTmrifTyTMQZGtarN7aPMqnUJcPps5Eb3ZD9y6nggow4NPRme91ZCmE5XA9UpiTF9QyWKG6qfeqACr) (519 ms) · in the private balance +226 ms · seat [5m4xfUSP…](https://explorer.solana.com/tx/5m4xfUSP58KaVSYBso8y8UkQMEUUNy56Qctt8PWbv2hhKs7jnnP5rK1CT93MASKtkdzSoK6vmYqpDm14dtrRDMsj?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (464 ms)
8. payment [4a1Hbgci…](https://explorer.solana.com/tx/4a1Hbgcic3VhYJceJ1Qir8r3ijEVFNX2TJt6dXd58uK2NLNFPVDQ5zAPFkzhFBG78Pc7ST2ibTxhb9kQB7RYeKhw) (424 ms) · in the private balance +230 ms · seat [4LybedYp…](https://explorer.solana.com/tx/4LybedYpeGdNwFGaEuVHgPKtdu1QvBQFZAYqS87WGY8vZQmvCzQenE5GQGduGGo8i7obgspbFdPxfwohV1C8Rnot?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (463 ms)

Fee vault collected $0.05 from this table.

### The rip and the deal

- The eighth `take_seat` requested VRF inside the enclave; the callback wrote the seed into the sealed account.
- Deal [4uqRY4jh…](https://explorer.solana.com/tx/4uqRY4jhNCKbLg5EHahEF4XZpHepcmTwd7A1WAsWQSWdK1rz9RtgeEEkho8nxdcuB3CxQ3vfLqVNDgzwg1G9HyZF?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup*: pack $1.84, slabs together $0.89, seat order 2·6·1·7·5·8·4·3.
- Commitment posted to Solana: [5ysbZu5J…](https://explorer.solana.com/tx/5ysbZu5JTmVVkBNJ6Yb3LdZ5hGwCSTiwBNux7aHCwQ66QKwRAbM6UYKiiid6ssvZym1djXGzBgaCQdm7GHf2pJqX?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* (commit), commitment `d3db8a58fe5263b233efae2205ab2010a9b585868a96c92d390b1d874ad6435c`.
- Referee crank armed: [63dWGwMr…](https://explorer.solana.com/tx/63dWGwMr6jYgVA45j9ejj9xbadv3NawVxWhpmS7SqnJscrPtCeiMhSWrPxkW2KvireLeo17hgMvzrPwd837FDkVf?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) *rollup* — Hydra crank `E81735QKDCbQqQPC1YFQdrLQWqZmURGDAEXB4rrN7wVj`.

### Twenty-four picks

| # | Seat | Card | Was | Tier | Value | Tx |
|---|---|---|---|---|---|---|
| 1 | 2 | BTC 246 | face up | Rare | $0.11 | [35Dj4pBt…](https://explorer.solana.com/tx/35Dj4pBtCJ2z4qHB9dnh3Xc2Tzov87FJzaHBSyYubZSbShDNhvM4VDHR2iUWKRz25yTRVGMkeA6G13HdYXaMdLkS?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 2 | 6 | ETH 7431 | face up | Rare | $0.11 | [3oWSzccy…](https://explorer.solana.com/tx/3oWSzccyNQLYg7Cu852FhtjhGUnsw5fumWDnoFeVCQgzmLvVtaKSbpKbdyTVPSD27SD6nX3s7n7uQGosSL6wHNNP?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 3 | 1 | ETH 6577 | slab | Rare | $0.10 | [5H9dMsfp…](https://explorer.solana.com/tx/5H9dMsfpicC5gVCMR48C1PTppGeKgQGfVHHLmgshYaUJqN2FJJSW1vcHfSxvhZLiGYKo3DHuqoi7AvEVfbDUKMSN?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 4 | 7 | ETH 2653 | slab | Common | $0.04 | [3935hxLh…](https://explorer.solana.com/tx/3935hxLh2FdTfQ7MeDnzkcHQetqcy4ZjsSdse6WHr6hgeemBfap7nno8avSDHzh777SxCiTHQqcxcxVX3mUYPK21?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 5 | 5 | BTC 1223 | slab | Chase | $0.55 | [5U6HmptW…](https://explorer.solana.com/tx/5U6HmptWzLAMr1SfxKhbeagiqcAFuEe7YBi3n8SyNK1y37h8Nwr1cgTbogYMcYjS9aaioTBmDHdnZZqS5wJztJmC?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 6 | 8 | JUP 551352 | face up | Rare | $0.10 | referee crank |
| 7 | 4 | BONK 2748731362 | face up | Common | $0.05 | [emsUHK2y…](https://explorer.solana.com/tx/emsUHK2yMuAHSdq7GC4vGTu9E86yNZ1Le9ZpHKt7Ux2koX7XgjqUEPcakFjMnVK8EkgdNxEk8narNzxWc231VAL?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 8 | 3 | BONK 6763013340 | slab | Rare | $0.13 | [2P9PUwuw…](https://explorer.solana.com/tx/2P9PUwuwsF6m73AZJZUX1jjv5nAuRhD7mv6ZTsVLbo2gJCQQ8rCAfiwASdEY7RSULo8UAQAqhieExp4rBURdwhXo?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 9 | 3 | BONK 2320010462 | slab | Common | $0.04 | [4AKqJWJW…](https://explorer.solana.com/tx/4AKqJWJWfDnFoLHXdhPSePJx35eMPojCsXMVU6PtYuiVxU178evgkBnCvEixC8cQswFiS3MmMvcpRKj2sTyRBsG6?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 10 | 4 | ETH 3260 | face up | Common | $0.05 | [44NvPfoK…](https://explorer.solana.com/tx/44NvPfoK37fcSfW3HwtRWSkBzpw5n8SfRHu5TPthM3iF7THyKt1ssSPg6p9PGHDcYQMchf73seoKuqr6iAnpeo59?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 11 | 8 | ETH 3202 | face up | Common | $0.05 | [3M3tw2Xw…](https://explorer.solana.com/tx/3M3tw2Xwg6Hi7f6kMVJvGy2Z4zCQdQjoxV4BLVVnzEwiZ5zFxD77UQ99UwX7Vdfs6FcyRvXpXPwUcx2kywoUG2tE?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 12 | 5 | ETH 2127 | slab | Common | $0.03 | [ZANxSgBE…](https://explorer.solana.com/tx/ZANxSgBE38vmRPUoxr4dz3tU9sNneAac6RSjQ2mR7g8LRsB5suJwcCn1dNgYaY97sT9TuYooyogXZix8J3C5UgN?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 13 | 7 | ETH 3066 | face up | Common | $0.05 | [3m7TjFtZ…](https://explorer.solana.com/tx/3m7TjFtZPCYexaTejTcSWYDe1JXRzzvAiaLfFNxDMwnBDaTijGeADLz3FcLqcqSE3YVLdBAmsmchRYjRHirFSdFb?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 14 | 1 | BONK 2343709128 | face up | Common | $0.04 | [4mWcUWxX…](https://explorer.solana.com/tx/4mWcUWxXVnWrrQah77w2BhvDe4gE3AngxdkxyQV79CG9Upn2PEJ7ZcmZMon1QHZ3u2HMqtJdU6NHtXmBqb4p7ZL2?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 15 | 6 | BTC 98 | face up | Common | $0.04 | [22rBWK2K…](https://explorer.solana.com/tx/22rBWK2KF29xB7gnJq9GEeuJiimtPzb517WEdtHw6RDi2rN46kYxTJeTTKabtYHxjV2D6AjYThbX3rEu7HjtgRhL?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 16 | 2 | BTC 95 | face up | Common | $0.04 | [4yES7SAe…](https://explorer.solana.com/tx/4yES7SAeg8zpFYviFcHVD7zxqWyjYcXdENEgabWSnjFJcXeUi8AY2XXDW2TQwnqUZ955ULhkXR7ToLUscWPRLWTM?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 17 | 2 | ETH 2686 | face up | Common | $0.04 | [46r36i5t…](https://explorer.solana.com/tx/46r36i5tRevBaAmyrV595kNoxqYe3i8PdN7EpPDii3YvfyCz9WiEWfTu4mv1LLgnmNHtBCQxAcvxJnMPcdDi1JvS?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 18 | 6 | BONK 2048600575 | face up | Common | $0.04 | [3WNnSaUD…](https://explorer.solana.com/tx/3WNnSaUD1znjMnrb3ZMM7JCnTKRPLmSuz9PnULRuaRZukfBYzkKsS9BRR3ZCpvVn5gvBKWKBkFbfbDY1GcazP5ep?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 19 | 1 | ETH 2581 | face up | Common | $0.04 | [5pD2Kjkf…](https://explorer.solana.com/tx/5pD2KjkfSQVfFWu8Mvaok2woxW5g9QPcmbp81zdcUYEVKNsUPNjm8pDAUSDNF9HG9UBCSidti49GDNHXFZohoBvp?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 20 | 7 | BTC 84 | face up | Common | $0.04 | [4P8gsrBF…](https://explorer.solana.com/tx/4P8gsrBFBG5mdevLtCX2bKCAq4cNcKP3uEoGQQx5T1jXxjtisiF8XmUxv4ox2X8qpn9kRa83mfop6311rsb6y9W6?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 21 | 5 | JUP 194449 | face up | Common | $0.04 | [3iwKMDX4…](https://explorer.solana.com/tx/3iwKMDX4RQ1SikjpJxygtYmnSU5CoRkMLSXYeeh42ormrY39E5dWaQtzDWCibVpSKURjJeUv2XBvcakq8GJTQ6w4?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 22 | 8 | BONK 1822390792 | face up | Common | $0.03 | [RPCPSJKL…](https://explorer.solana.com/tx/RPCPSJKLB8sk8B4QpbixJfH8MsRZghxrRS6SjEiNZofuFiRrf3jowdZBoWWZsfon8NdVPwVtDQPWXzpTmaYZBTo?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 23 | 4 | ETH 2293 | face up | Common | $0.03 | [3qZbs2Kp…](https://explorer.solana.com/tx/3qZbs2KpUsNQUvVPeaQcgiSKQLx96XQUgBxKR4k5gtgmXG7QcmC26jZysr21wkkzGCWXtdK9Vo9NSn5GmmvDvcqK?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |
| 24 | 3 | ETH 2224 | face up | Common | $0.03 | [2sWtuoHC…](https://explorer.solana.com/tx/2sWtuoHCdZcbjVsnomv1gBpWUMkH2nMK1Gni6qKUmy96jp9rVjjBQru5WniNhpnCqPidLTuLsP8wnXuranJ8yExf?cluster=custom&customUrl=https%3A%2F%2Fmainnet-tee.magicblock.app) |

### Checks from public data

- ✓ night is closed and its seed published — status 5
- ✓ every card re-derives from the seed and the posted prices — 24/24 cards match; pack $1.84
- ✓ seat order re-derives from the seed — order 2·6·1·7·5·8·4·3
- ✓ salt comes from the seed — salt = sha256(seed ‖ "salt")
- ✓ the seal posted at the deal matches the pack — commitment d3db8a58fe5263b2…
- ✓ exactly one Chase, dealt face down — Chase BTC $0.55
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
- ✓ open a slab in the pick's own slot → `RevealTooSoon`
- ✓ (refused earlier) deliver an unopened slab → `SlabNotOpen` — Refused, but by an earlier check: custom error 3012 (AccountNotInitialized) because the attacker had no rollup token account for that mint yet, so the program stopped before reaching SlabNotOpen. On devnet, where the account existed, the same attempt returns SlabNotOpen (results/e2e-latest.json).
- ✓ manual timed-out pick inside the referee's grace → `ClockRunning`
- ✓ close before delivery → `NotDelivered`
- ✓ deliver twice → `AlreadyDelivered`

### Privacy

- Seal readable by an outsider: no.
- An outsider reading a player's private token balance sees: `0`.
