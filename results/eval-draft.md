# Draft night, simulated

What a seat at an Oxturn table is worth, and how much the way you pick changes it.

Every night below is dealt by the same `deal()` the program runs on chain (`packages/sdk/src/pack.ts`, a line-for-line port of `programs/oxturn/src/pack.rs`). The run is deterministic: night *i* uses the seed `sha256("oxturn-eval" ‖ le64(i))`. Reproduce it with:

```
node --import tsx scripts/eval.ts
```

Machine-readable numbers: [`eval-draft.json`](eval-draft.json).

## Setup

- **Table:** 8 seats × $20, return to players 92%, so the pack is worth $147.20 at the deal. One Chase (30% of the pack, always SOL, BTC or ETH), 5 Rares (30%), 18 Commons (40%). The Chase, 2 Rares and 3 Commons are dealt face down as slabs. VRF seat order, snake draft 1→8, 8→1, 1→8, three cards per seat.
- **Prices (Dec 20):** SOL $60.01, BTC $46,470, ETH $1,552.70, BONK $0.0000098, WIF $0.41, JUP $0.22, JTO $0.95, PYTH $0.07, RAY $0.88, POPCAT $0.12.
- **What a seat sees:** every face-up card and its value; the total value of the six slabs, posted at the deal; every slab already picked, opened (value and tier). So the open slabs are worth (slabs total − opened slabs) / slabs left on average, and everyone knows whether the Chase has turned up.
- **Strategies** (each a pure function of what the table shows):
  - `random`: any card left.
  - `greedy`: the most valuable face-up card; a slab only when no face-up card is left.
  - `slab-hunter`: a slab while the Chase is still sealed, otherwise greedy.
  - `ev`: a slab if and only if the average open slab is worth more than the best face-up card, otherwise that card.
  - `ev-turn`: ev, except when the seat picks twice in a row at the turn. Then it plans both picks, including opening a slab first and deciding the second pick on what it shows.
- **Fields:** *mixed* is 2 greedy, 2 ev, 2 slab-hunter and 1 random, shuffled across the other seven chairs each night; *all-greedy* is seven greedy seats. The seat under test is rotated through all eight draft positions.
- **Solo pack (the baseline):** buying one $20 pack alone. It is the same 24-card pack cut into eight random 3-card hands, no draft: same tier odds, same card values, expected value 3/24 × $147.20 = $18.40 (92% of $20).
- **Size:** 20,000 nights. The same 20,000 deals are reused for every strategy and field, so the comparisons are paired night by night.

## Pre-registered

Written before the first simulated night. Directions only, each with the test that decides it. Nothing in this section was edited after the run; pass or fail for each is in the results.

| # | Claim | Decided by |
|---|---|---|
| P1 | `ev` out-earns `greedy` | paired mean gap (ev − greedy) with its 95% CI above $0, in both fields |
| P2 | Planning the turn never costs | mean of `ev-turn` ≥ mean of `ev` (paired), in both fields |
| P3 | Every strategy beats picking at random | paired gap (X − random) with its 95% CI above $0 for greedy, slab-hunter, ev and ev-turn, in both fields |
| P4 | `slab-hunter` pulls the Chase most often | highest Chase rate of the five strategies, in both fields |
| P5 | Slab hunting is the high-variance way to sit | std dev of `slab-hunter` hauls > std dev of `greedy` hauls, in both fields |
| P6 | `ev` beats the average seat | 95% CI of the `ev` mean above $18.40 ($147.20 / 8), in both fields |
| P7 | An all-ev table opens slabs from the top of the order | Chase rate at position 7 and at position 8 each below position 1's |
| P8 | The snake does not even out an all-ev table | best minus worst position mean haul > $1.00 |
| P9 | Planning the double pick pays at the turn seats | in an all-ev table, swapping `ev-turn` into position 1 and into position 8 gains ≥ $0 on average (paired) |
| P10 | The solo pack is an honest baseline | its mean's 95% CI contains $18.40 and its Chase rate's 95% CI contains 12.5% (3/24) |
| P11 | Slab hunting buys Chase odds a solo pack does not have | `slab-hunter` Chase rate in the mixed field with its 95% CI above 12.5% |
| P12 | Every night settles exactly | on every simulated night: seat hauls sum to the pack value posted at the deal, which sits under the $147.20 target by less than 24¢ (token amounts round down); every seat leaves with 3 cards; the Chase is sealed, a major, and the most valuable card |

<!-- results:start -->

## Results

20,000 nights, 260,000 simulated drafts. Money is what a seat leaves with, valued at the deal prices. 95% CIs are normal-approximation; "paired" compares two strategies in the same seat on the same night.

### Pre-registered: outcome

