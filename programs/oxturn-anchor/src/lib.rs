//! Oxturn: draft night on Solana. Eight seats chip in for one pack of real
//! tokens. The pack is drawn by VRF inside a private rollup, rips when the last
//! seat sells, and the table snake-drafts it card by card. Six cards stay sealed
//! until someone picks them. Everyone owns what they draft.

use anchor_lang::prelude::*;
use anchor_lang::system_program::{transfer as transfer_lamports, Transfer as LamportsTransfer};
use anchor_spl::associated_token::get_associated_token_address;
use anchor_spl::token::{self, Token, TokenAccount, Transfer as SplTransfer, ID as TOKEN_PROGRAM_ID};
use ephemeral_rollups_sdk::access_control::{
    instructions::CreateEphemeralPermissionCpi,
    structs::{EphemeralMembersArgs, EphemeralPermission, PERMISSION_SEED},
};
use ephemeral_rollups_sdk::anchor::{commit, delegate, vrf, vrf_callback};
#[allow(unused_imports)]
use ephemeral_rollups_sdk::anchor::MagicProgram;
use ephemeral_rollups_sdk::cpi::undelegate_account;
const INSTRUCTIONS_ID: Pubkey = pubkey!("Sysvar1nstructions1111111111111111111111111");
use ephemeral_rollups_sdk::consts::{EPHEMERAL_VAULT_ID, MAGIC_PROGRAM_ID, PERMISSION_PROGRAM_ID};
use ephemeral_rollups_sdk::crank::hydra::{ephemeral as hydra_cpi, find_ephemeral_crank_pda, require_hydra_crank, CreateArgs};
use ephemeral_rollups_sdk::ephemeral_accounts::rent as ephemeral_rent;
use hydra_api::instruction::{SchedMeta, ScheduledIx};
use hydra_api::state::{crank_account_size, region_len_for};
use ephemeral_rollups_sdk::cpi::DelegateConfig;
use ephemeral_rollups_sdk::ephem::MagicIntentBundleBuilder;
use ephemeral_rollups_sdk::vrf::{
    self as mbvrf,
    consts::program_identity_pubkey,
    instructions::{create_request_randomness_ix_const, RequestRandomnessParams},
    types::SerializableAccountMeta,
};

pub mod commitment;
pub mod constants;
pub mod error;
pub mod oracle;
pub mod pack;
pub mod rng;
pub mod state;

use constants::*;
use error::OxturnError;
use state::*;

declare_id!("8HRJpdHjjT5Y6rHCJy2mPjY7BoECZyTF1XMBScbbMXBH");

const PROGRAM_IDENTITY: Pubkey = program_identity_pubkey(&crate::ID);
/// The VRF program signs callbacks with this PDA, derived at compile time.
const VRF_CALLBACK_IDENTITY: Pubkey = Pubkey::new_from_array(mbvrf::consts::scoped_vrf_identity_const(&crate::ID).0);

/// An unfilled table can be cancelled by anyone after this long.
const CANCEL_AFTER_SECS: i64 = 30 * 60;

#[program]
pub mod oxturn {
    use super::*;
    #[allow(unused_imports)]
    use ephemeral_rollups_sdk::ephem::{FoldableCauIntentBuilder, FoldableCommitIntentBuilder, FoldableIntentBuilder};

    // ───────────────────────────── base layer ─────────────────────────────

    /// Creates the House and its private stock ledger.
    pub fn init_house(ctx: Context<InitHouse>, usdc_mint: Pubkey, validator: Pubkey, catalogue: [CatalogueEntry; SLOTS]) -> Result<()> {
        check_catalogue(&catalogue)?;
        let house_key = ctx.accounts.house.key();
        let house = &mut ctx.accounts.house;
        house.authority = ctx.accounts.authority.key();
        house.usdc_mint = usdc_mint;
        house.validator = validator;
        house.catalogue = catalogue;
        house.tables_created = 0;
        house.bump = ctx.bumps.house;
        house.pool_bump = ctx.bumps.pool;
        let pool = &mut ctx.accounts.pool;
        pool.house = house_key;
        pool.reserved = [0; SLOTS];
        pool.bump = ctx.bumps.pool;
        fund_permission_rent(&ctx.accounts.authority, &ctx.accounts.pool.to_account_info(), &ctx.accounts.system_program)
    }

    /// Switches catalogue entries on or off, or fills empty slots. A token that
    /// is already listed never changes, so cards dealt from it always deliver.
    pub fn set_catalogue(ctx: Context<SetCatalogue>, catalogue: [CatalogueEntry; SLOTS]) -> Result<()> {
        check_catalogue(&catalogue)?;
        let house = &mut ctx.accounts.house;
        for i in 0..SLOTS {
            let old = house.catalogue[i];
            if old.mint != Pubkey::default() {
                let new = catalogue[i];
                require!(
                    new.mint == old.mint && new.feed == old.feed && new.decimals == old.decimals && new.expo == old.expo,
                    OxturnError::BadCatalogue
                );
            }
        }
        house.catalogue = catalogue;
        Ok(())
    }

    /// Hands the stock ledger to the private rollup.
    pub fn delegate_pool(ctx: Context<DelegatePool>) -> Result<()> {
        let house = ctx.accounts.house.key();
        let validator = Some(ctx.accounts.validator.key());
        ctx.accounts.delegate_pool(&ctx.accounts.authority, &[POOL_SEED, house.as_ref()], DelegateConfig { validator, ..Default::default() })?;
        Ok(())
    }

    /// The House opens a table: seat price, the pack's return and the pick clock
    /// are fixed here and never change.
    pub fn open_table(ctx: Context<OpenTable>, seat_price: u64, rtp_bps: u16, pick_slots: u64) -> Result<()> {
        require!(seat_price > 0, OxturnError::BadParams);
        require!((MIN_RTP_BPS..=MAX_RTP_BPS).contains(&rtp_bps), OxturnError::BadParams);
        require!((MIN_PICK_SLOTS..=MAX_PICK_SLOTS).contains(&pick_slots), OxturnError::BadParams);
        let house = &mut ctx.accounts.house;
        let table = &mut ctx.accounts.table;
        table.house = house.key();
        table.id = house.tables_created;
        table.status = status::OPEN;
        table.seat_price = seat_price;
        table.rtp_bps = rtp_bps;
        table.pick_slots = pick_slots;
        table.seats = [Pubkey::default(); SEATS];
        table.seats_taken = 0;
        table.order = [NONE; SEATS];
        table.cards = [Card::default(); CARDS];
        table.created_at = Clock::get()?.unix_timestamp;
        table.crank = Pubkey::default();
        table.bump = ctx.bumps.table;
        table.seal_bump = ctx.bumps.seal;
        let seal = &mut ctx.accounts.seal;
        seal.table = table.key();
        seal.bump = ctx.bumps.seal;
        house.tables_created = house.tables_created.checked_add(1).ok_or(OxturnError::Overflow)?;
        fund_permission_rent(&ctx.accounts.authority, &ctx.accounts.table.to_account_info(), &ctx.accounts.system_program)?;
        // The table also sponsors its referee crank inside the rollup.
        let (metas, data) = scheduled_referee(&ctx.accounts.table.key(), &ctx.accounts.seal.key());
        transfer_lamports(
            CpiContext::new(
                ctx.accounts.system_program.key(),
                LamportsTransfer { from: ctx.accounts.authority.to_account_info(), to: ctx.accounts.table.to_account_info() },
            ),
            crank_rent(&metas, &data),
        )
    }

