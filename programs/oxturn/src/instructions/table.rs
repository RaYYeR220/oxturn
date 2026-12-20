//! A table's life before the deal: open, delegate, seat, rip, or cancel.

use ephemeral_rollups_pinocchio::acl::{CreateEphemeralPermission, EphemeralMembersArgs, PERMISSION};
use ephemeral_rollups_pinocchio::consts::{BUFFER, DELEGATION_METADATA, DELEGATION_RECORD};
use pinocchio::{cpi::Signer, AccountView, Address};

use super::house::{fund_permission_rent, permission_exists};
use super::{ix, Args};
use crate::checks::{self, canonical_pda, pda, program, signer, token_account_of, writable};
use crate::constants::ids::{
    DELEGATION_PROGRAM, EPHEMERAL_VAULT, MAGIC_PROGRAM, PERMISSION_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM,
    VRF_EPHEMERAL_QUEUE, VRF_PROGRAM,
};
use crate::constants::*;
use crate::cpi::{self, create_pda, delegate, log, now, token_transfer, transfer_lamports};
use crate::error::{require, CheckError, OxturnError, Result};
use crate::state::{check, init, load, load_mut, status, Account, Card, House, Seal, Table};
use crate::{events, rng, PROGRAM_IDENTITY, VRF_CALLBACK_IDENTITY};

/// The House opens a table: seat price, the pack's return and the pick clock
/// are fixed here and never change.
pub fn open_table(accounts: &mut [AccountView], mut args: Args) -> Result {
    let seat_price = args.u64()?;
    let rtp_bps = args.u16()?;
    let pick_slots = args.u64()?;
    accounts!(accounts, [authority, house, table, seal, system_program]);
    signer(authority)?;
    check::<House>(house)?;
    program(system_program, &SYSTEM_PROGRAM)?;
    writable(authority)?;
    writable(house)?;
    let tables_created = {
        let h = load::<House>(house)?;
        require!(h.authority == *authority.address(), OxturnError::NotHouseAuthority);
        h.tables_created
    };
    let house_key = *house.address();
    let id_le = tables_created.to_le_bytes();
    writable(table)?;
    let table_bump = canonical_pda(table, &[TABLE_SEED, house_key.as_ref(), &id_le], &crate::ID)?;
    let table_key = *table.address();
    writable(seal)?;
    let seal_bump = canonical_pda(seal, &[SEAL_SEED, table_key.as_ref()], &crate::ID)?;

    require!(seat_price > 0, OxturnError::BadParams);
    require!((MIN_RTP_BPS..=MAX_RTP_BPS).contains(&rtp_bps), OxturnError::BadParams);
    require!((MIN_PICK_SLOTS..=MAX_PICK_SLOTS).contains(&pick_slots), OxturnError::BadParams);

    let bump = [table_bump];
    let table_seeds = seeds!(TABLE_SEED, house_key.as_ref(), &id_le, &bump);
    create_pda(authority, table, Table::SPACE, &[Signer::from(&table_seeds)])?;
    let bump = [seal_bump];
    let seal_seeds = seeds!(SEAL_SEED, table_key.as_ref(), &bump);
    create_pda(authority, seal, Seal::SPACE, &[Signer::from(&seal_seeds)])?;

    let created_at = now()?.unix_timestamp;
    {
        let mut t = init::<Table>(table)?;
        t.house = house_key;
        t.id = tables_created;
        t.status = status::OPEN;
        t.seat_price = seat_price;
        t.rtp_bps = rtp_bps;
        t.pick_slots = pick_slots;
        t.seats_taken = 0;
        t.order = [NONE; SEATS];
        t.cards = [Card::EMPTY; CARDS];
        t.created_at = created_at;
        t.bump = table_bump;
        t.seal_bump = seal_bump;
    }
    {
        let mut s = init::<Seal>(seal)?;
        s.table = table_key;
        s.bump = seal_bump;
    }
    load_mut::<House>(house)?.tables_created = tables_created.checked_add(1).ok_or(OxturnError::Overflow)?;
    fund_permission_rent(authority, table)?;
    // The table also sponsors its referee crank inside the rollup.
    transfer_lamports(authority, table, super::draft::REFEREE_CRANK_RENT)
}