| # | Claim | Outcome | Observed |
| --- | --- | --- | --- |
| P1 | `ev` out-earns `greedy` | **holds** | mixed: ev − greedy $7.00 (CI $6.78 to $7.22); all-greedy: ev − greedy $17.42 (CI $17.16 to $17.69) |
| P2 | Planning the turn never costs | **holds** | mixed: ev-turn − ev $0.00 (CI $0.00 to $0.01); all-greedy: ev-turn − ev $0.00 (CI $0.00 to $0.00) |
| P3 | Every strategy beats picking at random | **fails** | mixed: smallest gap over random $2.83 (lower CI bound); all-greedy: smallest gap over random −$6.04 (lower CI bound) |
| P4 | `slab-hunter` pulls the Chase most often | **holds** | mixed: slab-hunter 19.6%; all-greedy: slab-hunter 50.2% |
| P5 | Slab hunting is the high-variance way to sit | **holds** | mixed: slab-hunter $15.55 vs greedy $2.29; all-greedy: slab-hunter $18.89 vs greedy $13.02 |
| P6 | `ev` beats the average seat | **holds** | mixed: ev $21.73 (CI $21.51 to $21.94); all-greedy: ev $35.89 (CI $35.62 to $36.16) |
| P7 | An all-ev table opens slabs from the top of the order | **holds** | position 1 15.2%, 7 0.7%, 8 0.0% |
| P8 | The snake does not even out an all-ev table | **holds** | best position 4 $20.37, worst position 7 $14.08, spread $6.29 |
| P9 | Planning the double pick pays at the turn seats | **holds** | position 1 $0.00 (CI $0.00 to $0.00); position 8 $0.00 (CI −$0.00 to $0.00) |
| P10 | The solo pack is an honest baseline | **holds** | mean $18.40 (CI $18.33 to $18.47), Chase 12.5% (CI 12.3% to 12.7%) |
| P11 | Slab hunting buys Chase odds a solo pack does not have | **holds** | 19.6% (CI 19.0% to 20.1%) |
| P12 | Every night settles exactly | **holds** | 20,000 deals and 260,000 drafts checked, 0 violations; rounding 18–2942 micro-dollars |

### 1. Head to head

Against the mixed field:

| Strategy | Mean | 95% CI | Median | Std dev | P(haul ≥ $20) | Chase rate | vs greedy, paired (95% CI) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `random` | $11.78 | $11.67 to $11.89 | $9.45 | $7.99 | 4.0% | 3.7% | −$2.94 (−$3.05 to −$2.83) |
| `greedy` | $14.72 | $14.69 to $14.76 | $15.16 | $2.29 | 0.0% | 0.0% | — |
| `slab-hunter` | $20.21 | $20.00 to $20.43 | $13.98 | $15.55 | 19.7% | 19.6% | +$5.49 ($5.27 to $5.70) |
| `ev` | $21.73 | $21.51 to $21.94 | $15.38 | $15.71 | 25.5% | 19.4% | +$7.00 ($6.78 to $7.22) |
| `ev-turn` | $21.73 | $21.51 to $21.95 | $15.39 | $15.71 | 25.5% | 19.4% | +$7.01 ($6.79 to $7.22) |

Against an all-greedy field:

| Strategy | Mean | 95% CI | Median | Std dev | P(haul ≥ $20) | Chase rate | vs greedy, paired (95% CI) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `random` | $24.23 | $23.98 to $24.48 | $15.26 | $18.13 | 31.8% | 28.2% | +$5.76 ($5.47 to $6.04) |
| `greedy` | $18.47 | $18.29 to $18.65 | $14.44 | $13.02 | 14.0% | 12.7% | — |
| `slab-hunter` | $35.07 | $34.81 to $35.33 | $49.04 | $18.89 | 60.5% | 50.2% | +$16.60 ($16.35 to $16.86) |
| `ev` | $35.89 | $35.62 to $36.16 | $49.02 | $19.68 | 60.7% | 50.1% | +$17.42 ($17.16 to $17.69) |
| `ev-turn` | $35.89 | $35.62 to $36.16 | $49.02 | $19.68 | 60.7% | 50.1% | +$17.42 ($17.16 to $17.69) |

### 2. Draft position (all-ev table)

| Position | Picks | Mean | 95% CI | Median | P(haul ≥ $20) | Chase rate |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 1, 16, 17 | $18.29 | $18.09 to $18.48 | $13.24 | 15.2% | 15.2% |
| 2 | 2, 15, 18 | $19.21 | $19.01 to $19.41 | $14.57 | 16.7% | 16.7% |
| 3 | 3, 14, 19 | $20.09 | $19.90 to $20.29 | $15.42 | 17.5% | 17.5% |
| 4 | 4, 13, 20 | $20.37 | $20.17 to $20.56 | $15.34 | 17.2% | 17.2% |
| 5 | 5, 12, 21 | $20.05 | $19.86 to $20.24 | $15.30 | 16.3% | 16.3% |
| 6 | 6, 11, 22 | $20.11 | $19.92 to $20.30 | $15.31 | 16.4% | 16.4% |
| 7 | 7, 10, 23 | $14.08 | $14.02 to $14.14 | $14.55 | 0.7% | 0.7% |
| 8 | 8, 9, 24 | $15.01 | $14.96 to $15.05 | $14.98 | 5.2% | 0.0% |

