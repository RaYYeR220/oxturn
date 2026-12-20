//! The draft, inside the private rollup: deal, pick, referee, deliver, close.

use ephemeral_rollups_pinocchio::crank::hydra::{self, CreateArgs};
use hydra_api::instruction::{SchedMeta, ScheduledIx};
use hydra_api::state::{crank_account_size, region_len_for};
use pinocchio::{cpi::Signer, AccountView, Address};

use super::{ix, Args};
use crate::checks::{self, pda, program, signer, writable};
use crate::constants::ids::{EPHEMERAL_VAULT, HYDRA_EPHEMERAL, INSTRUCTIONS_SYSVAR, MAGIC_CONTEXT, MAGIC_PROGRAM, TOKEN_PROGRAM};
use crate::constants::*;
use crate::cpi::{now, schedule_commit, token_transfer};
use crate::error::{require, CheckError, OxturnError, Result};
use crate::events::{self, Picked};
use crate::state::{check, load, load_mut, status, Card, House, Pool, Seal, SealCard, Table};
use crate::{commitment, oracle, pack};

/// The referee's one scheduled instruction: `referee(table, seal, instructions)`.
fn scheduled_referee(table: &Address, seal: &Address) -> [SchedMeta; 3] {
    [SchedMeta::writable(table.to_bytes()), SchedMeta::readonly(seal.to_bytes()), SchedMeta::readonly(INSTRUCTIONS_SYSVAR.to_bytes())]
}

/// Rent, inside the rollup, of a table's referee crank.
pub(crate) const REFEREE_CRANK_RENT: u64 =
    ephemeral_rollups_pinocchio::ephemeral_accounts::rent(crank_account_size(region_len_for(3, ix::REFEREE.len())) as u32);