/// Hands the table and its seal to the private rollup.
pub fn delegate_table(accounts: &mut [AccountView], mut args: Args) -> Result {
    let id = args.u64()?;
    accounts!(
        accounts,
        [
            payer,
            house,
            buffer_table,
            delegation_record_table,
            delegation_metadata_table,
            table,
            buffer_seal,
            delegation_record_seal,
            delegation_metadata_seal,
            seal,
            validator,
            owner_program,
            delegation_program,
            system_program
        ]
    );
    signer(payer)?;
    check::<House>(house)?;
    program(system_program, &SYSTEM_PROGRAM)?;
    writable(payer)?;
    let house_key = *house.address();
    let house_validator = load::<House>(house)?.validator;
    let dlp = *delegation_program.address();
    let table_key = *table.address();
    let seal_key = *seal.address();
    let id_le = id.to_le_bytes();

    writable(buffer_table)?;
    let buffer_table_bump = canonical_pda(buffer_table, &[BUFFER, table_key.as_ref()], &crate::ID)?;
    writable(delegation_record_table)?;
    canonical_pda(delegation_record_table, &[DELEGATION_RECORD, table_key.as_ref()], &dlp)?;
    writable(delegation_metadata_table)?;
    canonical_pda(delegation_metadata_table, &[DELEGATION_METADATA, table_key.as_ref()], &dlp)?;
    writable(table)?;
    // Only a table this program opened can be delegated: an empty address handed
    // to the delegation program could never be opened afterwards.
    check::<Table>(table)?;
    let (table_bump, seal_bump) = {
        let t = load::<Table>(table)?;
        (t.bump, t.seal_bump)
    };
    pda(table, &[TABLE_SEED, house_key.as_ref(), &id_le], table_bump, &crate::ID)?;
    writable(buffer_seal)?;
    let buffer_seal_bump = canonical_pda(buffer_seal, &[BUFFER, seal_key.as_ref()], &crate::ID)?;
    writable(delegation_record_seal)?;
    canonical_pda(delegation_record_seal, &[DELEGATION_RECORD, seal_key.as_ref()], &dlp)?;
    writable(delegation_metadata_seal)?;
    canonical_pda(delegation_metadata_seal, &[DELEGATION_METADATA, seal_key.as_ref()], &dlp)?;
    writable(seal)?;
    check::<Seal>(seal)?;
    pda(seal, &[SEAL_SEED, table_key.as_ref()], seal_bump, &crate::ID)?;
    require!(*validator.address() == house_validator, OxturnError::WrongValidator);
    checks::address(owner_program, &crate::ID)?;
    checks::address(delegation_program, &DELEGATION_PROGRAM)?;

    delegate(
        payer,
        table,
        owner_program,
        buffer_table,
        buffer_table_bump,
        delegation_record_table,
        delegation_metadata_table,
        system_program,
        &[TABLE_SEED, house_key.as_ref(), &id_le],
        table_bump,
        &house_validator,
    )?;
    delegate(
        payer,
        seal,
        owner_program,
        buffer_seal,
        buffer_seal_bump,
        delegation_record_seal,
        delegation_metadata_seal,
        system_program,
        &[SEAL_SEED, table_key.as_ref()],
        seal_bump,
        &house_validator,
    )
}

/// Rides along with a seat's private payment on Solana: names the table the
/// money is for. Writes nothing; the seat itself is taken in the rollup.
pub fn chip_in(accounts: &mut [AccountView], mut args: Args) -> Result {
    let table_id = args.u64()?;
    let amount = args.u64()?;
    accounts!(accounts, [player, house]);
    signer(player)?;
    check::<House>(house)?;
    events::chipped_in(house.address(), table_id, player.address(), amount);
    Ok(())
}