    /// Hands the table and its seal to the private rollup.
    pub fn delegate_table(ctx: Context<DelegateTable>, id: u64) -> Result<()> {
        let house = ctx.accounts.house.key();
        let table_key = ctx.accounts.table.key();
        let validator = Some(ctx.accounts.validator.key());
        ctx.accounts.delegate_table(
            &ctx.accounts.payer,
            &[TABLE_SEED, house.as_ref(), &id.to_le_bytes()],
            DelegateConfig { validator, ..Default::default() },
        )?;
        ctx.accounts.delegate_seal(&ctx.accounts.payer, &[SEAL_SEED, table_key.as_ref()], DelegateConfig { validator, ..Default::default() })?;
        Ok(())
    }

    /// Rides along with a seat's private payment on Solana: names the table the
    /// money is for. Writes nothing; the seat itself is taken in the rollup.
    pub fn chip_in(ctx: Context<ChipIn>, table_id: u64, amount: u64) -> Result<()> {
        emit!(ChippedIn { house: ctx.accounts.house.key(), table_id, player: ctx.accounts.player.key(), amount });
        Ok(())
    }

    // ───────────────────────────── private rollup ─────────────────────────────

    /// Makes the stock ledger unreadable: no members, only the program sees it.
    pub fn pool_permission(ctx: Context<PoolPermission>) -> Result<()> {
        if permission_exists(&ctx.accounts.permission) {
            ctx.accounts.pool.private = true;
            return Ok(());
        }
        let house = ctx.accounts.pool.house;
        let bump = [ctx.accounts.pool.bump];
        let seeds: &[&[u8]] = &[POOL_SEED, house.as_ref(), &bump];
        CreateEphemeralPermissionCpi {
            payer: ctx.accounts.pool.to_account_info(),
            permissioned_account: ctx.accounts.pool.to_account_info(),
            permission: ctx.accounts.permission.to_account_info(),
            vault: ctx.accounts.ephemeral_vault.to_account_info(),
            magic_program: ctx.accounts.magic_program.to_account_info(),
            permission_program: ctx.accounts.permission_program.to_account_info(),
            args: EphemeralMembersArgs { is_private: true, members: vec![] },
        }
        .invoke_signed(&[seeds])?;
        ctx.accounts.pool.private = true;
        Ok(())
    }

    /// Locks the seal with no reader at all. Nobody, the House included, can see
    /// the pack before it is dealt or the slabs before they are picked.
    pub fn seal_permission(ctx: Context<SealPermission>) -> Result<()> {
        if permission_exists(&ctx.accounts.permission) {
            return Ok(());
        }
        let table = &ctx.accounts.table;
        let id_bytes = table.id.to_le_bytes();
        let table_bump = [table.bump];
        let table_seeds: &[&[u8]] = &[TABLE_SEED, table.house.as_ref(), &id_bytes, &table_bump];
        let table_key = table.key();
        let seal_bump = [table.seal_bump];
        let seal_seeds: &[&[u8]] = &[SEAL_SEED, table_key.as_ref(), &seal_bump];
        CreateEphemeralPermissionCpi {
            payer: ctx.accounts.table.to_account_info(),
            permissioned_account: ctx.accounts.seal.to_account_info(),
            permission: ctx.accounts.permission.to_account_info(),
            vault: ctx.accounts.ephemeral_vault.to_account_info(),
            magic_program: ctx.accounts.magic_program.to_account_info(),
            permission_program: ctx.accounts.permission_program.to_account_info(),
            args: EphemeralMembersArgs { is_private: true, members: vec![] },
        }
        .invoke_signed(&[table_seeds, seal_seeds])?;
        Ok(())
    }