/// Deals the pack from the seed at live prices and starts the first pick.
/// The cards come out of the House's stock as reservations; the seat money
/// goes to the House. Permissionless.
/// Remaining accounts: feed × SLOTS, pool token account × SLOTS (catalogue order).
pub fn deal(accounts: &mut [AccountView]) -> Result {
    require!(accounts.len() >= 8, CheckError::AccountNotEnoughKeys);
    let (fixed, rem) = accounts.split_at_mut(8);
    accounts!(fixed, [payer, house, table, seal, pool, table_usdc, house_usdc, token_program]);
    signer(payer)?;
    check::<House>(house)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    check::<Pool>(pool)?;
    let table_tokens = checks::token_account(table_usdc)?;
    let house_tokens = checks::token_account(house_usdc)?;
    program(token_program, &TOKEN_PROGRAM)?;
    let house_key = *house.address();
    let table_key = *table.address();
    let pool_key = *pool.address();
    let h = load::<House>(house)?;
    writable(table)?;
    let (seal_bump, seat_price, rtp_bps, table_status, id, table_bump) = {
        let t = load::<Table>(table)?;
        require!(t.house == house_key, OxturnError::BadAccounts);
        (t.seal_bump, t.seat_price, t.rtp_bps, t.status, t.id, t.bump)
    };
    writable(seal)?;
    pda(seal, &[SEAL_SEED, table_key.as_ref()], seal_bump, &crate::ID)?;
    writable(pool)?;
    pda(pool, &[POOL_SEED, house_key.as_ref()], h.pool_bump, &crate::ID)?;
    writable(table_usdc)?;
    require!(
        table_tokens.owner == table_key && table_tokens.mint == h.usdc_mint && *table_usdc.address() == checks::ata(&table_key, &h.usdc_mint),
        OxturnError::BadAccounts
    );
    writable(house_usdc)?;
    require!(
        house_tokens.owner == h.authority && house_tokens.mint == h.usdc_mint && *house_usdc.address() == checks::ata(&h.authority, &h.usdc_mint),
        OxturnError::BadAccounts
    );

    require!(table_status == status::SHUFFLED, OxturnError::WrongStatus);
    require!(load::<Pool>(pool)?.private, OxturnError::NotSealed);
    require!(rem.len() == SLOTS * 2, OxturnError::BadAccounts);
    let clock = now()?;
    let prices = read_prices(&h, &rem[..SLOTS], clock.unix_timestamp)?;

    let mut infos = [pack::SlotInfo::default(); SLOTS];
    for (i, info) in infos.iter_mut().enumerate() {
        let e = h.catalogue[i];
        *info = pack::SlotInfo { decimals: e.decimals, expo: e.expo, kind: e.kind, price_raw: prices[i], active: e.active };
    }
    let seat_total = seat_price.checked_mul(SEATS as u64).ok_or(OxturnError::Overflow)?;
    // Seats are paid in USDC (6 decimals): one base unit is one micro-dollar.
    let pack_target = u64::try_from((seat_total as u128) * (rtp_bps as u128) / 10_000).map_err(|_| OxturnError::Overflow)?;
    let seed = load::<Seal>(seal)?.seed;
    let dealt = pack::deal(&seed, pack_target, &infos).map_err(|_| OxturnError::NoTokenFits)?;

    // The House must hold what it deals, net of what other tables reserved.
    let mut need = [0u64; SLOTS];
    for c in dealt.cards.iter() {
        need[c.slot as usize] = need[c.slot as usize].checked_add(c.amount).ok_or(OxturnError::Overflow)?;
    }
    {
        let mut p = load_mut::<Pool>(pool)?;
        let mut reserved = p.reserved;
        for i in 0..SLOTS {
            if need[i] == 0 {
                continue;
            }
            let balance = pool_balance(&rem[SLOTS + i], &pool_key, &h.catalogue[i].mint)?;
            let free = balance.saturating_sub(reserved[i]);
            require!(free >= need[i], OxturnError::PoolTooSmall);
        }
        for i in 0..SLOTS {
            reserved[i] = reserved[i].checked_add(need[i]).ok_or(OxturnError::Overflow)?;
        }
        p.reserved = reserved;
    }

    let salt = {
        let mut s = load_mut::<Seal>(seal)?;
        for (p, c) in dealt.cards.iter().enumerate() {
            s.cards[p] = SealCard { slot: c.slot, tier: c.tier, amount: c.amount, value: c.value };
        }
        s.salt
    };
    let sealed = seal_commitment(&table_key, &salt, &dealt, &h);
    drop(h);

    // The seat money pays the House for the pack.
    let id_le = id.to_le_bytes();
    let bump = [table_bump];
    let table_seeds = seeds!(TABLE_SEED, house_key.as_ref(), &id_le, &bump);
    token_transfer(table_usdc, house_usdc, table, seat_total, &[Signer::from(&table_seeds)])?;

    let mut t = load_mut::<Table>(table)?;
    let mut pack_value = 0u64;
    let mut slabs_value = 0u64;
    for (p, c) in dealt.cards.iter().enumerate() {
        pack_value = pack_value.checked_add(c.value).ok_or(OxturnError::Overflow)?;
        t.cards[p] = if c.sealed {
            slabs_value = slabs_value.checked_add(c.value).ok_or(OxturnError::Overflow)?;
            Card { sealed: true, ..Card::EMPTY }
        } else {
            Card { slot: c.slot, tier: c.tier, sealed: false, revealed: true, amount: c.amount, value: c.value, ..Card::EMPTY }
        };
    }
    t.order = dealt.order;
    t.pack_value = pack_value;
    t.slabs_value = slabs_value;
    t.deal_prices = prices;
    t.deal_slot = clock.slot;
    t.commitment = sealed;
    t.status = status::DRAFTING;
    t.picks_made = 0;
    t.clock_start = clock.slot;
    t.deadline = clock.slot + t.pick_slots;
    events::dealt(&table_key, t.id, pack_value, slabs_value, &sealed);
    Ok(())
}

/// The commitment over the dealt pack, in table position order.
#[inline(never)]
fn seal_commitment(table: &Address, salt: &[u8; 32], dealt: &pack::Deal, house: &House) -> [u8; 32] {
    let mut cards = [commitment::SealedCard::default(); CARDS];
    for (out, c) in cards.iter_mut().zip(dealt.cards.iter()) {
        *out = commitment::SealedCard { mint: house.catalogue[c.slot as usize].mint, amount: c.amount, tier: c.tier, sealed: c.sealed };
    }
    commitment::commitment(table, salt, &dealt.order, &cards)
}

/// Posts the dealt table, commitment included, to Solana before the draft
/// gets far. Permissionless.
pub fn post_seal(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [payer, table, magic_program, magic_context]);
    signer(payer)?;
    check::<Table>(table)?;
    program(magic_program, &MAGIC_PROGRAM)?;
    writable(payer)?;
    writable(table)?;
    writable(magic_context)?;
    checks::address(magic_context, &MAGIC_CONTEXT)?;

    require!(load::<Table>(table)?.status == status::DRAFTING, OxturnError::WrongStatus);
    schedule_commit(payer, magic_context, magic_program, table, false)
}

