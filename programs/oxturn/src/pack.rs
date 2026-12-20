//! What goes in a pack, decided by the VRF seed and the prices posted at the deal.
//!
//! Pure Rust with no Solana runtime, so the program, the SDK port and the
//! verifier all draw the same pack from the same inputs. Given the seed (public
//! once the night closes), the prices the table posted at the deal and the
//! catalogue, anyone can re-derive every card, every slab and the seat order.

use alloc::vec::Vec;

use crate::constants::*;
use crate::oracle::{amount_for_value, value_micros};
use crate::rng::Stream;

/// What the draw needs to know about one catalogue slot.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct SlotInfo {
    pub decimals: u8,
    pub expo: u8,
    pub kind: u8,
    pub price_raw: u64,
    pub active: bool,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct DrawnCard {
    pub slot: u8,
    pub tier: u8,
    pub sealed: bool,
    pub amount: u64,
    /// Micro-dollars at the deal prices.
    pub value: u64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Deal {
    /// Cards in table position order (what the table shows, left to right).
    pub cards: [DrawnCard; CARDS],
    /// `order[i]` is the seat that picks i-th in round one.
    pub order: [u8; SEATS],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DrawFault {
    /// No active catalogue slot can carry a card of this value.
    NoTokenFits,
    Overflow,
}

const TAG_WEIGHTS: u8 = 1;
const TAG_TOKENS: u8 = 2;
const TAG_SHUFFLE: u8 = 3;
const TAG_ORDER: u8 = 4;
/// How many token draws a card gets before the deal gives up on it.
const TOKEN_TRIES: usize = 24;

/// Tier of the card at canonical index `i` (before shuffling): Chase first, then
/// the Rares, then the Commons.
pub fn canonical_tier(i: usize) -> u8 {
    if i == 0 {
        tier::CHASE
    } else if i <= RARES {
        tier::RARE
    } else {
        tier::COMMON
    }
}

/// Whether the card at canonical index `i` is dealt face down: the Chase, the
/// first `SEALED_RARES` Rares and the first `SEALED_COMMONS` Commons.
pub fn canonical_sealed(i: usize) -> bool {
    i == 0 || (1..=SEALED_RARES).contains(&i) || (RARES + 1..=RARES + SEALED_COMMONS).contains(&i)
}

/// Draws the whole deal. `pack_value` is in micro-dollars.
pub fn deal(seed: &[u8; 32], pack_value: u64, slots: &[SlotInfo; SLOTS]) -> Result<Deal, DrawFault> {
    let values = tier_values(seed, pack_value)?;

    let active: Vec<u8> = (0..SLOTS as u8).filter(|&s| slots[s as usize].active && slots[s as usize].price_raw > 0).collect();
    if active.is_empty() {
        return Err(DrawFault::NoTokenFits);
    }
    let majors: Vec<u8> = active.iter().copied().filter(|&s| slots[s as usize].kind == KIND_MAJOR).collect();

    let mut tokens = Stream::new(seed, TAG_TOKENS);
    let mut canonical = [DrawnCard::default(); CARDS];
    for i in 0..CARDS {
        let t = canonical_tier(i);
        // The Chase is a major when the catalogue has one.
        let choices = if t == tier::CHASE && !majors.is_empty() { &majors } else { &active };
        let mut placed = false;
        for _ in 0..TOKEN_TRIES {
            let s = choices[tokens.below(choices.len() as u64) as usize];
            let info = slots[s as usize];
            let amount = amount_for_value(values[i], info.decimals, info.price_raw, info.expo).ok_or(DrawFault::Overflow)?;
            if amount == 0 {
                continue;
            }
            let value = value_micros(amount, info.decimals, info.price_raw, info.expo).ok_or(DrawFault::Overflow)?;
            canonical[i] = DrawnCard { slot: s, tier: t, sealed: canonical_sealed(i), amount, value };
            placed = true;
            break;
        }
        if !placed {
            return Err(DrawFault::NoTokenFits);
        }
    }

    // Fisher–Yates over table positions.
    let mut shuffle = Stream::new(seed, TAG_SHUFFLE);
    let mut cards = canonical;
    for i in (1..CARDS).rev() {
        let j = shuffle.below(i as u64 + 1) as usize;
        cards.swap(i, j);
    }

    let mut order_stream = Stream::new(seed, TAG_ORDER);
    let mut order: [u8; SEATS] = core::array::from_fn(|i| i as u8);
    for i in (1..SEATS).rev() {
        let j = order_stream.below(i as u64 + 1) as usize;
        order.swap(i, j);
    }

    Ok(Deal { cards, order })
}

/// Target value of each card in canonical order. Each tier's share is split by
/// seeded weights, and the last card of a tier takes the rounding remainder so
/// the tier sums exactly.
fn tier_values(seed: &[u8; 32], pack_value: u64) -> Result<[u64; CARDS], DrawFault> {
    let share = |bps: u64| -> Result<u64, DrawFault> {
        u64::try_from((pack_value as u128) * (bps as u128) / 10_000).map_err(|_| DrawFault::Overflow)
    };
    let mut out = [0u64; CARDS];
    out[0] = share(CHASE_BPS)?;
    let mut w = Stream::new(seed, TAG_WEIGHTS);
    split(&mut out[1..=RARES], share(RARES_BPS)?, &mut w);
    split(&mut out[RARES + 1..], share(COMMONS_BPS)?, &mut w);
    Ok(out)
}

fn split(dst: &mut [u64], total: u64, w: &mut Stream) {
    let weights: Vec<u64> = dst.iter().map(|_| JITTER_MIN + w.below(JITTER_MAX - JITTER_MIN + 1)).collect();
    let sum: u128 = weights.iter().map(|&x| x as u128).sum();
    let mut given = 0u64;
    let last = dst.len() - 1;
    for (i, d) in dst.iter_mut().enumerate() {
        if i == last {
            *d = total - given;
        } else {
            *d = ((total as u128) * (weights[i] as u128) / sum) as u64;
            given += *d;
        }
    }
}

/// The seat on the clock for pick `k` (0-based) of a snake draft: round one runs
/// down the order, round two back up, round three down again. The last seat of
/// a round picks twice at the turn.
pub fn seat_for_pick(order: &[u8; SEATS], k: usize) -> u8 {
    let round = k / SEATS;
    let pos = k % SEATS;
    let idx = if round % 2 == 0 { pos } else { SEATS - 1 - pos };
    order[idx]
}

/// What a timed-out seat gets: the face-up card worth the most at the deal, or,
/// if only slabs remain, the leftmost slab.
pub fn auto_choice(cards: &[(bool, bool, u64); CARDS]) -> Option<usize> {
    // (picked, sealed, value)
    let mut best: Option<usize> = None;
    for (i, &(picked, sealed, value)) in cards.iter().enumerate() {
        if picked || sealed {
            continue;
        }
        match best {
            Some(b) if cards[b].2 >= value => {}
            _ => best = Some(i),
        }
    }
    best.or_else(|| cards.iter().position(|&(picked, sealed, _)| !picked && sealed))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Prices on Dec 20: SOL $60.01, BTC $46,470, ETH $1,552.70, then memes/DeFi.
    pub fn catalogue() -> [SlotInfo; SLOTS] {
        let mk = |decimals, expo, kind, price_raw| SlotInfo { decimals, expo, kind, price_raw, active: true };
        [
            mk(9, 8, KIND_MAJOR, 6_001_000_000),      // SOL
            mk(8, 8, KIND_MAJOR, 4_647_000_000_000),  // BTC
            mk(8, 8, KIND_MAJOR, 155_270_000_000),    // ETH
            mk(5, 10, KIND_MEME, 98_000),             // BONK $0.0000098
            mk(6, 8, KIND_MEME, 41_000_000),          // WIF $0.41
            mk(6, 8, KIND_DEFI, 22_000_000),          // JUP $0.22
            mk(9, 8, KIND_DEFI, 95_000_000),          // JTO $0.95
            mk(6, 8, KIND_DEFI, 7_000_000),           // PYTH $0.07
            mk(6, 8, KIND_DEFI, 88_000_000),          // RAY $0.88
            mk(9, 8, KIND_MEME, 12_000_000),          // POPCAT $0.12
        ]
    }

    fn seed(n: u64) -> [u8; 32] {
        let mut s = [0u8; 32];
        s[..8].copy_from_slice(&n.to_le_bytes());
        s
    }

    const PACK: u64 = 147_200_000; // $160 at 92%

    #[test]
    fn pack_has_the_published_shape() {
        for n in 0..300 {
            let d = deal(&seed(n), PACK, &catalogue()).unwrap();
            let count = |t| d.cards.iter().filter(|c| c.tier == t).count();
            assert_eq!(count(tier::CHASE), 1);
            assert_eq!(count(tier::RARE), RARES);
            assert_eq!(count(tier::COMMON), COMMONS);
            assert_eq!(d.cards.iter().filter(|c| c.sealed).count(), SLABS);
            let chase = d.cards.iter().find(|c| c.tier == tier::CHASE).unwrap();
            assert!(chase.sealed, "the Chase is always dealt face down");
            assert_eq!(d.cards.iter().filter(|c| c.sealed && c.tier == tier::RARE).count(), SEALED_RARES);
            assert!(d.cards.iter().all(|c| c.amount > 0));
            // The Chase is the most valuable card in every pack.
            assert!(d.cards.iter().all(|c| c.tier == tier::CHASE || c.value < chase.value));
        }
    }

    #[test]
    fn pack_value_is_what_the_table_posted_less_rounding() {
        for n in 0..300 {
            let d = deal(&seed(n), PACK, &catalogue()).unwrap();
            let total: u64 = d.cards.iter().map(|c| c.value).sum();
            assert!(total <= PACK);
            // Flooring token amounts loses well under a cent per card.
            assert!(PACK - total < 24 * 10_000, "lost {}", PACK - total);
        }
    }

    #[test]
    fn same_inputs_same_deal_and_any_seed_change_moves_it() {
        let a = deal(&seed(7), PACK, &catalogue()).unwrap();
        assert_eq!(a, deal(&seed(7), PACK, &catalogue()).unwrap());
        assert_ne!(a, deal(&seed(8), PACK, &catalogue()).unwrap());
    }

    #[test]
    fn chase_is_a_major_and_every_position_is_reachable() {
        let mut chase_at = [0u32; CARDS];
        let mut first_seat = [0u32; SEATS];
        for n in 0..4_800 {
            let d = deal(&seed(n), PACK, &catalogue()).unwrap();
            let p = d.cards.iter().position(|c| c.tier == tier::CHASE).unwrap();
            assert!(catalogue()[d.cards[p].slot as usize].kind == KIND_MAJOR);
            chase_at[p] += 1;
            first_seat[d.order[0] as usize] += 1;
            let mut seen = [false; SEATS];
            for &s in d.order.iter() {
                assert!(!seen[s as usize]);
                seen[s as usize] = true;
            }
        }
        // 4,800 deals: ~200 per position, ~600 per seat. Loose bounds, no flakes.
        assert!(chase_at.iter().all(|&c| (120..=290).contains(&c)), "{chase_at:?}");
        assert!(first_seat.iter().all(|&c| (480..=720).contains(&c)), "{first_seat:?}");
    }

    #[test]
    fn snake_turns_at_both_ends() {
        let order = [3, 0, 7, 1, 6, 2, 5, 4];
        let picks: Vec<u8> = (0..CARDS).map(|k| seat_for_pick(&order, k)).collect();
        assert_eq!(&picks[0..8], &[3, 0, 7, 1, 6, 2, 5, 4]);
        assert_eq!(&picks[8..16], &[4, 5, 2, 6, 1, 7, 0, 3]);
        assert_eq!(&picks[16..24], &[3, 0, 7, 1, 6, 2, 5, 4]);
        // The last seat of round one picks twice at the turn; the first seat at the next.
        assert_eq!(picks[7], picks[8]);
        assert_eq!(picks[15], picks[16]);
        for s in 0..SEATS as u8 {
            assert_eq!(picks.iter().filter(|&&p| p == s).count(), ROUNDS);
        }
    }

    #[test]
    fn auto_pick_takes_the_best_open_card_then_a_slab() {
        let mut c = [(false, false, 1u64); CARDS];
        c[4] = (false, false, 9);
        c[5] = (false, true, 99);
        assert_eq!(auto_choice(&c), Some(4));
        for i in 0..CARDS {
            if !c[i].1 {
                c[i].0 = true;
            }
        }
        assert_eq!(auto_choice(&c), Some(5));
        c[5].0 = true;
        assert_eq!(auto_choice(&c), None);
    }

    #[test]
    fn a_catalogue_without_majors_still_deals() {
        let mut cat = catalogue();
        for s in cat.iter_mut().take(3) {
            s.active = false;
        }
        let d = deal(&seed(1), PACK, &cat).unwrap();
        assert!(d.cards.iter().all(|c| c.slot >= 3));
    }

    #[test]
    fn an_empty_catalogue_refuses() {
        let mut cat = catalogue();
        for s in cat.iter_mut() {
            s.active = false;
        }
        assert_eq!(deal(&seed(1), PACK, &cat), Err(DrawFault::NoTokenFits));
    }
}