    /// Takes a seat: the seat price moves from the player's private balance into
    /// the table. The eighth seat asks the VRF oracle, inside the enclave, for
    /// the seed that rips the pack.
    pub fn take_seat(ctx: Context<TakeSeat>, client_seed: u8) -> Result<()> {
        require!(permission_exists(&ctx.accounts.seal_permission), OxturnError::NotSealed);
        let player = ctx.accounts.player.key();
        {
            let table = &ctx.accounts.table;
            require!(table.status == status::OPEN, OxturnError::WrongStatus);
            require!((table.seats_taken as usize) < SEATS, OxturnError::TableFull);
            require!(table.seat_of(&player).is_none(), OxturnError::AlreadySeated);
        }
        let price = ctx.accounts.table.seat_price;
        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.key(),
                SplTransfer {
                    from: ctx.accounts.player_usdc.to_account_info(),
                    to: ctx.accounts.table_usdc.to_account_info(),
                    authority: ctx.accounts.player.to_account_info(),
                },
            ),
            price,
        )?;
        let table_key = ctx.accounts.table.key();
        let table = &mut ctx.accounts.table;
        let seat = table.seats_taken;
        table.seats[seat as usize] = player;
        table.seats_taken += 1;
        emit!(SeatTaken { table: table_key, id: table.id, seat, player });
        if table.seats_taken as usize == SEATS {
            let ix = create_request_randomness_ix_const(
                RequestRandomnessParams {
                    payer: ctx.accounts.player.key(),
                    oracle_queue: ctx.accounts.oracle_queue.key(),
                    callback_program_id: crate::ID,
                    callback_discriminator: instruction::OnRip::DISCRIMINATOR.to_vec(),
                    caller_seed: [client_seed; 32],
                    accounts_metas: Some(vec![
                        SerializableAccountMeta { pubkey: table_key, is_signer: false, is_writable: true },
                        SerializableAccountMeta { pubkey: ctx.accounts.seal.key(), is_signer: false, is_writable: true },
                    ]),
                    ..Default::default()
                },
                PROGRAM_IDENTITY,
            );
            ctx.accounts.table.status = status::RIPPING;
            // Until the deal, the clock times how long the table has waited for it.
            ctx.accounts.table.clock_start = Clock::get()?.slot;
            ctx.accounts.invoke_signed_vrf(&ctx.accounts.player.to_account_info(), &ix)?;
        }
        Ok(())
    }

    /// Leaves a table that hasn't filled; the seat price goes back.
    pub fn leave_seat(ctx: Context<LeaveSeat>) -> Result<()> {
        let player = ctx.accounts.player.key();
        let seat = {
            let table = &ctx.accounts.table;
            require!(table.status == status::OPEN, OxturnError::WrongStatus);
            table.seat_of(&player).ok_or(OxturnError::NotSeated)?
        };
        refund(&ctx.accounts.table, &ctx.accounts.table_usdc, &ctx.accounts.player_usdc, &ctx.accounts.token_program)?;
        let table = &mut ctx.accounts.table;
        let n = table.seats_taken as usize;
        for i in seat as usize..n - 1 {
            table.seats[i] = table.seats[i + 1];
        }
        table.seats[n - 1] = Pubkey::default();
        table.seats_taken -= 1;
        Ok(())
    }

    /// VRF callback: the seed goes into the seal, never the public table.
    pub fn on_rip(ctx: Context<OnRip>, randomness: [u8; 32]) -> Result<()> {
        if ctx.accounts.table.status != status::RIPPING || ctx.accounts.seal.seeded {
            msg!("late or duplicate seed ignored");
            return Ok(());
        }
        let seal = &mut ctx.accounts.seal;
        seal.seed = randomness;
        seal.salt = rng::derive(&randomness, b"salt");
        seal.seeded = true;
        ctx.accounts.table.status = status::SHUFFLED;
        Ok(())
    }

    /// Deals the pack from the seed at live prices and starts the first pick.
    /// The cards come out of the House's stock as reservations; the seat money
    /// goes to the House. Permissionless.
    /// remaining_accounts: feed × SLOTS, pool token account × SLOTS (catalogue order).
    pub fn deal<'info>(ctx: Context<'info, Deal<'info>>) -> Result<()> {
        require!(ctx.accounts.table.status == status::SHUFFLED, OxturnError::WrongStatus);
        require!(ctx.accounts.pool.private, OxturnError::NotSealed);
        let rem = ctx.remaining_accounts;
        require!(rem.len() == SLOTS * 2, OxturnError::BadAccounts);
        let house_key = ctx.accounts.house.key();
        let house = &ctx.accounts.house;
        let prices = read_prices(house, &rem[..SLOTS])?;

        let mut infos = [pack::SlotInfo::default(); SLOTS];
        for i in 0..SLOTS {
            let e = house.catalogue[i];
            infos[i] = pack::SlotInfo { decimals: e.decimals, expo: e.expo, kind: e.kind, price_raw: prices[i], active: e.active };
        }
        let table_key = ctx.accounts.table.key();
        let seat_total = ctx.accounts.table.seat_price.checked_mul(SEATS as u64).ok_or(OxturnError::Overflow)?;
        // Seats are paid in USDC (6 decimals): one base unit is one micro-dollar.
        let pack_target = u64::try_from((seat_total as u128) * (ctx.accounts.table.rtp_bps as u128) / 10_000).map_err(|_| OxturnError::Overflow)?;
        let seed = ctx.accounts.seal.seed;
        let dealt = pack::deal(&seed, pack_target, &infos).map_err(|_| OxturnError::NoTokenFits)?;

        // The House must hold what it deals, net of what other tables reserved.
        let pool_key = ctx.accounts.pool.key();
        let mut need = [0u64; SLOTS];
        for c in dealt.cards.iter() {
            need[c.slot as usize] = need[c.slot as usize].checked_add(c.amount).ok_or(OxturnError::Overflow)?;
        }
        for i in 0..SLOTS {
            if need[i] == 0 {
                continue;
            }
            let balance = pool_balance(&rem[SLOTS + i], &pool_key, &house.catalogue[i].mint)?;
            let free = balance.saturating_sub(ctx.accounts.pool.reserved[i]);
            require!(free >= need[i], OxturnError::PoolTooSmall);
        }
        let pool = &mut ctx.accounts.pool;
        for i in 0..SLOTS {
            pool.reserved[i] = pool.reserved[i].checked_add(need[i]).ok_or(OxturnError::Overflow)?;
        }

        let mut sealed_cards = [commitment::SealedCard::default(); CARDS];
        let seal = &mut ctx.accounts.seal;
        for (p, c) in dealt.cards.iter().enumerate() {
            seal.cards[p] = SealCard { slot: c.slot, tier: c.tier, amount: c.amount, value: c.value };
            sealed_cards[p] = commitment::SealedCard { mint: house.catalogue[c.slot as usize].mint, amount: c.amount, tier: c.tier, sealed: c.sealed };
        }
        let salt = seal.salt;

        // The seat money pays the House for the pack.
        let id_bytes = ctx.accounts.table.id.to_le_bytes();
        let table_bump = [ctx.accounts.table.bump];
        let table_seeds: &[&[u8]] = &[TABLE_SEED, house_key.as_ref(), &id_bytes, &table_bump];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                SplTransfer {
                    from: ctx.accounts.table_usdc.to_account_info(),
                    to: ctx.accounts.house_usdc.to_account_info(),
                    authority: ctx.accounts.table.to_account_info(),
                },
                &[table_seeds],
            ),
            seat_total,
        )?;

        let slot = Clock::get()?.slot;
        let table = &mut ctx.accounts.table;
        let mut pack_value = 0u64;
        let mut slabs_value = 0u64;
        for (p, c) in dealt.cards.iter().enumerate() {
            pack_value = pack_value.checked_add(c.value).ok_or(OxturnError::Overflow)?;
            table.cards[p] = if c.sealed {
                slabs_value = slabs_value.checked_add(c.value).ok_or(OxturnError::Overflow)?;
                Card { sealed: true, ..Card::default() }
            } else {
                Card { slot: c.slot, tier: c.tier, sealed: false, revealed: true, amount: c.amount, value: c.value, ..Card::default() }
            };
        }
        table.order = dealt.order;
        table.pack_value = pack_value;
        table.slabs_value = slabs_value;
        table.deal_prices = prices;
        table.deal_slot = slot;
        table.commitment = commitment::commitment(&table_key, &salt, &dealt.order, &sealed_cards);
        table.status = status::DRAFTING;
        table.picks_made = 0;
        table.clock_start = slot;
        table.deadline = slot + table.pick_slots;
        emit!(Dealt { table: table_key, id: table.id, pack_value, slabs_value, commitment: table.commitment });
        Ok(())
    }

    /// Posts the dealt table, commitment included, to Solana before the draft
    /// gets far. Permissionless.
    pub fn post_seal(ctx: Context<PostSeal>) -> Result<()> {
        require!(ctx.accounts.table.status == status::DRAFTING, OxturnError::WrongStatus);
        ctx.accounts.table.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit(&[ctx.accounts.table.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }

    /// Arms the table's referee: a MagicBlock Hydra crank that wakes every
    /// `REFEREE_INTERVAL_SLOTS` blocks inside the rollup and makes the pick for
    /// any seat whose clock has run out. Permissionless, once per table.
    pub fn arm_referee(ctx: Context<ArmReferee>) -> Result<()> {
        let t = &ctx.accounts.table;
        require!(t.status == status::DRAFTING, OxturnError::WrongStatus);
        require!(t.crank == Pubkey::default(), OxturnError::WrongStatus);
        let table_key = t.key();
        let seed = [0u8; 32];
        let (expected, _) = find_ephemeral_crank_pda(&table_key.to_bytes(), &seed);
        require_keys_eq!(ctx.accounts.crank.key(), Pubkey::new_from_array(expected.to_bytes()), OxturnError::BadAccounts);
        let (metas, data) = scheduled_referee(&table_key, &ctx.accounts.seal.key());
        let id_bytes = t.id.to_le_bytes();
        let bump = [t.bump];
        let house = t.house;
        let seeds: &[&[u8]] = &[TABLE_SEED, house.as_ref(), &id_bytes, &bump];
        hydra_cpi::create(
            &ctx.accounts.table.to_account_info(),
            &ctx.accounts.crank.to_account_info(),
            &ctx.accounts.vault.to_account_info(),
            &ctx.accounts.magic_program.to_account_info(),
            &CreateArgs {
                seed,
                authority: table_key.to_bytes(),
                start_slot: Clock::get()?.slot + REFEREE_INTERVAL_SLOTS,
                interval_slots: REFEREE_INTERVAL_SLOTS,
                remaining: referee_ticks(t.pick_slots),
                priority_tip: 0,
                cu_limit: 0,
                scheduled: &[ScheduledIx { program_id: crate::ID.to_bytes(), metas: &metas, data: &data }],
            },
            &[seeds],
        )?;
        ctx.accounts.table.crank = ctx.accounts.crank.key();
        Ok(())
    }

    /// Run by the table's Hydra crank only. When the seat on the clock has run
    /// out of time, it picks for them; otherwise it does nothing.
    pub fn referee(ctx: Context<Referee>) -> Result<()> {
        require_hydra_crank(&ctx.accounts.instructions_sysvar.to_account_info(), &ctx.accounts.table.crank, 0)?;
        let slot = Clock::get()?.slot;
        let table_key = ctx.accounts.table.key();
        // Every slab picked before this slot opens, so no server has to.
        if slot > ctx.accounts.table.clock_start {
            for i in 0..CARDS {
                let c = ctx.accounts.table.cards[i];
                if c.picked_by != NONE && c.sealed && !c.revealed {
                    open_card(&mut ctx.accounts.table, &ctx.accounts.seal, table_key, i);
                }
            }
        }
        {
            let t = &ctx.accounts.table;
            if t.status != status::DRAFTING || slot <= t.deadline {
                return Ok(());
            }
        }
        let choice = auto_choice_of(&ctx.accounts.table)?;
        take_card(&mut ctx.accounts.table, table_key, choice, slot, true)
    }

    /// The seat on the clock takes a card. A slab stays sealed until a later
    /// slot: see `open_slab`.
    pub fn pick(ctx: Context<Pick>, card: u8) -> Result<()> {
        let slot = Clock::get()?.slot;
        let who = ctx.accounts.player.key();
        {
            let t = &ctx.accounts.table;
            require!(t.status == status::DRAFTING, OxturnError::WrongStatus);
            let seat = pack::seat_for_pick(&t.order, t.picks_made as usize);
            require_keys_eq!(t.seats[seat as usize], who, OxturnError::NotYourPick);
        }
        let table_key = ctx.accounts.table.key();
        take_card(&mut ctx.accounts.table, table_key, card as usize, slot, false)
    }

    /// Opens a picked slab: its contents move from the seal to the table.
    /// Permissionless, but never in the slot of a pick: whoever picks a slab
    /// cannot see what it holds inside the transaction that picked it, so they
    /// cannot keep the pick only if they like it. Opening an open slab is a
    /// no-op.
    pub fn open_slab(ctx: Context<OpenSlab>, card: u8) -> Result<()> {
        let i = card as usize;
        require!(i < CARDS, OxturnError::BadCard);
        let c = ctx.accounts.table.cards[i];
        require!(c.picked_by != NONE, OxturnError::NotPicked);
        require!(c.sealed, OxturnError::BadCard);
        if c.revealed {
            return Ok(());
        }
        require!(Clock::get()?.slot > ctx.accounts.table.clock_start, OxturnError::RevealTooSoon);
        let table_key = ctx.accounts.table.key();
        open_card(&mut ctx.accounts.table, &ctx.accounts.seal, table_key, i);
        Ok(())
    }

    /// Liveness fallback: when the clock has run out (and, if the referee crank
    /// is armed, a further grace period has passed), anyone can make the pick
    /// for the seat: the best face-up card, or a slab if none is left.
    pub fn auto_pick(ctx: Context<AutoPick>) -> Result<()> {
        let slot = Clock::get()?.slot;
        let choice = {
            let t = &ctx.accounts.table;
            require!(t.status == status::DRAFTING, OxturnError::WrongStatus);
            let grace = if t.crank == Pubkey::default() { 0 } else { FALLBACK_GRACE_SLOTS };
            require!(slot > t.deadline + grace, OxturnError::ClockRunning);
            auto_choice_of(t)?
        };
        let table_key = ctx.accounts.table.key();
        take_card(&mut ctx.accounts.table, table_key, choice, slot, true)
    }

    /// Moves a picked card's tokens from the House stock to the seat that took
    /// it. Permissionless.
    pub fn deliver(ctx: Context<Deliver>, card: u8) -> Result<()> {
        let i = card as usize;
        require!(i < CARDS, OxturnError::BadCard);
        let (slot_i, amount, owner) = {
            let t = &ctx.accounts.table;
            let c = t.cards[i];
            require!(c.picked_by != NONE, OxturnError::NotPicked);
            require!(!c.delivered, OxturnError::AlreadyDelivered);
            require!(!(c.sealed && !c.revealed), OxturnError::SlabNotOpen);
            (c.slot as usize, c.amount, t.seats[c.picked_by as usize])
        };
        let mint = ctx.accounts.house.catalogue[slot_i].mint;
        let pool_key = ctx.accounts.pool.key();
        require_keys_eq!(ctx.accounts.pool_ata.owner, pool_key, OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.pool_ata.mint, mint, OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.player_ata.owner, owner, OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.player_ata.mint, mint, OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.pool_ata.key(), get_associated_token_address(&pool_key, &mint), OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.player_ata.key(), get_associated_token_address(&owner, &mint), OxturnError::BadAccounts);
        let house_key = ctx.accounts.house.key();
        let pool_bump = [ctx.accounts.pool.bump];
        let pool_seeds: &[&[u8]] = &[POOL_SEED, house_key.as_ref(), &pool_bump];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                SplTransfer {
                    from: ctx.accounts.pool_ata.to_account_info(),
                    to: ctx.accounts.player_ata.to_account_info(),
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[pool_seeds],
            ),
            amount,
        )?;
        let pool = &mut ctx.accounts.pool;
        pool.reserved[slot_i] = pool.reserved[slot_i].saturating_sub(amount);
        let table = &mut ctx.accounts.table;
        table.cards[i].delivered = true;
        table.delivered += 1;
        Ok(())
    }

    /// Opens the seal for everyone (seed and salt), then commits the finished
    /// night to Solana and hands the table back for good. Permissionless.
    pub fn close_night(ctx: Context<CloseNight>) -> Result<()> {
        {
            let t = &ctx.accounts.table;
            require!(t.status == status::DRAFTED, OxturnError::WrongStatus);
            require!(t.delivered as usize == CARDS, OxturnError::NotDelivered);
        }
        let seal = &ctx.accounts.seal;
        let table_key = ctx.accounts.table.key();
        let table = &mut ctx.accounts.table;
        table.seed = seal.seed;
        table.salt = seal.salt;
        table.status = status::CLOSED;
        table.closed_slot = Clock::get()?.slot;
        emit!(Closed { table: table_key, id: table.id, seed: table.seed, salt: table.salt });
        ctx.accounts.table.exit(&crate::ID)?;
        MagicIntentBundleBuilder::new(
            ctx.accounts.payer.to_account_info(),
            ctx.accounts.magic_context.to_account_info(),
            ctx.accounts.magic_program.to_account_info(),
        )
        .commit_and_undelegate(&[ctx.accounts.table.to_account_info()])
        .build_and_invoke()?;
        Ok(())
    }

    /// The House takes unreserved stock back out of the pool. Reserved stock
    /// (cards dealt but not yet delivered) can never leave.
    pub fn withdraw_stock(ctx: Context<WithdrawStock>, slot: u8, amount: u64) -> Result<()> {
        let i = slot as usize;
        require!(i < SLOTS, OxturnError::BadCard);
        let mint = ctx.accounts.house.catalogue[i].mint;
        let pool_key = ctx.accounts.pool.key();
        require_keys_eq!(ctx.accounts.pool_ata.owner, pool_key, OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.pool_ata.mint, mint, OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.authority_ata.owner, ctx.accounts.authority.key(), OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.authority_ata.mint, mint, OxturnError::BadAccounts);
        require_keys_eq!(ctx.accounts.pool_ata.key(), get_associated_token_address(&pool_key, &mint), OxturnError::BadAccounts);
        let free = ctx.accounts.pool_ata.amount.saturating_sub(ctx.accounts.pool.reserved[i]);
        require!(amount <= free, OxturnError::PoolTooSmall);
        let house_key = ctx.accounts.house.key();
        let bump = [ctx.accounts.pool.bump];
        let seeds: &[&[u8]] = &[POOL_SEED, house_key.as_ref(), &bump];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.key(),
                SplTransfer {
                    from: ctx.accounts.pool_ata.to_account_info(),
                    to: ctx.accounts.authority_ata.to_account_info(),
                    authority: ctx.accounts.pool.to_account_info(),
                },
                &[seeds],
            ),
            amount,
        )
    }

    /// Refunds every seat of a table that never filled: the House can do it any
    /// time, anyone else after the table has waited `CANCEL_AFTER_SECS`.
    /// remaining_accounts: each seated player's USDC account, in seat order.
    pub fn cancel_table<'info>(ctx: Context<'info, CancelTable<'info>>) -> Result<()> {
        let t = &ctx.accounts.table;
        require!(t.status == status::OPEN, OxturnError::WrongStatus);
        let is_house = ctx.accounts.payer.key() == ctx.accounts.house.authority;
        require!(is_house || Clock::get()?.unix_timestamp >= t.created_at + CANCEL_AFTER_SECS, OxturnError::TooEarly);
        refund_seats(&ctx.accounts.table, &ctx.accounts.table_usdc, &ctx.accounts.token_program, ctx.remaining_accounts, ctx.accounts.house.usdc_mint)?;
        ctx.accounts.table.status = status::CANCELLED;
        Ok(())
    }

    /// Refunds every seat of a table that filled but was never dealt (the seed
    /// never came, or the deal kept failing) once it has waited `STUCK_SLOTS`
    /// rollup blocks since the eighth seat. Permissionless.
    /// remaining_accounts: each seated player's USDC account, in seat order.
    pub fn refund_stuck<'info>(ctx: Context<'info, RefundStuck<'info>>) -> Result<()> {
        let t = &ctx.accounts.table;
        require!(t.status == status::RIPPING || t.status == status::SHUFFLED, OxturnError::WrongStatus);
        require!(Clock::get()?.slot > t.clock_start + STUCK_SLOTS, OxturnError::TooEarly);
        refund_seats(&ctx.accounts.table, &ctx.accounts.table_usdc, &ctx.accounts.token_program, ctx.remaining_accounts, ctx.accounts.house.usdc_mint)?;
        ctx.accounts.table.status = status::CANCELLED;
        Ok(())
    }

    /// The delegation program hands an account back to Solana and calls this
    /// to re-create it at its PDA with the committed data.
    pub fn process_undelegation(ctx: Context<InitializeAfterUndelegation>, account_seeds: Vec<Vec<u8>>) -> Result<()> {
        let buffer = &ctx.accounts.buffer;
        if !buffer.is_signer {
            return Err(ProgramError::MissingRequiredSignature.into());
        }
        if *buffer.owner != ephemeral_rollups_sdk::id() {
            return Err(ProgramError::InvalidAccountOwner.into());
        }
        let seeds: Vec<&[u8]> = account_seeds.iter().map(|s| s.as_slice()).collect();
        // The seeds must name the account being re-created.
        let (expected, _) = Pubkey::find_program_address(&seeds, &crate::ID);
        if expected != ctx.accounts.base_account.key() {
            return Err(ProgramError::InvalidSeeds.into());
        }
        undelegate_account(
            &ctx.accounts.base_account,
            &crate::ID,
            &ctx.accounts.buffer,
            &ctx.accounts.payer,
            &ctx.accounts.system_program,
            account_seeds,
        )?;
        Ok(())
    }
}