/// Arms the table's referee: a MagicBlock Hydra crank that wakes every
/// `REFEREE_INTERVAL_SLOTS` blocks inside the rollup and makes the pick for
/// any seat whose clock has run out. Permissionless, once per table.
pub fn arm_referee(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [payer, table, seal, crank, vault, magic_program, hydra_program]);
    signer(payer)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    writable(table)?;
    let table_key = *table.address();
    let (seal_bump, table_status, table_crank, house, id, table_bump, pick_slots) = {
        let t = load::<Table>(table)?;
        (t.seal_bump, t.status, t.crank, t.house, t.id, t.bump, t.pick_slots)
    };
    pda(seal, &[SEAL_SEED, table_key.as_ref()], seal_bump, &crate::ID)?;
    writable(crank)?;
    writable(vault)?;
    checks::address(vault, &EPHEMERAL_VAULT)?;
    checks::address(magic_program, &MAGIC_PROGRAM)?;
    checks::address(hydra_program, &HYDRA_EPHEMERAL)?;

    require!(table_status == status::DRAFTING, OxturnError::WrongStatus);
    require!(table_crank == Address::new_from_array([0; 32]), OxturnError::WrongStatus);
    let seed = [0u8; 32];
    let (expected, _) = hydra::find_ephemeral_crank_pda(table_key.as_array(), &seed);
    require!(crank.address().as_array() == expected.as_array(), OxturnError::BadAccounts);
    let metas = scheduled_referee(&table_key, seal.address());
    let id_le = id.to_le_bytes();
    let bump = [table_bump];
    let table_seeds = seeds!(TABLE_SEED, house.as_ref(), &id_le, &bump);
    hydra::ephemeral::create::<256>(
        table,
        crank,
        vault,
        magic_program,
        &CreateArgs {
            seed,
            authority: table_key.to_bytes(),
            start_slot: now()?.slot + REFEREE_INTERVAL_SLOTS,
            interval_slots: REFEREE_INTERVAL_SLOTS,
            remaining: referee_ticks(pick_slots),
            priority_tip: 0,
            cu_limit: 0,
            scheduled: &[ScheduledIx { program_id: crate::ID.to_bytes(), metas: &metas, data: &ix::REFEREE }],
        },
        &[Signer::from(&table_seeds)],
    )?;
    load_mut::<Table>(table)?.crank = *crank.address();
    Ok(())
}

/// Run by the table's Hydra crank only. When the seat on the clock has run
/// out of time, it picks for them; otherwise it does nothing.
pub fn referee(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [table, seal, instructions_sysvar]);
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    writable(table)?;
    let table_key = *table.address();
    let mut t = load_mut::<Table>(table)?;
    pda(seal, &[SEAL_SEED, table_key.as_ref()], t.seal_bump, &crate::ID)?;
    checks::address(instructions_sysvar, &INSTRUCTIONS_SYSVAR)?;

    hydra::require_hydra_crank(instructions_sysvar, &t.crank, 0)?;
    let slot = now()?.slot;
    // Every slab picked before this slot opens, so no server has to.
    if slot > t.clock_start {
        let s = load::<Seal>(seal)?;
        for i in 0..CARDS {
            let c = t.cards[i];
            if c.picked_by != NONE && c.sealed && !c.revealed {
                open_card(&mut t, &s, &table_key, i);
            }
        }
    }
    if t.status != status::DRAFTING || slot <= t.deadline {
        return Ok(());
    }
    let choice = auto_choice_of(&t)?;
    take_card(&mut t, &table_key, choice, slot, true)
}

/// The seat on the clock takes a card. A slab stays sealed until a later
/// slot: see `open_slab`.
pub fn pick(accounts: &mut [AccountView], mut args: Args) -> Result {
    let card = args.u8()?;
    accounts!(accounts, [player, table, seal]);
    signer(player)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    writable(table)?;
    let table_key = *table.address();
    let player_key = *player.address();
    let mut t = load_mut::<Table>(table)?;
    pda(seal, &[SEAL_SEED, table_key.as_ref()], t.seal_bump, &crate::ID)?;

    let slot = now()?.slot;
    require!(t.status == status::DRAFTING, OxturnError::WrongStatus);
    let seat = pack::seat_for_pick(&t.order, t.picks_made as usize);
    require!(t.seats[seat as usize] == player_key, OxturnError::NotYourPick);
    take_card(&mut t, &table_key, card as usize, slot, false)
}

