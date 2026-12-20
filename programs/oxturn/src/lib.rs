//! Oxturn: draft night on Solana. Eight seats chip in for one pack of real
//! tokens. The pack is drawn by VRF inside a private rollup, rips when the last
//! seat sells, and the table snake-drafts it card by card. Six cards stay sealed
//! until someone picks them. Everyone owns what they draft.
//!
//! Written on Pinocchio: accounts are read and written in place, every check
//! is spelled out in the handler that needs it, and the instruction, account
//! and event encodings are the ones in `packages/sdk/src/idl/oxturn.json`.

extern crate alloc;

use pinocchio::Address;

/// `[Seed; N]` for a PDA signer, from anything a `Seed` can be made from.
macro_rules! seeds {
    ($($seed:expr),+ $(,)?) => {
        [$(pinocchio::cpi::Seed::from($seed)),+]
    };
}

pub mod checks;
pub mod commitment;
pub mod constants;
pub mod cpi;
pub mod error;
pub mod events;
pub mod instructions;
pub mod oracle;
pub mod pack;
pub mod rng;
pub mod state;

#[cfg(test)]
mod tests;

pub const ID: Address = solana_address::address!("9XM2nKvwWNDwc6SDqLjcTiNhrjMtQSeLieoEGJ1mKqxB");

/// This program's `["identity"]` PDA, which signs its VRF requests. Derived at
/// compile time: deriving it at run time costs hundreds of thousands of CU.
pub const PROGRAM_IDENTITY: ([u8; 32], u8) = ephemeral_rollups_pinocchio::vrf::program_identity_pda_const(&ID);

/// The VRF program signs this program's callbacks with this PDA, derived at
/// compile time.
pub const VRF_CALLBACK_IDENTITY: Address = Address::new_from_array(ephemeral_rollups_pinocchio::vrf::scoped_vrf_identity_const(&ID).0);

#[cfg(not(feature = "no-entrypoint"))]
mod entrypoint {
    use pinocchio::{AccountView, Address, ProgramResult};

    /// The widest instruction (`deal`) takes 28 accounts.
    const MAX_ACCOUNTS: usize = 32;

    pinocchio::entrypoint!(process_instruction, MAX_ACCOUNTS);

    #[inline(never)]
    fn process_instruction(program_id: &Address, accounts: &mut [AccountView], data: &[u8]) -> ProgramResult {
        crate::instructions::process(program_id, accounts, data)
    }
}