// ───────────────────────────── helpers ─────────────────────────────

/// The referee's one scheduled instruction: `referee(table, seal, instructions)`.
fn scheduled_referee(table: &Pubkey, seal: &Pubkey) -> ([SchedMeta; 3], Vec<u8>) {
    (
        [SchedMeta::writable(table.to_bytes()), SchedMeta::readonly(seal.to_bytes()), SchedMeta::readonly(INSTRUCTIONS_ID.to_bytes())],
        anchor_lang::InstructionData::data(&crate::instruction::Referee {}),
    )
}

fn crank_rent(metas: &[SchedMeta], data: &[u8]) -> u64 {
    ephemeral_rent(crank_account_size(region_len_for(metas.len(), data.len())) as u32)
}

fn auto_choice_of(t: &Table) -> Result<usize> {
    let view: [(bool, bool, u64); CARDS] = core::array::from_fn(|i| {
        let c = t.cards[i];
        (c.picked_by != NONE, c.sealed && !c.revealed, c.value)
    });
    Ok(pack::auto_choice(&view).ok_or(OxturnError::BadCard)?)
}

/// Records a pick and moves the clock on. A slab stays sealed: its contents
/// reach the table only in a later slot (`open_card`), so the pick is final
/// before anyone, the picker included, can see what it holds.
fn take_card(table: &mut Account<Table>, table_key: Pubkey, i: usize, slot: u64, auto: bool) -> Result<()> {
    require!(i < CARDS, OxturnError::BadCard);
    require!(table.cards[i].picked_by == NONE, OxturnError::CardTaken);
    let k = table.picks_made as usize;
    let seat = pack::seat_for_pick(&table.order, k);
    let c = &mut table.cards[i];
    c.picked_by = seat;
    c.pick_no = k as u8;
    let picked = *c;
    table.picks_made += 1;
    if auto {
        table.auto_picks += 1;
    }
    // The slot of the latest pick: no slab opens in it.
    table.clock_start = slot;
    if table.picks_made as usize == CARDS {
        table.status = status::DRAFTED;
    } else {
        table.deadline = slot + table.pick_slots;
    }
    emit!(Picked {
        table: table_key,
        id: table.id,
        pick_no: k as u8,
        seat,
        card: i as u8,
        slot: picked.slot,
        tier: picked.tier,
        amount: picked.amount,
        value: picked.value,
        was_sealed: picked.sealed,
        auto,
    });
    Ok(())
}