/// Opens a picked slab: its contents move from the seal to the table.
/// Permissionless, but never in the slot of a pick: whoever picks a slab
/// cannot see what it holds inside the transaction that picked it, so they
/// cannot keep the pick only if they like it. Opening an open slab is a no-op.
pub fn open_slab(accounts: &mut [AccountView], mut args: Args) -> Result {
    let card = args.u8()?;
    accounts!(accounts, [payer, table, seal]);
    signer(payer)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    writable(table)?;
    let table_key = *table.address();
    let mut t = load_mut::<Table>(table)?;
    pda(seal, &[SEAL_SEED, table_key.as_ref()], t.seal_bump, &crate::ID)?;

    let i = card as usize;
    require!(i < CARDS, OxturnError::BadCard);
    let c = t.cards[i];
    require!(c.picked_by != NONE, OxturnError::NotPicked);
    require!(c.sealed, OxturnError::BadCard);
    if c.revealed {
        return Ok(());
    }
    require!(now()?.slot > t.clock_start, OxturnError::RevealTooSoon);
    open_card(&mut t, &*load::<Seal>(seal)?, &table_key, i);
    Ok(())
}

/// Liveness fallback: when the clock has run out (and, if the referee crank
/// is armed, a further grace period has passed), anyone can make the pick
/// for the seat: the best face-up card, or a slab if none is left.
pub fn auto_pick(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [payer, table, seal]);
    signer(payer)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    writable(table)?;
    let table_key = *table.address();
    let mut t = load_mut::<Table>(table)?;
    pda(seal, &[SEAL_SEED, table_key.as_ref()], t.seal_bump, &crate::ID)?;

    let slot = now()?.slot;
    require!(t.status == status::DRAFTING, OxturnError::WrongStatus);
    let grace = if t.crank == Address::new_from_array([0; 32]) { 0 } else { FALLBACK_GRACE_SLOTS };
    require!(slot > t.deadline + grace, OxturnError::ClockRunning);
    let choice = auto_choice_of(&t)?;
    take_card(&mut t, &table_key, choice, slot, true)
}

/// Moves a picked card's tokens from the House stock to the seat that took
/// it. Permissionless.
pub fn deliver(accounts: &mut [AccountView], mut args: Args) -> Result {
    let card = args.u8()?;
    accounts!(accounts, [payer, house, table, pool, pool_ata, player_ata, token_program]);
    signer(payer)?;
    check::<House>(house)?;
    check::<Table>(table)?;
    check::<Pool>(pool)?;
    let pool_tokens = checks::token_account(pool_ata)?;
    let player_tokens = checks::token_account(player_ata)?;
    program(token_program, &TOKEN_PROGRAM)?;
    let house_key = *house.address();
    let pool_key = *pool.address();
    let h = load::<House>(house)?;
    writable(table)?;
    require!(load::<Table>(table)?.house == house_key, OxturnError::BadAccounts);
    writable(pool)?;
    pda(pool, &[POOL_SEED, house_key.as_ref()], h.pool_bump, &crate::ID)?;
    writable(pool_ata)?;
    writable(player_ata)?;

    let i = card as usize;
    require!(i < CARDS, OxturnError::BadCard);
    let (slot_i, amount, owner) = {
        let t = load::<Table>(table)?;
        let c = t.cards[i];
        require!(c.picked_by != NONE, OxturnError::NotPicked);
        require!(!c.delivered, OxturnError::AlreadyDelivered);
        require!(!(c.sealed && !c.revealed), OxturnError::SlabNotOpen);
        (c.slot as usize, c.amount, t.seats[c.picked_by as usize])
    };
    let mint = h.catalogue[slot_i].mint;
    drop(h);
    require!(pool_tokens.owner == pool_key, OxturnError::BadAccounts);
    require!(pool_tokens.mint == mint, OxturnError::BadAccounts);
    require!(player_tokens.owner == owner, OxturnError::BadAccounts);
    require!(player_tokens.mint == mint, OxturnError::BadAccounts);
    require!(*pool_ata.address() == checks::ata(&pool_key, &mint), OxturnError::BadAccounts);
    require!(*player_ata.address() == checks::ata(&owner, &mint), OxturnError::BadAccounts);
    let bump = [load::<Pool>(pool)?.bump];
    let pool_seeds = seeds!(POOL_SEED, house_key.as_ref(), &bump);
    token_transfer(pool_ata, player_ata, pool, amount, &[Signer::from(&pool_seeds)])?;
    {
        let mut p = load_mut::<Pool>(pool)?;
        let mut reserved = p.reserved;
        reserved[slot_i] = reserved[slot_i].saturating_sub(amount);
        p.reserved = reserved;
    }
    let mut t = load_mut::<Table>(table)?;
    t.cards[i].delivered = true;
    t.delivered += 1;
    Ok(())
}

