use anchor_lang::prelude::*;

use crate::constants::{CARDS, NONE, SEATS, SLOTS};

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, Debug, PartialEq, Eq)]
pub struct CatalogueEntry {
    pub mint: Pubkey,
    /// MagicBlock oracle feed account.
    pub feed: Pubkey,
    pub decimals: u8,
    /// Magnitude of the feed-list exponent (price = raw / 10^expo).
    pub expo: u8,
    pub kind: u8,
    pub active: bool,
    pub symbol: [u8; 8],
}

/// The pack shop: what tokens it can deal, and where its tables run.
#[account]
#[derive(InitSpace)]
pub struct House {
    pub authority: Pubkey,
    /// What seats are paid in.
    pub usdc_mint: Pubkey,
    /// The private-rollup (TEE) validator tables and the pool are delegated to.
    pub validator: Pubkey,
    pub catalogue: [CatalogueEntry; SLOTS],
    pub tables_created: u64,
    pub bump: u8,
    pub pool_bump: u8,
}

/// The House's private stock ledger. Tokens sit in the pool's own accounts in
/// the rollup; a dealt card is a reservation against them until it is delivered.
#[account]
#[derive(InitSpace)]
pub struct Pool {
    pub house: Pubkey,
    pub reserved: [u64; SLOTS],
    /// Set once the ledger's no-reader permission exists.
    pub private: bool,
    pub bump: u8,
}

pub mod status {
    /// Seats on sale.
    pub const OPEN: u8 = 0;
    /// Eighth seat sold, VRF requested.
    pub const RIPPING: u8 = 1;
    /// Seed arrived; the pack can be dealt.
    pub const SHUFFLED: u8 = 2;
    /// Dealt; seats are picking.
    pub const DRAFTING: u8 = 3;
    /// Every card picked.
    pub const DRAFTED: u8 = 4;
    /// Every card delivered and the seal published.
    pub const CLOSED: u8 = 5;
    /// Never filled; seats refunded.
    pub const CANCELLED: u8 = 6;
}

/// A card as the table shows it. A sealed card reads `slot = NONE`, `tier = NONE`,
/// `amount = value = 0` until someone picks it.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, InitSpace, Debug, PartialEq, Eq)]
pub struct Card {
    pub slot: u8,
    pub tier: u8,
    pub sealed: bool,
    /// Contents visible: face up from the deal, or a slab that has been picked.
    pub revealed: bool,
    /// Seat index that picked it, or NONE.
    pub picked_by: u8,
    /// 0-based pick number, or NONE.
    pub pick_no: u8,
    pub delivered: bool,
    pub amount: u64,
    /// Micro-dollars at the deal prices.
    pub value: u64,
}

impl Default for Card {
    fn default() -> Self {
        Self { slot: NONE, tier: NONE, sealed: false, revealed: false, picked_by: NONE, pick_no: NONE, delivered: false, amount: 0, value: 0 }
    }
}

/// One draft night. Public: everything a seat needs to pick, nothing about what
/// the slabs hold.
#[account]
#[derive(InitSpace)]
pub struct Table {
    pub house: Pubkey,
    pub id: u64,
    pub status: u8,
    /// USDC base units per seat.
    pub seat_price: u64,
    /// The pack is worth this share of the seats, in basis points.
    pub rtp_bps: u16,
    /// Pick clock, in rollup blocks.
    pub pick_slots: u64,
    pub seats: [Pubkey; SEATS],
    pub seats_taken: u8,
    /// `order[i]` = seat that picks i-th in round one (VRF).
    pub order: [u8; SEATS],
    pub picks_made: u8,
    /// Slot the current pick's clock started, and when it runs out.
    pub clock_start: u64,
    pub deadline: u64,
    pub cards: [Card; CARDS],
    /// Micro-dollar value of the whole pack and of the slabs together, at the deal.
    pub pack_value: u64,
    pub slabs_value: u64,
    /// Raw oracle prices the pack was priced at, by catalogue slot.
    pub deal_prices: [u64; SLOTS],
    pub deal_slot: u64,
    pub commitment: [u8; 32],
    /// Published when the night closes.
    pub seed: [u8; 32],
    pub salt: [u8; 32],
    pub delivered: u8,
    pub auto_picks: u8,
    /// The Hydra crank that referees the pick clock (default until armed).
    pub crank: Pubkey,
    pub created_at: i64,
    pub closed_slot: u64,
    pub bump: u8,
    pub seal_bump: u8,
}

impl Table {
    pub fn seat_of(&self, who: &Pubkey) -> Option<u8> {
        (0..self.seats_taken as usize).find(|&i| self.seats[i] == *who).map(|i| i as u8)
    }
}

/// What the slabs hold. No reader: only the program, inside the enclave.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default, InitSpace, Debug, PartialEq, Eq)]
pub struct SealCard {
    pub slot: u8,
    pub tier: u8,
    pub amount: u64,
    pub value: u64,
}

#[account]
#[derive(InitSpace)]
pub struct Seal {
    pub table: Pubkey,
    pub seed: [u8; 32],
    pub seeded: bool,
    pub salt: [u8; 32],
    pub cards: [SealCard; CARDS],
    pub bump: u8,
}
