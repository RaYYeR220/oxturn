//! The House: its catalogue, its stock ledger, and moving stock out.

use ephemeral_rollups_pinocchio::acl::{CreateEphemeralPermission, EphemeralMembersArgs, EphemeralPermission, PERMISSION};
use ephemeral_rollups_pinocchio::consts::{BUFFER, DELEGATION_METADATA, DELEGATION_RECORD};
use pinocchio::{cpi::Signer, AccountView, Address};

use super::Args;
use crate::checks::{self, canonical_pda, pda, program, signer, writable};
use crate::constants::ids::{DELEGATION_PROGRAM, EPHEMERAL_VAULT, MAGIC_PROGRAM, PERMISSION_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM};
use crate::constants::{HOUSE_SEED, POOL_SEED, SLOTS};
use crate::cpi::{create_pda, delegate, token_transfer, transfer_lamports};
use crate::error::{require, OxturnError, Result};
use crate::state::{check, init, load, load_mut, Account, CatalogueEntry, House, Pool};

const ZERO: Address = Address::new_from_array([0; 32]);

/// Creates the House and its private stock ledger.
pub fn init_house(accounts: &mut [AccountView], mut args: Args) -> Result {
    let usdc_mint = args.address()?;
    let validator = args.address()?;
    let catalogue = args.catalogue()?;
    accounts!(accounts, [authority, house, pool, system_program]);
    signer(authority)?;
    program(system_program, &SYSTEM_PROGRAM)?;
    writable(authority)?;
    let authority_key = *authority.address();
    writable(house)?;
    let house_bump = canonical_pda(house, &[HOUSE_SEED, authority_key.as_ref()], &crate::ID)?;
    let house_key = *house.address();
    writable(pool)?;
    let pool_bump = canonical_pda(pool, &[POOL_SEED, house_key.as_ref()], &crate::ID)?;

    check_catalogue(&catalogue)?;
    let bump = [house_bump];
    let house_seeds = seeds!(HOUSE_SEED, authority_key.as_ref(), &bump);
    create_pda(authority, house, House::SPACE, &[Signer::from(&house_seeds)])?;
    let bump = [pool_bump];
    let pool_seeds = seeds!(POOL_SEED, house_key.as_ref(), &bump);
    create_pda(authority, pool, Pool::SPACE, &[Signer::from(&pool_seeds)])?;
    {
        let mut h = init::<House>(house)?;
        h.authority = authority_key;
        h.usdc_mint = usdc_mint;
        h.validator = validator;
        h.catalogue = catalogue;
        h.tables_created = 0;
        h.bump = house_bump;
        h.pool_bump = pool_bump;
    }
    {
        let mut p = init::<Pool>(pool)?;
        p.house = house_key;
        p.reserved = [0; SLOTS];
        p.private = false;
        p.bump = pool_bump;
    }
    fund_permission_rent(authority, pool)
}

/// Switches catalogue entries on or off, or fills empty slots. A token that
/// is already listed never changes, so cards dealt from it always deliver.
pub fn set_catalogue(accounts: &mut [AccountView], mut args: Args) -> Result {
    let catalogue = args.catalogue()?;
    accounts!(accounts, [authority, house]);
    signer(authority)?;
    check::<House>(house)?;
    writable(house)?;
    let authority_key = *authority.address();
    let mut h = load_mut::<House>(house)?;
    require!(h.authority == authority_key, OxturnError::NotHouseAuthority);

    check_catalogue(&catalogue)?;
    for (old, new) in h.catalogue.iter().zip(catalogue.iter()) {
        if old.mint != ZERO {
            require!(
                new.mint == old.mint && new.feed == old.feed && new.decimals == old.decimals && new.expo == old.expo,
                OxturnError::BadCatalogue
            );
        }
    }
    h.catalogue = catalogue;
    Ok(())
}

/// Hands the stock ledger to the private rollup.
pub fn delegate_pool(accounts: &mut [AccountView]) -> Result {
    accounts!(
        accounts,
        [authority, house, buffer, delegation_record, delegation_metadata, pool, validator, owner_program, delegation_program, system_program]
    );
    signer(authority)?;
    check::<House>(house)?;
    program(system_program, &SYSTEM_PROGRAM)?;
    writable(authority)?;
    let (house_validator, pool_bump) = {
        let h = load::<House>(house)?;
        require!(h.authority == *authority.address(), OxturnError::NotHouseAuthority);
        (h.validator, h.pool_bump)
    };
    let pool_key = *pool.address();
    let dlp = *delegation_program.address();
    writable(buffer)?;
    let buffer_bump = canonical_pda(buffer, &[BUFFER, pool_key.as_ref()], &crate::ID)?;
    writable(delegation_record)?;
    canonical_pda(delegation_record, &[DELEGATION_RECORD, pool_key.as_ref()], &dlp)?;
    writable(delegation_metadata)?;
    canonical_pda(delegation_metadata, &[DELEGATION_METADATA, pool_key.as_ref()], &dlp)?;
    writable(pool)?;
    let house_key = *house.address();
    pda(pool, &[POOL_SEED, house_key.as_ref()], pool_bump, &crate::ID)?;
    require!(*validator.address() == house_validator, OxturnError::WrongValidator);
    checks::address(owner_program, &crate::ID)?;
    checks::address(delegation_program, &DELEGATION_PROGRAM)?;

    delegate(
        authority,
        pool,
        owner_program,
        buffer,
        buffer_bump,
        delegation_record,
        delegation_metadata,
        system_program,
        &[POOL_SEED, house_key.as_ref()],
        pool_bump,
        &house_validator,
    )
}