/// Locks the seal with no reader at all. Nobody, the House included, can see
/// the pack before it is dealt or the slabs before they are picked.
pub fn seal_permission(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [payer, table, seal, permission, permission_program, ephemeral_vault, magic_program]);
    signer(payer)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    writable(payer)?;
    writable(table)?;
    let table_key = *table.address();
    let (house, id, table_bump, seal_bump) = {
        let t = load::<Table>(table)?;
        (t.house, t.id, t.bump, t.seal_bump)
    };
    pda(seal, &[SEAL_SEED, table_key.as_ref()], seal_bump, &crate::ID)?;
    let seal_key = *seal.address();
    writable(permission)?;
    canonical_pda(permission, &[PERMISSION, seal_key.as_ref()], &PERMISSION_PROGRAM)?;
    checks::address(permission_program, &PERMISSION_PROGRAM)?;
    writable(ephemeral_vault)?;
    checks::address(ephemeral_vault, &EPHEMERAL_VAULT)?;
    checks::address(magic_program, &MAGIC_PROGRAM)?;

    if permission_exists(permission) {
        return Ok(());
    }
    let id_le = id.to_le_bytes();
    let table_bump = [table_bump];
    let table_seeds = seeds!(TABLE_SEED, house.as_ref(), &id_le, &table_bump);
    let seal_bump = [seal_bump];
    let seal_seeds = seeds!(SEAL_SEED, table_key.as_ref(), &seal_bump);
    CreateEphemeralPermission {
        permissioned_account: seal,
        permission,
        payer: table,
        vault: ephemeral_vault,
        magic_program,
        permission_program,
        args: EphemeralMembersArgs { is_private: true, members: &[] },
    }
    .invoke_signed::<{ ephemeral_rollups_pinocchio::acl::data_buffer_size(0) }>(&[Signer::from(&table_seeds), Signer::from(&seal_seeds)])
}

/// Takes a seat: the seat price moves from the player's private balance into
/// the table. The eighth seat asks the VRF oracle, inside the enclave, for
/// the seed that rips the pack.
pub fn take_seat(accounts: &mut [AccountView], mut args: Args) -> Result {
    let client_seed = args.u8()?;
    accounts!(
        accounts,
        [
            player,
            house,
            table,
            seal,
            seal_permission,
            player_usdc,
            table_usdc,
            oracle_queue,
            token_program,
            program_identity,
            vrf_program,
            slot_hashes,
            system_program
        ]
    );
    signer(player)?;
    check::<House>(house)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    let player_tokens = checks::token_account(player_usdc)?;
    let table_tokens = checks::token_account(table_usdc)?;
    program(token_program, &TOKEN_PROGRAM)?;
    program(vrf_program, &VRF_PROGRAM)?;
    program(system_program, &SYSTEM_PROGRAM)?;
    writable(player)?;
    let player_key = *player.address();
    let house_key = *house.address();
    let table_key = *table.address();
    let usdc = load::<House>(house)?.usdc_mint;
    writable(table)?;
    let seal_bump = {
        let t = load::<Table>(table)?;
        require!(t.house == house_key, OxturnError::BadAccounts);
        t.seal_bump
    };
    pda(seal, &[SEAL_SEED, table_key.as_ref()], seal_bump, &crate::ID)?;
    let seal_key = *seal.address();
    canonical_pda(seal_permission, &[PERMISSION, seal_key.as_ref()], &PERMISSION_PROGRAM)?;
    writable(player_usdc)?;
    require!(player_tokens.owner == player_key && player_tokens.mint == usdc, OxturnError::BadAccounts);
    writable(table_usdc)?;
    require!(
        table_tokens.owner == table_key && table_tokens.mint == usdc && *table_usdc.address() == checks::ata(&table_key, &usdc),
        OxturnError::BadAccounts
    );
    writable(oracle_queue)?;
    require!(*oracle_queue.address() == VRF_EPHEMERAL_QUEUE, OxturnError::BadAccounts);
    require!(program_identity.address().as_array() == &PROGRAM_IDENTITY.0, CheckError::ConstraintSeeds);
    checks::address(slot_hashes, &crate::constants::ids::SLOT_HASHES_SYSVAR)?;

    require!(permission_exists(seal_permission), OxturnError::NotSealed);
    let price = {
        let t = load::<Table>(table)?;
        require!(t.status == status::OPEN, OxturnError::WrongStatus);
        require!((t.seats_taken as usize) < SEATS, OxturnError::TableFull);
        require!(t.seat_of(&player_key).is_none(), OxturnError::AlreadySeated);
        t.seat_price
    };
    token_transfer(player_usdc, table_usdc, player, price, &[])?;
    let (id, seat, full) = {
        let mut t = load_mut::<Table>(table)?;
        let seat = t.seats_taken;
        t.seats[seat as usize] = player_key;
        t.seats_taken += 1;
        let full = t.seats_taken as usize == SEATS;
        if full {
            t.status = status::RIPPING;
            // Until the deal, the clock times how long the table has waited for it.
            t.clock_start = now()?.slot;
        }
        (t.id, seat, full)
    };
    events::seat_taken(&table_key, id, seat, &player_key);
    if full {
        cpi::request_randomness(
            player,
            program_identity,
            oracle_queue,
            system_program,
            slot_hashes,
            [client_seed; 32],
            &ix::ON_RIP,
            &table_key,
            &seal_key,
        )?;
    }
    Ok(())
}