/// Moves a picked slab's contents from the seal to the table.
fn open_card(table: &mut Account<Table>, seal: &Account<Seal>, table_key: Pubkey, i: usize) {
    let s = seal.cards[i];
    let c = &mut table.cards[i];
    c.slot = s.slot;
    c.tier = s.tier;
    c.amount = s.amount;
    c.value = s.value;
    c.revealed = true;
    emit!(SlabOpened { table: table_key, id: table.id, card: i as u8, slot: s.slot, tier: s.tier, amount: s.amount, value: s.value });
}

/// How many times the referee runs: once per interval across a draft of
/// full-length picks, plus spares.
fn referee_ticks(pick_slots: u64) -> u64 {
    CARDS as u64 * pick_slots / REFEREE_INTERVAL_SLOTS + REFEREE_SPARE_TICKS
}

/// The table's own USDC account: the canonical associated token account.
fn is_table_usdc(table_usdc: &Account<TokenAccount>, table: &Pubkey, usdc: &Pubkey) -> bool {
    table_usdc.owner == *table && table_usdc.mint == *usdc && table_usdc.key() == get_associated_token_address(table, usdc)
}

/// Pays every seat its price back, from the table's USDC account to each
/// player's own USDC account (`seat_accounts`, in seat order).
fn refund_seats<'info>(
    table: &Account<'info, Table>,
    table_usdc: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
    seat_accounts: &'info [AccountInfo<'info>],
    usdc: Pubkey,
) -> Result<()> {
    let n = table.seats_taken as usize;
    require!(seat_accounts.len() == n, OxturnError::BadAccounts);
    let id_bytes = table.id.to_le_bytes();
    let bump = [table.bump];
    let seeds: &[&[u8]] = &[TABLE_SEED, table.house.as_ref(), &id_bytes, &bump];
    for (i, info) in seat_accounts.iter().enumerate() {
        let acc = Account::<TokenAccount>::try_from(info)?;
        require_keys_eq!(acc.owner, table.seats[i], OxturnError::BadAccounts);
        require_keys_eq!(acc.mint, usdc, OxturnError::BadAccounts);
        require_keys_eq!(info.key(), get_associated_token_address(&table.seats[i], &usdc), OxturnError::BadAccounts);
        token::transfer(
            CpiContext::new_with_signer(
                token_program.key(),
                SplTransfer { from: table_usdc.to_account_info(), to: info.clone(), authority: table.to_account_info() },
                &[seeds],
            ),
            table.seat_price,
        )?;
    }
    Ok(())
}