/// Makes the stock ledger unreadable: no members, only the program sees it.
pub fn pool_permission(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [payer, pool, permission, permission_program, ephemeral_vault, magic_program]);
    signer(payer)?;
    check::<Pool>(pool)?;
    writable(payer)?;
    writable(pool)?;
    let pool_key = *pool.address();
    writable(permission)?;
    canonical_pda(permission, &[PERMISSION, pool_key.as_ref()], &PERMISSION_PROGRAM)?;
    checks::address(permission_program, &PERMISSION_PROGRAM)?;
    writable(ephemeral_vault)?;
    checks::address(ephemeral_vault, &EPHEMERAL_VAULT)?;
    checks::address(magic_program, &MAGIC_PROGRAM)?;

    if !permission_exists(permission) {
        let (house, bump) = {
            let p = load::<Pool>(pool)?;
            (p.house, [p.bump])
        };
        let pool_seeds = seeds!(POOL_SEED, house.as_ref(), &bump);
        CreateEphemeralPermission {
            permissioned_account: pool,
            permission,
            payer: pool,
            vault: ephemeral_vault,
            magic_program,
            permission_program,
            args: EphemeralMembersArgs { is_private: true, members: &[] },
        }
        .invoke_signed::<{ ephemeral_rollups_pinocchio::acl::data_buffer_size(0) }>(&[Signer::from(&pool_seeds)])?;
    }
    load_mut::<Pool>(pool)?.private = true;
    Ok(())
}

/// The House takes unreserved stock back out of the pool. Reserved stock
/// (cards dealt but not yet delivered) can never leave.
pub fn withdraw_stock(accounts: &mut [AccountView], mut args: Args) -> Result {
    let slot = args.u8()?;
    let amount = args.u64()?;
    accounts!(accounts, [authority, house, pool, pool_ata, authority_ata, token_program]);
    signer(authority)?;
    check::<House>(house)?;
    check::<Pool>(pool)?;
    let pool_tokens = checks::token_account(pool_ata)?;
    let authority_tokens = checks::token_account(authority_ata)?;
    program(token_program, &TOKEN_PROGRAM)?;
    let h = load::<House>(house)?;
    let authority_key = *authority.address();
    require!(h.authority == authority_key, OxturnError::NotHouseAuthority);
    let house_key = *house.address();
    let p = load::<Pool>(pool)?;
    pda(pool, &[POOL_SEED, house_key.as_ref()], h.pool_bump, &crate::ID)?;
    writable(pool_ata)?;
    writable(authority_ata)?;

    let i = slot as usize;
    require!(i < SLOTS, OxturnError::BadCard);
    let mint = h.catalogue[i].mint;
    let pool_key = *pool.address();
    require!(pool_tokens.owner == pool_key, OxturnError::BadAccounts);
    require!(pool_tokens.mint == mint, OxturnError::BadAccounts);
    require!(authority_tokens.owner == authority_key, OxturnError::BadAccounts);
    require!(authority_tokens.mint == mint, OxturnError::BadAccounts);
    require!(*pool_ata.address() == checks::ata(&pool_key, &mint), OxturnError::BadAccounts);
    let reserved = p.reserved;
    let free = pool_tokens.amount.saturating_sub(reserved[i]);
    require!(amount <= free, OxturnError::PoolTooSmall);
    let bump = [p.bump];
    drop(p);
    drop(h);
    let pool_seeds = seeds!(POOL_SEED, house_key.as_ref(), &bump);
    token_transfer(pool_ata, authority_ata, pool, amount, &[Signer::from(&pool_seeds)])
}

// ───────────────────────────── helpers ─────────────────────────────

pub(crate) fn check_catalogue(catalogue: &[CatalogueEntry; SLOTS]) -> Result {
    for (i, e) in catalogue.iter().enumerate() {
        if e.mint == ZERO {
            require!(!e.active, OxturnError::BadCatalogue);
            continue;
        }
        require!(e.feed != ZERO, OxturnError::BadCatalogue);
        require!(e.decimals <= 12 && e.expo <= 18, OxturnError::BadCatalogue);
        // One slot per token: stock and reservations are kept per slot.
        require!(catalogue[..i].iter().all(|o| o.mint != e.mint), OxturnError::BadCatalogue);
    }
    Ok(())
}

/// A permission counts only if the permission program owns an initialized
/// account at its address; lamports alone can be sent there by anyone.
pub(super) fn permission_exists(a: &AccountView) -> bool {
    a.owned_by(&PERMISSION_PROGRAM) && !a.is_data_empty()
}

/// Rollup rent a permission account is funded with (room for two members).
pub(crate) const PERMISSION_RENT: u64 = ephemeral_rollups_pinocchio::ephemeral_accounts::rent(EphemeralPermission::size_of(2) as u32);

/// An account pays for a permission inside the rollup, so it carries that rent
/// with it when it is delegated.
pub(super) fn fund_permission_rent(payer: &AccountView, target: &AccountView) -> Result {
    transfer_lamports(payer, target, PERMISSION_RENT)
}

const _: () = assert!(PERMISSION_RENT == (134 + 60) * 32);

