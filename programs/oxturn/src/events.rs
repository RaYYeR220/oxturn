//! Events, logged as `Program data:` lines: an 8-byte discriminator
//! (`sha256("event:<Name>")[..8]`) followed by the fields, Borsh-encoded.

use pinocchio::Address;

use crate::cpi::log_data;

pub const CHIPPED_IN: [u8; 8] = [85, 90, 236, 213, 175, 42, 178, 23];
pub const SEAT_TAKEN: [u8; 8] = [175, 78, 124, 103, 251, 182, 225, 198];
pub const DEALT: [u8; 8] = [92, 131, 196, 133, 190, 108, 28, 47];
pub const PICKED: [u8; 8] = [171, 128, 93, 55, 122, 245, 64, 29];
pub const CLOSED: [u8; 8] = [50, 31, 87, 155, 135, 220, 195, 239];
pub const SLAB_OPENED: [u8; 8] = [203, 10, 87, 20, 242, 161, 127, 163];

/// Fixed-size event encoder.
struct Event<const N: usize> {
    buf: [u8; N],
    len: usize,
}

impl<const N: usize> Event<N> {
    fn new(discriminator: &[u8; 8]) -> Self {
        let mut e = Self { buf: [0; N], len: 0 };
        e.bytes(discriminator);
        e
    }
    fn bytes(&mut self, b: &[u8]) -> &mut Self {
        self.buf[self.len..self.len + b.len()].copy_from_slice(b);
        self.len += b.len();
        self
    }
    fn u8(&mut self, v: u8) -> &mut Self {
        self.bytes(&[v])
    }
    fn u64(&mut self, v: u64) -> &mut Self {
        self.bytes(&v.to_le_bytes())
    }
    fn emit(&self) {
        debug_assert_eq!(self.len, N);
        log_data(&self.buf[..self.len]);
    }
}

pub fn chipped_in(house: &Address, table_id: u64, player: &Address, amount: u64) {
    Event::<88>::new(&CHIPPED_IN).bytes(house.as_ref()).u64(table_id).bytes(player.as_ref()).u64(amount).emit();
}

pub fn seat_taken(table: &Address, id: u64, seat: u8, player: &Address) {
    Event::<81>::new(&SEAT_TAKEN).bytes(table.as_ref()).u64(id).u8(seat).bytes(player.as_ref()).emit();
}

pub fn dealt(table: &Address, id: u64, pack_value: u64, slabs_value: u64, commitment: &[u8; 32]) {
    Event::<96>::new(&DEALT).bytes(table.as_ref()).u64(id).u64(pack_value).u64(slabs_value).bytes(commitment).emit();
}

pub struct Picked {
    pub table: Address,
    pub id: u64,
    pub pick_no: u8,
    pub seat: u8,
    pub card: u8,
    pub slot: u8,
    pub tier: u8,
    pub amount: u64,
    pub value: u64,
    pub was_sealed: bool,
    pub auto: bool,
}

pub fn picked(p: &Picked) {
    Event::<71>::new(&PICKED)
        .bytes(p.table.as_ref())
        .u64(p.id)
        .u8(p.pick_no)
        .u8(p.seat)
        .u8(p.card)
        .u8(p.slot)
        .u8(p.tier)
        .u64(p.amount)
        .u64(p.value)
        .u8(p.was_sealed as u8)
        .u8(p.auto as u8)
        .emit();
}

pub fn slab_opened(table: &Address, id: u64, card: u8, slot: u8, tier: u8, amount: u64, value: u64) {
    Event::<67>::new(&SLAB_OPENED).bytes(table.as_ref()).u64(id).u8(card).u8(slot).u8(tier).u64(amount).u64(value).emit();
}

pub fn closed(table: &Address, id: u64, seed: &[u8; 32], salt: &[u8; 32]) {
    Event::<112>::new(&CLOSED).bytes(table.as_ref()).u64(id).bytes(seed).bytes(salt).emit();
}