fn refund<'info>(
    table: &Account<'info, Table>,
    table_usdc: &Account<'info, TokenAccount>,
    player_usdc: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
) -> Result<()> {
    let id_bytes = table.id.to_le_bytes();
    let bump = [table.bump];
    let seeds: &[&[u8]] = &[TABLE_SEED, table.house.as_ref(), &id_bytes, &bump];
    token::transfer(
        CpiContext::new_with_signer(
            token_program.key(),
            SplTransfer { from: table_usdc.to_account_info(), to: player_usdc.to_account_info(), authority: table.to_account_info() },
            &[seeds],
        ),
        table.seat_price,
    )
}

/// A permission counts only if the permission program owns an initialized
/// account at its address; lamports alone can be sent there by anyone.
fn permission_exists(info: &AccountInfo) -> bool {
    *info.owner == PERMISSION_PROGRAM_ID && !info.data_is_empty()
}

fn check_catalogue(catalogue: &[CatalogueEntry; SLOTS]) -> Result<()> {
    for (i, e) in catalogue.iter().enumerate() {
        if e.mint == Pubkey::default() {
            require!(!e.active, OxturnError::BadCatalogue);
            continue;
        }
        require!(e.feed != Pubkey::default(), OxturnError::BadCatalogue);
        require!(e.decimals <= 12 && e.expo <= 18, OxturnError::BadCatalogue);
        // One slot per token: stock and reservations are kept per slot.
        require!(catalogue[..i].iter().all(|o| o.mint != e.mint), OxturnError::BadCatalogue);
    }
    Ok(())
}

/// An account pays for a permission inside the rollup, so it carries that rent
/// with it when it is delegated.
fn fund_permission_rent<'info>(payer: &Signer<'info>, target: &AccountInfo<'info>, system_program: &Program<'info, System>) -> Result<()> {
    let lamports = ephemeral_rollups_sdk::ephemeral_accounts::rent(EphemeralPermission::size_of(2) as u32);
    transfer_lamports(CpiContext::new(system_program.key(), LamportsTransfer { from: payer.to_account_info(), to: target.clone() }), lamports)
}

