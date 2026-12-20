//! Account checks, one helper per rule, each failing with the code the rule
//! has always failed with.

use pinocchio::{AccountView, Address};

use crate::constants::ids::{ASSOCIATED_TOKEN_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM};
use crate::error::{require, CheckError, OxturnError, Result};

#[inline(always)]
pub fn signer(a: &AccountView) -> Result {
    require!(a.is_signer(), CheckError::AccountNotSigner);
    Ok(())
}

#[inline(always)]
pub fn writable(a: &AccountView) -> Result {
    require!(a.is_writable(), CheckError::ConstraintMut);
    Ok(())
}

/// A signer that pays or is otherwise written to.
#[inline(always)]
pub fn writable_signer(a: &AccountView) -> Result {
    signer(a)?;
    writable(a)
}

#[inline(always)]
pub fn address(a: &AccountView, expected: &Address) -> Result {
    require!(a.address() == expected, CheckError::ConstraintAddress);
    Ok(())
}

/// A fixed program account, as `Program<T>` checks it.
#[inline(always)]
pub fn program(a: &AccountView, id: &Address) -> Result {
    require!(a.address() == id, CheckError::InvalidProgramId);
    require!(a.executable(), CheckError::InvalidProgramExecutable);
    Ok(())
}

/// The account sits at the PDA of `seeds` + `bump` under `program_id`. The
/// bump is the canonical one stored when the account was created.
#[inline(never)]
pub fn pda(a: &AccountView, seeds: &[&[u8]], bump: u8, program_id: &Address) -> Result {
    // sha256(seeds ‖ bump ‖ program_id ‖ "ProgramDerivedAddress"), as the runtime derives it.
    let mut parts: [&[u8]; 8] = [&[]; 8];
    require!(seeds.len() + 3 <= parts.len(), CheckError::ConstraintSeeds);
    parts[..seeds.len()].copy_from_slice(seeds);
    let bump = [bump];
    parts[seeds.len()] = &bump;
    parts[seeds.len() + 1] = program_id.as_ref();
    parts[seeds.len() + 2] = b"ProgramDerivedAddress";
    let expected = solana_sha256_hasher::hashv(&parts[..seeds.len() + 3]).to_bytes();
    require!(a.address().as_array() == &expected, CheckError::ConstraintSeeds);
    Ok(())
}

/// The account sits at the canonical PDA of `seeds`; returns the bump.
#[inline(never)]
pub fn canonical_pda(a: &AccountView, seeds: &[&[u8]], program_id: &Address) -> Result<u8> {
    let (expected, bump) = Address::find_program_address(seeds, program_id);
    require!(*a.address() == expected, CheckError::ConstraintSeeds);
    Ok(bump)
}

/// The fields of an SPL token account the program reads.
#[derive(Clone, Copy)]
pub struct TokenAccount {
    pub mint: Address,
    pub owner: Address,
    pub amount: u64,
}

/// Token account length in the SPL Token program.
const TOKEN_ACCOUNT_LEN: usize = 165;

/// An initialized SPL token account, checked the way `Account<TokenAccount>`
/// checks it: owned by the Token program, the exact size, initialized, and a
/// well-formed record.
#[inline(never)]
pub fn token_account(a: &AccountView) -> Result<TokenAccount> {
    require!(!(a.owned_by(&SYSTEM_PROGRAM) && a.lamports() == 0), CheckError::AccountNotInitialized);
    require!(a.owned_by(&TOKEN_PROGRAM), CheckError::AccountOwnedByWrongProgram);
    // SAFETY: read-only view; this program never holds a mutable borrow of a token account.
    let d = unsafe { a.borrow_unchecked() };
    parse_token_account(d)
}

pub fn parse_token_account(d: &[u8]) -> Result<TokenAccount> {
    use pinocchio::error::ProgramError;
    require!(d.len() == TOKEN_ACCOUNT_LEN, ProgramError::InvalidAccountData);
    // Optional fields carry a 4-byte tag: 0 = none, 1 = some.
    let tag_ok = |at: usize| matches!(d[at..at + 4], [0, 0, 0, 0] | [1, 0, 0, 0]);
    // delegate, is_native, close_authority.
    require!(tag_ok(72) && tag_ok(109) && tag_ok(129), ProgramError::InvalidAccountData);
    // state: 0 = uninitialized, 1 = initialized, 2 = frozen.
    require!(d[108] <= 2, ProgramError::InvalidAccountData);
    require!(d[108] != 0, ProgramError::UninitializedAccount);
    Ok(TokenAccount {
        mint: Address::new_from_array(*d[0..].first_chunk().unwrap()),
        owner: Address::new_from_array(*d[32..].first_chunk().unwrap()),
        amount: u64::from_le_bytes(*d[64..].first_chunk().unwrap()),
    })
}

/// The canonical (associated) token account of `owner` for `mint`.
#[inline(never)]
pub fn ata(owner: &Address, mint: &Address) -> Address {
    Address::find_program_address(&[owner.as_ref(), TOKEN_PROGRAM.as_ref(), mint.as_ref()], &ASSOCIATED_TOKEN_PROGRAM).0
}

/// A token account owned by `owner` for `mint`, else `BadAccounts`.
#[inline(always)]
pub fn token_account_of(a: &AccountView, owner: &Address, mint: &Address) -> Result<TokenAccount> {
    let t = token_account(a)?;
    require!(t.owner == *owner && t.mint == *mint, OxturnError::BadAccounts);
    Ok(t)
}