/// Opens the seal for everyone (seed and salt), then commits the finished
/// night to Solana and hands the table back for good. Permissionless.
pub fn close_night(accounts: &mut [AccountView]) -> Result {
    accounts!(accounts, [payer, table, seal, magic_program, magic_context]);
    signer(payer)?;
    check::<Table>(table)?;
    check::<Seal>(seal)?;
    program(magic_program, &MAGIC_PROGRAM)?;
    writable(payer)?;
    writable(table)?;
    let table_key = *table.address();
    {
        let mut t = load_mut::<Table>(table)?;
        pda(seal, &[SEAL_SEED, table_key.as_ref()], t.seal_bump, &crate::ID)?;
        writable(magic_context)?;
        checks::address(magic_context, &MAGIC_CONTEXT)?;

        require!(t.status == status::DRAFTED, OxturnError::WrongStatus);
        require!(t.delivered as usize == CARDS, OxturnError::NotDelivered);
        let s = load::<Seal>(seal)?;
        t.seed = s.seed;
        t.salt = s.salt;
        t.status = status::CLOSED;
        t.closed_slot = now()?.slot;
        events::closed(&table_key, t.id, &s.seed, &s.salt);
    }
    schedule_commit(payer, magic_context, magic_program, table, true)
}

// ───────────────────────────── helpers ─────────────────────────────

pub(crate) fn auto_choice_of(t: &Table) -> Result<usize> {
    let view: [(bool, bool, u64); CARDS] = core::array::from_fn(|i| {
        let c = t.cards[i];
        (c.picked_by != NONE, c.sealed && !c.revealed, c.value)
    });
    Ok(pack::auto_choice(&view).ok_or(OxturnError::BadCard)?)
}

/// Records a pick and moves the clock on. A slab stays sealed: its contents
/// reach the table only in a later slot (`open_card`), so the pick is final
/// before anyone, the picker included, can see what it holds.
pub(crate) fn take_card(table: &mut Table, table_key: &Address, i: usize, slot: u64, auto: bool) -> Result {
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
    events::picked(&Picked {
        table: *table_key,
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
pub(crate) fn open_card(table: &mut Table, seal: &Seal, table_key: &Address, i: usize) {
    let s = seal.cards[i];
    let c = &mut table.cards[i];
    c.slot = s.slot;
    c.tier = s.tier;
    c.amount = s.amount;
    c.value = s.value;
    c.revealed = true;
    events::slab_opened(table_key, table.id, i as u8, s.slot, s.tier, s.amount, s.value);
}

/// How many times the referee runs: once per interval across a draft of
/// full-length picks, plus spares.
pub(crate) fn referee_ticks(pick_slots: u64) -> u64 {
    CARDS as u64 * pick_slots / REFEREE_INTERVAL_SLOTS + REFEREE_SPARE_TICKS
}

/// Balance of the pool's token account for `mint`: the canonical associated
/// token account, which counts as zero while it doesn't exist.
fn pool_balance(a: &AccountView, pool: &Address, mint: &Address) -> Result<u64> {
    require!(*a.address() == checks::ata(pool, mint), OxturnError::BadAccounts);
    if a.is_data_empty() || !a.owned_by(&TOKEN_PROGRAM) {
        return Ok(0);
    }
    let t = checks::token_account(a)?;
    require!(t.owner == *pool, OxturnError::BadAccounts);
    require!(t.mint == *mint, OxturnError::BadAccounts);
    Ok(t.amount)
}

/// Validated raw prices for every active catalogue slot (0 for inactive ones).
fn read_prices(house: &House, feeds: &[AccountView], now: i64) -> Result<[u64; SLOTS]> {
    require!(feeds.len() == SLOTS, OxturnError::BadAccounts);
    let mut out = [0u64; SLOTS];
    for i in 0..SLOTS {
        let e = house.catalogue[i];
        if !e.active {
            continue;
        }
        let f = &feeds[i];
        require!(*f.address() == e.feed, OxturnError::OracleWrongFeed);
        let data = f.try_borrow()?;
        let p = oracle::parse_price(f.owner(), f.address(), &data, now, ORACLE_MAX_AGE_SECS).map_err(|e| match e {
            oracle::OracleFault::WrongFeed => OxturnError::OracleWrongFeed,
            oracle::OracleFault::Unverified => OxturnError::OracleUnverified,
            oracle::OracleFault::Stale => OxturnError::OracleStale,
            oracle::OracleFault::BadValue => OxturnError::OracleBadValue,
        })?;
        out[i] = p.raw;
    }
    Ok(out)
}