/// Balance of the pool's token account for `mint`: the canonical associated
/// token account, which counts as zero while it doesn't exist.
fn pool_balance<'a>(info: &'a AccountInfo<'a>, pool: &Pubkey, mint: &Pubkey) -> Result<u64> {
    require_keys_eq!(info.key(), get_associated_token_address(pool, mint), OxturnError::BadAccounts);
    if info.data_is_empty() || *info.owner != TOKEN_PROGRAM_ID {
        return Ok(0);
    }
    let acc = Account::<TokenAccount>::try_from(info)?;
    require_keys_eq!(acc.owner, *pool, OxturnError::BadAccounts);
    require_keys_eq!(acc.mint, *mint, OxturnError::BadAccounts);
    Ok(acc.amount)
}

/// Validated raw prices for every active catalogue slot (0 for inactive ones).
fn read_prices(house: &House, feeds: &[AccountInfo]) -> Result<[u64; SLOTS]> {
    require!(feeds.len() == SLOTS, OxturnError::BadAccounts);
    let now = Clock::get()?.unix_timestamp;
    let mut out = [0u64; SLOTS];
    for i in 0..SLOTS {
        let e = house.catalogue[i];
        if !e.active {
            continue;
        }
        let f = &feeds[i];
        require_keys_eq!(f.key(), e.feed, OxturnError::OracleWrongFeed);
        let data = f.try_borrow_data()?;
        let p = oracle::parse_price(f.owner, f.key, &data, now, ORACLE_MAX_AGE_SECS).map_err(|e| match e {
            oracle::OracleFault::WrongFeed => OxturnError::OracleWrongFeed,
            oracle::OracleFault::Unverified => OxturnError::OracleUnverified,
            oracle::OracleFault::Stale => OxturnError::OracleStale,
            oracle::OracleFault::BadValue => OxturnError::OracleBadValue,
        })?;
        out[i] = p.raw;
    }
    Ok(out)
}

// ───────────────────────────── events ─────────────────────────────

#[event]
pub struct ChippedIn {
    pub house: Pubkey,
    pub table_id: u64,
    pub player: Pubkey,
    pub amount: u64,
}

#[event]
pub struct SeatTaken {
    pub table: Pubkey,
    pub id: u64,
    pub seat: u8,
    pub player: Pubkey,
}

#[event]
pub struct Dealt {
    pub table: Pubkey,
    pub id: u64,
    pub pack_value: u64,
    pub slabs_value: u64,
    pub commitment: [u8; 32],
}

#[event]
pub struct Picked {
    pub table: Pubkey,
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

#[event]
pub struct SlabOpened {
    pub table: Pubkey,
    pub id: u64,
    pub card: u8,
    pub slot: u8,
    pub tier: u8,
    pub amount: u64,
    pub value: u64,
}

#[event]
pub struct Closed {
    pub table: Pubkey,
    pub id: u64,
    pub seed: [u8; 32],
    pub salt: [u8; 32],
}

// ───────────────────────────── accounts ─────────────────────────────

#[derive(Accounts)]
pub struct InitHouse<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(init, payer = authority, space = 8 + House::INIT_SPACE, seeds = [HOUSE_SEED, authority.key().as_ref()], bump)]
    pub house: Box<Account<'info, House>>,
    #[account(init, payer = authority, space = 8 + Pool::INIT_SPACE, seeds = [POOL_SEED, house.key().as_ref()], bump)]
    pub pool: Box<Account<'info, Pool>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetCatalogue<'info> {
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ OxturnError::NotHouseAuthority)]
    pub house: Box<Account<'info, House>>,
}

#[delegate]
#[derive(Accounts)]
pub struct DelegatePool<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(has_one = authority @ OxturnError::NotHouseAuthority)]
    pub house: Box<Account<'info, House>>,
    /// CHECK: the pool PDA; delegated as-is.
    #[account(mut, del, seeds = [POOL_SEED, house.key().as_ref()], bump)]
    pub pool: UncheckedAccount<'info>,
    /// CHECK: must be the House's private-rollup validator.
    #[account(address = house.validator @ OxturnError::WrongValidator)]
    pub validator: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct OpenTable<'info> {
    #[account(mut)]
    pub authority: Signer<'info>,
    #[account(mut, has_one = authority @ OxturnError::NotHouseAuthority)]
    pub house: Box<Account<'info, House>>,
    #[account(
        init,
        payer = authority,
        space = 8 + Table::INIT_SPACE,
        seeds = [TABLE_SEED, house.key().as_ref(), &house.tables_created.to_le_bytes()],
        bump
    )]
    pub table: Box<Account<'info, Table>>,
    #[account(init, payer = authority, space = 8 + Seal::INIT_SPACE, seeds = [SEAL_SEED, table.key().as_ref()], bump)]
    pub seal: Box<Account<'info, Seal>>,
    pub system_program: Program<'info, System>,
}

#[delegate]
#[derive(Accounts)]
#[instruction(id: u64)]
pub struct DelegateTable<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    pub house: Box<Account<'info, House>>,
    /// CHECK: the table PDA; delegated as-is.
    #[account(mut, del, seeds = [TABLE_SEED, house.key().as_ref(), &id.to_le_bytes()], bump)]
    pub table: UncheckedAccount<'info>,
    /// CHECK: the table's seal PDA; delegated as-is.
    #[account(mut, del, seeds = [SEAL_SEED, table.key().as_ref()], bump)]
    pub seal: UncheckedAccount<'info>,
    /// CHECK: must be the House's private-rollup validator, where the seal stays private.
    #[account(address = house.validator @ OxturnError::WrongValidator)]
    pub validator: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ChipIn<'info> {
    pub player: Signer<'info>,
    pub house: Box<Account<'info, House>>,
}

#[derive(Accounts)]
pub struct PoolPermission<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub pool: Box<Account<'info, Pool>>,
    /// CHECK: checked by the permission program.
    #[account(mut, seeds = [PERMISSION_SEED, pool.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub permission: UncheckedAccount<'info>,
    /// CHECK: fixed program id.
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    /// CHECK: fixed vault id.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: fixed program id.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct SealPermission<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
    /// CHECK: checked by the permission program.
    #[account(mut, seeds = [PERMISSION_SEED, seal.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub permission: UncheckedAccount<'info>,
    /// CHECK: fixed program id.
    #[account(address = PERMISSION_PROGRAM_ID)]
    pub permission_program: UncheckedAccount<'info>,
    /// CHECK: fixed vault id.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub ephemeral_vault: UncheckedAccount<'info>,
    /// CHECK: fixed program id.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
}