- Spread between the best and worst position: $6.29.
- Picking twice in a row at a turn, against the seat next door on the same night: position 8 vs 7 +$0.93 (95% CI $0.86 to $1.00), position 1 vs 2 −$0.92 (95% CI −$1.21 to −$0.63). Positions 1 and 8 together against 2–7: −$2.34 a night (95% CI −$2.47 to −$2.21).
- Planning that double pick (`ev-turn` in place of `ev`): position 1 +$0.00 (95% CI $0.00 to $0.00; changes the haul on 0.0% of nights), position 8 +$0.00 (95% CI −$0.00 to $0.00; changes the haul on 0.7% of nights).

### 3. A draft seat against buying one $20 pack alone

| Seat | Mean | Median | Std dev | P(haul ≥ $20) | Chase rate | 10th–90th pct | Best haul |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Solo $20 pack | $18.40 | $14.26 | $13.71 | 19.2% | 12.5% | $9.18–$50.37 | $66.29 |
| Draft seat, all-ev table (any position) | $18.40 | $15.00 | $12.55 | 13.2% | 12.5% | $9.69–$50.54 | $54.25 |
| Draft seat, all-ev table, position 4 (best) | $20.37 | $15.34 | $14.03 | 17.2% | 17.2% | $9.89–$50.67 | $53.78 |
| Draft seat, all-ev table, position 7 (worst) | $14.08 | $14.55 | $4.22 | 0.7% | 0.7% | $9.72–$17.09 | $51.57 |
| Draft seat, `random` vs mixed field | $11.78 | $9.45 | $7.99 | 4.0% | 3.7% | $8.27–$15.37 | $59.15 |
| Draft seat, `greedy` vs mixed field | $14.72 | $15.16 | $2.29 | 0.0% | 0.0% | $10.58–$17.29 | $20.00 |
| Draft seat, `slab-hunter` vs mixed field | $20.21 | $13.98 | $15.55 | 19.7% | 19.6% | $9.85–$50.77 | $59.41 |
| Draft seat, `ev` vs mixed field | $21.73 | $15.38 | $15.71 | 25.5% | 19.4% | $9.87–$51.24 | $64.03 |
| Draft seat, `ev-turn` vs mixed field | $21.73 | $15.39 | $15.71 | 25.5% | 19.4% | $9.87–$51.24 | $64.03 |

### 4. Sanity

- 20,000 deals: one Chase, 5 Rares, 18 Commons; 6 slabs (the Chase, 2 Rares, 3 Commons); the Chase always sealed, always a major (SOL 33.5%, ETH 33.4%, BTC 33.1%) and always the most valuable card. Violations: 0.
- 260,000 drafts: every seat left with exactly 3 cards, every card went once, seat hauls summed to the pack value posted at the deal. Violations: 0.
- Posted pack value sits under the $147.20 target by 18–2942 micro-dollars (mean 578.2), from token amounts rounding down; bound 240,000 (24¢).

Runtime: 6.4 s on Node v24.13.0 (dealing 3.7 s, drafting 2.7 s).

<!-- results:end -->

## Takeaways

- **Reading the table pays.** Opening a slab only when the average unopened slab beats the best face-up card (`ev`) leaves a seat with $21.73 against the mixed table: $7.00 more than taking the best face-up card on the same nights, and $3.33 over the $18.40 an average seat is worth. Against seven greedy players it leaves with $35.89, because nobody else opens the slabs.
- **Honest miss (P3).** We expected every strategy to beat picking at random. At an all-greedy table it does not: a random seat beats a greedy one by $5.76, because it sometimes opens the slabs that greedy players leave sealed until the end. The face-up cards are the bait; the posted slab total is the number that matters.
- **Planning the double pick is worth nothing measurable.** `ev-turn` changes the haul on under 1% of nights and gains under a cent. By the time a seat picks twice, the slabs are usually open or the Chase is out, so plain `ev` already makes the right two picks.
- **Seat order matters, which is why nobody gets to choose it.** At a table of `ev` players, slabs are opened from the top of the order until the Chase turns up, so positions 1–6 pull it 15–17.5% of the time and positions 7–8 almost never. Best to worst is $6.29; position 8's double pick earns $0.93 over position 7 but does not close the gap. Before the VRF draws the order, every seat is worth the same $18.40.
- **Against buying one $20 pack alone, the draft does not win on the average.** Same 92% return, same $18.40 mean, same 12.5% Chase odds and the same top prize (a Chase plus two cards). The solo pack is even more likely to return the $20 (19.2% against 13.2% for an average seat at an all-ev table). What the draft adds is choice, paid for by the other seats: skill earns above the 92% (`ev`, $21.73), slab hunting lifts the Chase odds to 19.6%, and the greedy seat trades the upside for a sure thing (std dev $2.29 against the solo pack's $13.71, at $14.72).
