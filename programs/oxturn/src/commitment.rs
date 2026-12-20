//! The seal over a dealt pack: sha256 over the table address, a secret salt, the
//! seat order and every card in table position (token, amount, tier, face-down).
//! Posted to Solana at the deal, before the first pick; the salt is published
//! when the night closes so anyone can check the slabs were never moved.

use alloc::vec::Vec;

use pinocchio::Address as Pubkey;

use crate::constants::{CARDS, SEATS};

pub const DOMAIN: &[u8] = b"oxturn-v1";

#[derive(Clone, Copy, Debug, Default)]
pub struct SealedCard {
    pub mint: Pubkey,
    pub amount: u64,
    pub tier: u8,
    pub sealed: bool,
}

pub fn commitment(table: &Pubkey, salt: &[u8; 32], order: &[u8; SEATS], cards: &[SealedCard; CARDS]) -> [u8; 32] {
    let mut pre: Vec<u8> = Vec::with_capacity(DOMAIN.len() + 64 + SEATS + CARDS * 42);
    pre.extend_from_slice(DOMAIN);
    pre.extend_from_slice(table.as_ref());
    pre.extend_from_slice(salt);
    pre.extend_from_slice(order);
    for c in cards.iter() {
        pre.extend_from_slice(c.mint.as_ref());
        pre.extend_from_slice(&c.amount.to_le_bytes());
        pre.push(c.tier);
        pre.push(c.sealed as u8);
    }
    solana_sha256_hasher::hash(&pre).to_bytes()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A fresh key per call, like `Pubkey::new_unique`.
    fn unique() -> Pubkey {
        use core::sync::atomic::{AtomicU64, Ordering};
        static N: AtomicU64 = AtomicU64::new(1);
        let mut k = [0u8; 32];
        k[..8].copy_from_slice(&N.fetch_add(1, Ordering::Relaxed).to_le_bytes());
        Pubkey::new_from_array(k)
    }

    #[test]
    fn moving_a_slab_breaks_the_seal() {
        let table = unique();
        let salt = [5u8; 32];
        let order = [0, 1, 2, 3, 4, 5, 6, 7];
        let mut cards: [SealedCard; CARDS] = core::array::from_fn(|i| SealedCard {
            mint: unique(),
            amount: i as u64 + 1,
            tier: (i == 3) as u8 * 2,
            sealed: i < 6,
        });
        let c = commitment(&table, &salt, &order, &cards);
        assert_eq!(c, commitment(&table, &salt, &order, &cards));
        // Swap the Chase (position 3) with another slab: different seal.
        cards.swap(3, 4);
        assert_ne!(c, commitment(&table, &salt, &order, &cards));
        cards.swap(3, 4);
        assert_ne!(c, commitment(&table, &[6u8; 32], &order, &cards));
        assert_ne!(c, commitment(&table, &salt, &[1, 0, 2, 3, 4, 5, 6, 7], &cards));
        assert_ne!(c, commitment(&unique(), &salt, &order, &cards));
    }
}
