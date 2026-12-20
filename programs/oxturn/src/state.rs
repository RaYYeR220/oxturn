//! Account layouts. Every account is an 8-byte discriminator followed by its
//! fields in declaration order, little-endian, with no padding: the Borsh
//! encoding the SDK decodes. The structs are `packed`, so the account data is
//! read and written in place.

use core::mem::size_of;

use pinocchio::{
    account::{Ref, RefMut},
    AccountView, Address,
};

use crate::constants::{ids::SYSTEM_PROGRAM, CARDS, NONE, SEATS, SLOTS};
use crate::error::{require, CheckError, Result};

/// An account type owned by this program.
pub trait Account: Sized {
    /// `sha256("account:<Name>")[..8]`.
    const DISCRIMINATOR: [u8; 8];
    /// Bytes on chain, discriminator included.
    const SPACE: usize = 8 + size_of::<Self>();
}

#[repr(C, packed)]
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub struct CatalogueEntry {
    pub mint: Address,
    /// MagicBlock oracle feed account.
    pub feed: Address,
    pub decimals: u8,
    /// Magnitude of the feed-list exponent (price = raw / 10^expo).
    pub expo: u8,
    pub kind: u8,
    pub active: bool,
    pub symbol: [u8; 8],
}

/// The pack shop: what tokens it can deal, and where its tables run.
#[repr(C, packed)]
pub struct House {
    pub authority: Address,
    /// What seats are paid in.
    pub usdc_mint: Address,
    /// The private-rollup (TEE) validator tables and the pool are delegated to.
    pub validator: Address,
    pub catalogue: [CatalogueEntry; SLOTS],
    pub tables_created: u64,
    pub bump: u8,
    pub pool_bump: u8,
}

impl Account for House {
    const DISCRIMINATOR: [u8; 8] = [21, 145, 94, 109, 254, 199, 210, 151];
}

/// The House's private stock ledger. Tokens sit in the pool's own accounts in
/// the rollup; a dealt card is a reservation against them until it is delivered.
#[repr(C, packed)]
pub struct Pool {
    pub house: Address,
    pub reserved: [u64; SLOTS],
    /// Set once the ledger's no-reader permission exists.
    pub private: bool,
    pub bump: u8,
}

impl Account for Pool {
    const DISCRIMINATOR: [u8; 8] = [241, 154, 109, 4, 17, 177, 109, 188];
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
#[repr(C, packed)]
#[derive(Clone, Copy, PartialEq, Eq)]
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

impl Card {
    pub const EMPTY: Card =
        Card { slot: NONE, tier: NONE, sealed: false, revealed: false, picked_by: NONE, pick_no: NONE, delivered: false, amount: 0, value: 0 };
}

/// One draft night. Public: everything a seat needs to pick, nothing about what
/// the slabs hold.
#[repr(C, packed)]
pub struct Table {
    pub house: Address,
    pub id: u64,
    pub status: u8,
    /// USDC base units per seat.
    pub seat_price: u64,
    /// The pack is worth this share of the seats, in basis points.
    pub rtp_bps: u16,
    /// Pick clock, in rollup blocks.
    pub pick_slots: u64,
    pub seats: [Address; SEATS],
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
    pub crank: Address,
    pub created_at: i64,
    pub closed_slot: u64,
    pub bump: u8,
    pub seal_bump: u8,
}

impl Account for Table {
    const DISCRIMINATOR: [u8; 8] = [34, 100, 138, 97, 236, 129, 230, 112];
}

impl Table {
    pub fn seat_of(&self, who: &Address) -> Option<u8> {
        (0..self.seats_taken as usize).find(|&i| self.seats[i] == *who).map(|i| i as u8)
    }
}

/// What the slabs hold. No reader: only the program, inside the enclave.
#[repr(C, packed)]
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub struct SealCard {
    pub slot: u8,
    pub tier: u8,
    pub amount: u64,
    pub value: u64,
}

#[repr(C, packed)]
pub struct Seal {
    pub table: Address,
    pub seed: [u8; 32],
    pub seeded: bool,
    pub salt: [u8; 32],
    pub cards: [SealCard; CARDS],
    pub bump: u8,
}

impl Account for Seal {
    const DISCRIMINATOR: [u8; 8] = [162, 149, 250, 10, 100, 125, 36, 168];
}

// The layouts above are the Borsh encoding byte for byte.
const _: () = {
    assert!(size_of::<CatalogueEntry>() == 76);
    assert!(House::SPACE == 8 + 866);
    assert!(Pool::SPACE == 8 + 114);
    assert!(size_of::<Card>() == 23);
    assert!(Table::SPACE == 8 + 1145);
    assert!(size_of::<SealCard>() == 18);
    assert!(Seal::SPACE == 8 + 530);
};

/// What `Account<T>` checks before a handler runs: the account is initialized,
/// owned by this program, carries `T`'s discriminator and is long enough.
#[inline(always)]
pub fn check<T: Account>(a: &AccountView) -> Result {
    check_account(a, &T::DISCRIMINATOR, T::SPACE)
}

#[inline(never)]
fn check_account(a: &AccountView, discriminator: &[u8; 8], space: usize) -> Result {
    require!(!(a.owned_by(&SYSTEM_PROGRAM) && a.lamports() == 0), CheckError::AccountNotInitialized);
    require!(a.owned_by(&crate::ID), CheckError::AccountOwnedByWrongProgram);
    // SAFETY: only the first `space` bytes are read, and no mutable borrow is live.
    let data = unsafe { a.borrow_unchecked() };
    require!(data.len() >= 8, CheckError::AccountDiscriminatorNotFound);
    require!(data[..8] == *discriminator, CheckError::AccountDiscriminatorMismatch);
    require!(data.len() >= space, CheckError::AccountDidNotDeserialize);
    Ok(())
}

/// Reads a checked `T`.
pub fn load<T: Account>(a: &AccountView) -> Result<Ref<'_, T>> {
    check::<T>(a)?;
    // SAFETY: `check` guaranteed `T::SPACE` bytes; `T` is packed (alignment 1).
    Ok(Ref::map(a.try_borrow()?, |d| unsafe { &*(d.as_ptr().add(8) as *const T) }))
}

/// Writes a checked `T` in place.
pub fn load_mut<T: Account>(a: &mut AccountView) -> Result<RefMut<'_, T>> {
    check::<T>(a)?;
    // SAFETY: as in `load`.
    Ok(RefMut::map(a.try_borrow_mut()?, |d| unsafe { &mut *(d.as_mut_ptr().add(8) as *mut T) }))
}

/// Stamps `T`'s discriminator on a freshly created (zeroed) account and hands
/// back its fields.
pub fn init<T: Account>(a: &mut AccountView) -> Result<RefMut<'_, T>> {
    let mut data = a.try_borrow_mut()?;
    require!(data.len() >= T::SPACE, CheckError::AccountDidNotDeserialize);
    data[..8].copy_from_slice(&T::DISCRIMINATOR);
    // SAFETY: length checked above; `T` is packed (alignment 1).
    Ok(RefMut::map(data, |d| unsafe { &mut *(d.as_mut_ptr().add(8) as *mut T) }))
}