#[vrf]
#[derive(Accounts)]
pub struct TakeSeat<'info> {
    #[account(mut)]
    pub player: Signer<'info>,
    pub house: Box<Account<'info, House>>,
    #[account(mut, has_one = house @ OxturnError::BadAccounts)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
    /// CHECK: the seal's permission; must exist before money moves in.
    #[account(seeds = [PERMISSION_SEED, seal.key().as_ref()], bump, seeds::program = PERMISSION_PROGRAM_ID)]
    pub seal_permission: UncheckedAccount<'info>,
    #[account(mut, constraint = player_usdc.owner == player.key() && player_usdc.mint == house.usdc_mint @ OxturnError::BadAccounts)]
    pub player_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, constraint = is_table_usdc(&table_usdc, &table.key(), &house.usdc_mint) @ OxturnError::BadAccounts)]
    pub table_usdc: Box<Account<'info, TokenAccount>>,
    /// CHECK: the VRF oracle queue
    #[account(mut, constraint = oracle_queue.key() == mbvrf::consts::DEFAULT_EPHEMERAL_QUEUE @ OxturnError::BadAccounts)]
    pub oracle_queue: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct LeaveSeat<'info> {
    pub player: Signer<'info>,
    pub house: Box<Account<'info, House>>,
    #[account(mut, has_one = house @ OxturnError::BadAccounts)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, constraint = player_usdc.owner == player.key() && player_usdc.mint == house.usdc_mint @ OxturnError::BadAccounts)]
    pub player_usdc: Box<Account<'info, TokenAccount>>,
    #[account(mut, constraint = is_table_usdc(&table_usdc, &table.key(), &house.usdc_mint) @ OxturnError::BadAccounts)]
    pub table_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[vrf_callback]
#[derive(Accounts)]
pub struct OnRip<'info> {
    #[account(address = VRF_CALLBACK_IDENTITY)]
    pub vrf_program_identity: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
}

#[derive(Accounts)]
pub struct Deal<'info> {
    pub payer: Signer<'info>,
    pub house: Box<Account<'info, House>>,
    #[account(mut, has_one = house @ OxturnError::BadAccounts)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
    #[account(mut, seeds = [POOL_SEED, house.key().as_ref()], bump = house.pool_bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut, constraint = is_table_usdc(&table_usdc, &table.key(), &house.usdc_mint) @ OxturnError::BadAccounts)]
    pub table_usdc: Box<Account<'info, TokenAccount>>,
    #[account(
        mut,
        constraint = house_usdc.owner == house.authority
            && house_usdc.mint == house.usdc_mint
            && house_usdc.key() == get_associated_token_address(&house.authority, &house.usdc_mint)
            @ OxturnError::BadAccounts
    )]
    pub house_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[commit]
#[derive(Accounts)]
pub struct PostSeal<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
}

#[derive(Accounts)]
pub struct ArmReferee<'info> {
    pub payer: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
    /// CHECK: the Hydra crank PDA [b"crank", table, seed]; checked in the handler.
    #[account(mut)]
    pub crank: UncheckedAccount<'info>,
    /// CHECK: ephemeral rent vault.
    #[account(mut, address = EPHEMERAL_VAULT_ID)]
    pub vault: UncheckedAccount<'info>,
    /// CHECK: fixed program id.
    #[account(address = MAGIC_PROGRAM_ID)]
    pub magic_program: UncheckedAccount<'info>,
    /// CHECK: the Hydra ephemeral program, invoked by CPI.
    #[account(address = Pubkey::new_from_array(hydra_api::ephemeral::ID.to_bytes()))]
    pub hydra_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Referee<'info> {
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
    /// CHECK: the instructions sysvar, read to check the crank called us.
    #[account(address = INSTRUCTIONS_ID)]
    pub instructions_sysvar: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Pick<'info> {
    pub player: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
}

#[derive(Accounts)]
pub struct OpenSlab<'info> {
    pub payer: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
}

#[derive(Accounts)]
pub struct AutoPick<'info> {
    pub payer: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
}

#[derive(Accounts)]
pub struct Deliver<'info> {
    pub payer: Signer<'info>,
    pub house: Box<Account<'info, House>>,
    #[account(mut, has_one = house @ OxturnError::BadAccounts)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, seeds = [POOL_SEED, house.key().as_ref()], bump = house.pool_bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut)]
    pub pool_ata: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub player_ata: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[commit]
#[derive(Accounts)]
pub struct CloseNight<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut)]
    pub table: Box<Account<'info, Table>>,
    #[account(seeds = [SEAL_SEED, table.key().as_ref()], bump = table.seal_bump)]
    pub seal: Box<Account<'info, Seal>>,
}

#[derive(Accounts)]
pub struct WithdrawStock<'info> {
    pub authority: Signer<'info>,
    #[account(has_one = authority @ OxturnError::NotHouseAuthority)]
    pub house: Box<Account<'info, House>>,
    #[account(seeds = [POOL_SEED, house.key().as_ref()], bump = house.pool_bump)]
    pub pool: Box<Account<'info, Pool>>,
    #[account(mut)]
    pub pool_ata: Box<Account<'info, TokenAccount>>,
    #[account(mut)]
    pub authority_ata: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CancelTable<'info> {
    pub payer: Signer<'info>,
    pub house: Box<Account<'info, House>>,
    #[account(mut, has_one = house @ OxturnError::BadAccounts)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, constraint = is_table_usdc(&table_usdc, &table.key(), &house.usdc_mint) @ OxturnError::BadAccounts)]
    pub table_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct RefundStuck<'info> {
    pub payer: Signer<'info>,
    pub house: Box<Account<'info, House>>,
    #[account(mut, has_one = house @ OxturnError::BadAccounts)]
    pub table: Box<Account<'info, Table>>,
    #[account(mut, constraint = is_table_usdc(&table_usdc, &table.key(), &house.usdc_mint) @ OxturnError::BadAccounts)]
    pub table_usdc: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct InitializeAfterUndelegation<'info> {
    /// CHECK: the account being re-created; must match the seeds.
    #[account(mut)]
    pub base_account: UncheckedAccount<'info>,
    /// CHECK: the delegation program's canonical undelegation buffer.
    #[account(seeds = [b"undelegate-buffer", base_account.key().as_ref()], bump, seeds::program = ephemeral_rollups_sdk::id())]
    pub buffer: UncheckedAccount<'info>,
    /// CHECK: pays for the re-created account.
    #[account(mut)]
    pub payer: UncheckedAccount<'info>,
    /// CHECK: system program
    #[account(address = anchor_lang::system_program::ID)]
    pub system_program: UncheckedAccount<'info>,
}
