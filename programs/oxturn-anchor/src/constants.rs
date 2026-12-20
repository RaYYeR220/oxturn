use anchor_lang::prelude::*;

pub const HOUSE_SEED: &[u8] = b"house";
pub const POOL_SEED: &[u8] = b"pool";
pub const TABLE_SEED: &[u8] = b"table";
pub const SEAL_SEED: &[u8] = b"seal";

/// Seats at a table.
pub const SEATS: usize = 8;
/// Picks per seat: the snake runs this many rounds.
pub const ROUNDS: usize = 3;
/// Cards in a pack: every seat leaves with exactly `ROUNDS` cards.
pub const CARDS: usize = SEATS * ROUNDS;
/// Token kinds the House can put in a pack.
pub const SLOTS: usize = 10;

/// Pack shape. Every pack holds exactly one Chase, `RARES` Rares and the rest
/// Commons. The Chase, `SEALED_RARES` Rares and `SEALED_COMMONS` Commons are
/// dealt face down as sealed slabs.
pub const RARES: usize = 5;
pub const COMMONS: usize = CARDS - 1 - RARES;
pub const SEALED_RARES: usize = 2;
pub const SEALED_COMMONS: usize = 3;
pub const SLABS: usize = 1 + SEALED_RARES + SEALED_COMMONS;

/// Share of the pack's value each tier carries, in basis points of the pack.
pub const CHASE_BPS: u64 = 3_000;
pub const RARES_BPS: u64 = 3_000;
pub const COMMONS_BPS: u64 = 4_000;

/// Each card's weight inside its tier is jittered by the seed within
/// [JITTER_MIN, JITTER_MAX] per mille.
pub const JITTER_MIN: u64 = 700;
pub const JITTER_MAX: u64 = 1_300;

/// Return to players: the pack is worth this share of what the seats paid.
pub const MIN_RTP_BPS: u16 = 8_000;
pub const MAX_RTP_BPS: u16 = 10_000;

/// Pick clock bounds, in rollup blocks (~10 ms each).
pub const MIN_PICK_SLOTS: u64 = 300;
pub const MAX_PICK_SLOTS: u64 = 6_000;

/// The referee crank checks the pick clock this often, in rollup blocks.
pub const REFEREE_INTERVAL_SLOTS: u64 = 50;
/// Extra referee runs on top of the ones a draft of full-length picks needs:
/// they open the last slabs and absorb crank delays.
pub const REFEREE_SPARE_TICKS: u64 = 40;
/// After the eighth seat, if the pack is not dealt within this many rollup
/// blocks (~10 min), anyone can refund every seat.
pub const STUCK_SLOTS: u64 = 60_000;
/// If the referee is armed, anyone else may make a timed-out pick only after
/// this much extra time (liveness fallback when no cranker shows up).
pub const FALLBACK_GRACE_SLOTS: u64 = 1_000;

/// Oldest oracle publish time accepted, in seconds.
pub const ORACLE_MAX_AGE_SECS: i64 = 60;
/// Values are kept in micro-dollars.
pub const USD_DECIMALS: u32 = 6;

pub const PRICING_ORACLE_PROGRAM: Pubkey = pubkey!("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd");

/// Card tiers.
pub mod tier {
    pub const COMMON: u8 = 0;
    pub const RARE: u8 = 1;
    pub const CHASE: u8 = 2;
}

/// Catalogue entry kinds.
pub const KIND_MAJOR: u8 = 0;
pub const KIND_MEME: u8 = 1;
pub const KIND_DEFI: u8 = 2;

/// Marks "nobody" in seat and pick fields.
pub const NONE: u8 = u8::MAX;