/// Leaves a table that hasn't filled; the seat price goes back.
pub fn leave_seat(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [player, house, table, player_usdc, table_usdc, token_program]);
    signer(player)?;
    check::<House>(house)?;
    check::<Table>(table)?;
    let player_tokens = checks::token_account(player_usdc)?;
    let table_tokens = checks::token_account(table_usdc)?;
    program(token_program, &TOKEN_PROGRAM)?;
    let player_key = *player.address();
    let house_key = *house.address();
    let table_key = *table.address();
    let usdc = load::<House>(house)?.usdc_mint;
    writable(table)?;
    require!(load::<Table>(table)?.house == house_key, OxturnError::BadAccounts);
    writable(player_usdc)?;
    require!(player_tokens.owner == player_key && player_tokens.mint == usdc, OxturnError::BadAccounts);
    writable(table_usdc)?;
    require!(
        table_tokens.owner == table_key && table_tokens.mint == usdc && *table_usdc.address() == checks::ata(&table_key, &usdc),
        OxturnError::BadAccounts
    );

    let (seat, price, table_house, id_le, bump) = {
        let t = load::<Table>(table)?;
        require!(t.status == status::OPEN, OxturnError::WrongStatus);
        let seat = t.seat_of(&player_key).ok_or(OxturnError::NotSeated)?;
        (seat, t.seat_price, t.house, t.id.to_le_bytes(), [t.bump])
    };
    let table_seeds = seeds!(TABLE_SEED, table_house.as_ref(), &id_le, &bump);
    token_transfer(table_usdc, player_usdc, table, price, &[Signer::from(&table_seeds)])?;
    let mut t = load_mut::<Table>(table)?;
    let n = t.seats_taken as usize;
    for i in seat as usize..n - 1 {
        t.seats[i] = t.seats[i + 1];
    }
    t.seats[n - 1] = Address::new_from_array([0; 32]);
    t.seats_taken -= 1;
    Ok(())
}

