//! The delegation program hands an account back to Solana: it calls this
//! program to re-create the account at its PDA and copies the committed data in.

use pinocchio::{cpi::Seed, cpi::Signer, error::ProgramError, AccountView, Address};

use super::Args;
use crate::checks::{self, canonical_pda, writable};
use crate::constants::ids::{DELEGATION_PROGRAM, SYSTEM_PROGRAM};
use crate::cpi::create_pda;
use crate::error::{require, Result};

/// Seeds a PDA can have, bump excluded.
const MAX_SEEDS: usize = 15;

pub fn process_undelegation(accounts: &mut [AccountView], mut args: Args) -> Result {
    let (account_seeds, count) = args.seeds::<MAX_SEEDS>()?;
    let account_seeds = &account_seeds[..count];
    accounts!(accounts, [base_account, buffer, payer, system_program]);
    writable(base_account)?;
    let base_key = *base_account.address();
    canonical_pda(buffer, &[b"undelegate-buffer", base_key.as_ref()], &DELEGATION_PROGRAM)?;
    writable(payer)?;
    checks::address(system_program, &SYSTEM_PROGRAM)?;

    // Only the delegation program, signing for the buffer it owns, can call this.
    require!(buffer.is_signer(), ProgramError::MissingRequiredSignature);
    require!(buffer.owned_by(&DELEGATION_PROGRAM), ProgramError::InvalidAccountOwner);

    let (expected, bump) = Address::try_find_program_address(account_seeds, &crate::ID).ok_or(ProgramError::InvalidSeeds)?;
    // The seeds must name the account being re-created.
    require!(expected == base_key, ProgramError::InvalidSeeds);
    let bump = [bump];
    let mut signer_seeds: [Seed; MAX_SEEDS + 1] = core::array::from_fn(|_| Seed::from(&[] as &[u8]));
    for (slot, s) in signer_seeds.iter_mut().zip(account_seeds.iter()) {
        *slot = Seed::from(*s);
    }
    signer_seeds[count] = Seed::from(&bump);
    create_pda(payer, base_account, buffer.data_len(), &[Signer::from(&signer_seeds[..count + 1])])?;

    let src = buffer.try_borrow()?;
    base_account.try_borrow_mut()?.copy_from_slice(&src);
    Ok(())
}