/// VRF callback: the seed goes into the seal, never the public table.
pub fn on_rip(accounts: &mut [AccountView], mut args: Args) -> Result {
    let randomness = args.bytes32()?;
    accounts!(accounts, [vrf_program_identity, table, seal]);
    signer(vrf_program_identity)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    checks::address(vrf_program_identity, &VRF_CALLBACK_IDENTITY)?;
    writable(table)?;
    let table_key = *table.address();
    writable(seal)?;
    let mut t = load_mut::<Table>(table)?;
    pda(seal, &[SEAL_SEED, table_key.as_ref()], t.seal_bump, &crate::ID)?;
    let mut s = load_mut::<Seal>(seal)?;

    if t.status != status::RIPPING || s.seeded {
        log("late or duplicate seed ignored");
        return Ok(());
    }
    s.seed = randomness;
    s.salt = rng::derive(&randomness, b"salt");
    s.seeded = true;
    t.status = status::SHUFFLED;
    Ok(())
}

/// Refunds every seat of a table that never filled: the House can do it any
/// time, anyone else after the table has waited `CANCEL_AFTER_SECS`.
/// Remaining accounts: each seated player's USDC account, in seat order.
pub fn cancel_table(accounts: &mut [AccountView]) -> Result {
    refund_seats(accounts, false)
}

/// Refunds every seat of a table that filled but was never dealt (the seed
/// never came, or the deal kept failing) once it has waited `STUCK_SLOTS`
/// rollup blocks since the eighth seat. Permissionless.
/// Remaining accounts: each seated player's USDC account, in seat order.
pub fn refund_stuck(accounts: &mut [AccountView]) -> Result {
    refund_seats(accounts, true)
}

/// Pays every seat its price back and cancels the table: an unfilled table
/// (`cancel_table`), or a full one stuck before its deal (`refund_stuck`).
fn refund_seats(accounts: &mut [AccountView], stuck: bool) -> Result {
    require!(accounts.len() >= 5, CheckError::AccountNotEnoughKeys);
    let (fixed, rem) = accounts.split_at_mut(5);
    accounts!(fixed, [payer, house, table, table_usdc, token_program]);
    signer(payer)?;
    check::<House>(house)?;
    check::<Table>(table)?;
    let table_tokens = checks::token_account(table_usdc)?;
    program(token_program, &TOKEN_PROGRAM)?;
    let house_key = *house.address();
    let table_key = *table.address();
    let (usdc, house_authority) = {
        let h = load::<House>(house)?;
        (h.usdc_mint, h.authority)
    };
    writable(table)?;
    require!(load::<Table>(table)?.house == house_key, OxturnError::BadAccounts);
    writable(table_usdc)?;
    require!(
        table_tokens.owner == table_key && table_tokens.mint == usdc && *table_usdc.address() == checks::ata(&table_key, &usdc),
        OxturnError::BadAccounts
    );

    let (seats, n, price, table_house, id_le, bump) = {
        let t = load::<Table>(table)?;
        if stuck {
            require!(t.status == status::RIPPING || t.status == status::SHUFFLED, OxturnError::WrongStatus);
            require!(now()?.slot > t.clock_start + STUCK_SLOTS, OxturnError::TooEarly);
        } else {
            require!(t.status == status::OPEN, OxturnError::WrongStatus);
            let is_house = *payer.address() == house_authority;
            require!(is_house || now()?.unix_timestamp >= t.created_at + CANCEL_AFTER_SECS, OxturnError::TooEarly);
        }
        (t.seats, t.seats_taken as usize, t.seat_price, t.house, t.id.to_le_bytes(), [t.bump])
    };
    require!(rem.len() == n, OxturnError::BadAccounts);
    let table_seeds = seeds!(TABLE_SEED, table_house.as_ref(), &id_le, &bump);
    let signer = [Signer::from(&table_seeds)];
    for (i, info) in rem.iter().enumerate() {
        token_account_of(info, &seats[i], &usdc)?;
        require!(*info.address() == checks::ata(&seats[i], &usdc), OxturnError::BadAccounts);
        token_transfer(table_usdc, info, table, price, &signer)?;
    }
    load_mut::<Table>(table)?.status = status::CANCELLED;
    Ok(())
}

