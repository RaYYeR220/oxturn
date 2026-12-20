//! The encodings this program shares with the SDK, checked against the IDL the
//! SDK builds instructions and decodes accounts from, and the handlers' pure
//! parts.

use core::mem::offset_of;

use pinocchio::Address;
use serde_json::Value;

use crate::constants::*;
use crate::error::{CheckError, OxturnError};
use crate::events;
use crate::instructions::ix;
use crate::state::{status, Account, Card, CatalogueEntry, House, Pool, Seal, SealCard, Table};

fn idl() -> Value {
    serde_json::from_str(include_str!("../../../packages/sdk/src/idl/oxturn.json")).unwrap()
}

fn sha8(namespace: &str, name: &str) -> [u8; 8] {
    solana_sha256_hasher::hash(format!("{namespace}:{name}").as_bytes()).to_bytes()[..8].try_into().unwrap()
}

fn disc(v: &Value) -> [u8; 8] {
    let bytes: Vec<u8> = v["discriminator"].as_array().unwrap().iter().map(|b| b.as_u64().unwrap() as u8).collect();
    bytes.try_into().unwrap()
}

fn find<'a>(list: &'a Value, name: &str) -> &'a Value {
    list.as_array().unwrap().iter().find(|x| x["name"] == name).unwrap_or_else(|| panic!("{name} not in the IDL"))
}

const INSTRUCTIONS: [(&str, [u8; 8]); 24] = [
    ("arm_referee", ix::ARM_REFEREE),
    ("auto_pick", ix::AUTO_PICK),
    ("cancel_table", ix::CANCEL_TABLE),
    ("chip_in", ix::CHIP_IN),
    ("close_night", ix::CLOSE_NIGHT),
    ("deal", ix::DEAL),
    ("delegate_pool", ix::DELEGATE_POOL),
    ("delegate_table", ix::DELEGATE_TABLE),
    ("deliver", ix::DELIVER),
    ("init_house", ix::INIT_HOUSE),
    ("leave_seat", ix::LEAVE_SEAT),
    ("on_rip", ix::ON_RIP),
    ("open_table", ix::OPEN_TABLE),
    ("pick", ix::PICK),
    ("pool_permission", ix::POOL_PERMISSION),
    ("post_seal", ix::POST_SEAL),
    ("process_undelegation", ix::PROCESS_UNDELEGATION),
    ("referee", ix::REFEREE),
    ("seal_permission", ix::SEAL_PERMISSION),
    ("set_catalogue", ix::SET_CATALOGUE),
    ("take_seat", ix::TAKE_SEAT),
    ("withdraw_stock", ix::WITHDRAW_STOCK),
    ("open_slab", ix::OPEN_SLAB),
    ("refund_stuck", ix::REFUND_STUCK),
];

#[test]
fn instruction_discriminators_match_the_idl() {
    let idl = idl();
    assert_eq!(idl["instructions"].as_array().unwrap().len(), INSTRUCTIONS.len(), "every IDL instruction is handled");
    for (name, d) in INSTRUCTIONS {
        assert_eq!(d, disc(find(&idl["instructions"], name)), "{name}");
        assert_eq!(d, sha8("global", name), "{name}");
    }
    // The delegation program calls back with this exact tag.
    assert_eq!(ix::PROCESS_UNDELEGATION, ephemeral_rollups_pinocchio::consts::EXTERNAL_UNDELEGATE_DISCRIMINATOR);
    // No instruction shadows the reserved event tag.
    assert!(INSTRUCTIONS.iter().all(|(_, d)| *d != ix::EVENT_IX_TAG));
}

#[test]
fn account_discriminators_match_the_idl() {
    let idl = idl();
    for (name, d) in [("House", House::DISCRIMINATOR), ("Pool", Pool::DISCRIMINATOR), ("Table", Table::DISCRIMINATOR), ("Seal", Seal::DISCRIMINATOR)] {
        assert_eq!(d, disc(find(&idl["accounts"], name)), "{name}");
        assert_eq!(d, sha8("account", name), "{name}");
    }
}

#[test]
fn event_discriminators_match_the_idl() {
    let idl = idl();
    for (name, d) in [
        ("ChippedIn", events::CHIPPED_IN),
        ("SeatTaken", events::SEAT_TAKEN),
        ("Dealt", events::DEALT),
        ("Picked", events::PICKED),
        ("Closed", events::CLOSED),
        ("SlabOpened", events::SLAB_OPENED),
    ] {
        assert_eq!(d, disc(find(&idl["events"], name)), "{name}");
        assert_eq!(d, sha8("event", name), "{name}");
    }
}

#[test]
fn error_codes_match_the_idl() {
    use OxturnError::*;
    let ours = [
        (NotHouseAuthority, "NotHouseAuthority"),
        (WrongStatus, "WrongStatus"),
        (TableFull, "TableFull"),
        (AlreadySeated, "AlreadySeated"),
        (NotSeated, "NotSeated"),
        (NotYourPick, "NotYourPick"),
        (CardTaken, "CardTaken"),
        (BadCard, "BadCard"),
        (ClockRunning, "ClockRunning"),
        (BadAccounts, "BadAccounts"),
        (BadParams, "BadParams"),
        (BadCatalogue, "BadCatalogue"),
        (PoolTooSmall, "PoolTooSmall"),
        (NoTokenFits, "NoTokenFits"),
        (Overflow, "Overflow"),
        (OracleWrongFeed, "OracleWrongFeed"),
        (OracleUnverified, "OracleUnverified"),
        (OracleStale, "OracleStale"),
        (OracleBadValue, "OracleBadValue"),
        (NotSealed, "NotSealed"),
        (WrongValidator, "WrongValidator"),
        (AlreadyDelivered, "AlreadyDelivered"),
        (NotPicked, "NotPicked"),
        (NotDelivered, "NotDelivered"),
        (TooEarly, "TooEarly"),
        (SlabNotOpen, "SlabNotOpen"),
        (RevealTooSoon, "RevealTooSoon"),
    ];
    let idl = idl();
    let errors = idl["errors"].as_array().unwrap();
    assert_eq!(errors.len(), ours.len());
    for (i, ((e, name), j)) in ours.iter().zip(errors.iter()).enumerate() {
        assert_eq!(*e as u32, 6000 + i as u32);
        assert_eq!(j["code"].as_u64().unwrap() as u32, *e as u32, "{name}");
        assert_eq!(j["name"], *name);
    }
    assert_eq!(pinocchio::error::ProgramError::from(TooEarly), pinocchio::error::ProgramError::Custom(6024));
    assert_eq!(pinocchio::error::ProgramError::from(CheckError::ConstraintSeeds), pinocchio::error::ProgramError::Custom(2006));
}

/// Field offsets of a struct as laid out by Borsh from the IDL's type definitions.
fn idl_layout(types: &Value, name: &str) -> (Vec<(String, usize)>, usize) {
    fn size(types: &Value, ty: &Value) -> usize {
        match ty {
            Value::String(s) => match s.as_str() {
                "u8" | "bool" => 1,
                "u16" => 2,
                "u64" | "i64" => 8,
                "pubkey" => 32,
                other => panic!("type {other}"),
            },
            Value::Object(o) if o.contains_key("array") => {
                let a = o["array"].as_array().unwrap();
                size(types, &a[0]) * a[1].as_u64().unwrap() as usize
            }
            Value::Object(o) if o.contains_key("defined") => idl_layout(types, o["defined"]["name"].as_str().unwrap()).1,
            other => panic!("type {other}"),
        }
    }
    let t = find(types, name);
    let mut at = 0;
    let mut out = vec![];
    for f in t["type"]["fields"].as_array().unwrap() {
        out.push((f["name"].as_str().unwrap().to_string(), at));
        at += size(types, &f["type"]);
    }
    (out, at)
}

macro_rules! layout {
    ($t:ty, [$($f:ident),+ $(,)?]) => {
        (vec![$((stringify!($f).to_string(), offset_of!($t, $f))),+], core::mem::size_of::<$t>())
    };
}

#[test]
fn account_layouts_are_the_idl_borsh_layouts() {
    let idl = idl();
    let types = &idl["types"];
    assert_eq!(idl_layout(types, "CatalogueEntry"), layout!(CatalogueEntry, [mint, feed, decimals, expo, kind, active, symbol]));
    assert_eq!(idl_layout(types, "House"), layout!(House, [authority, usdc_mint, validator, catalogue, tables_created, bump, pool_bump]));
    assert_eq!(idl_layout(types, "Pool"), layout!(Pool, [house, reserved, private, bump]));
    assert_eq!(idl_layout(types, "Card"), layout!(Card, [slot, tier, sealed, revealed, picked_by, pick_no, delivered, amount, value]));
    assert_eq!(
        idl_layout(types, "Table"),
        layout!(
            Table,
            [
                house,
                id,
                status,
                seat_price,
                rtp_bps,
                pick_slots,
                seats,
                seats_taken,
                order,
                picks_made,
                clock_start,
                deadline,
                cards,
                pack_value,
                slabs_value,
                deal_prices,
                deal_slot,
                commitment,
                seed,
                salt,
                delivered,
                auto_picks,
                crank,
                created_at,
                closed_slot,
                bump,
                seal_bump
            ]
        )
    );
    assert_eq!(idl_layout(types, "SealCard"), layout!(SealCard, [slot, tier, amount, value]));
    assert_eq!(idl_layout(types, "Seal"), layout!(Seal, [table, seed, seeded, salt, cards, bump]));
    // The space the first release allocated: 8 + INIT_SPACE.
    assert_eq!((House::SPACE, Pool::SPACE, Table::SPACE, Seal::SPACE), (874, 122, 1153, 538));
}

#[test]
fn compile_time_identities_are_the_derived_pdas() {
    let vrf = ephemeral_rollups_pinocchio::vrf::VRF_PROGRAM_ID;
    let (identity, bump) = Address::find_program_address(&[b"identity"], &crate::ID);
    assert_eq!((identity.to_bytes(), bump), crate::PROGRAM_IDENTITY);
    let (scoped, _) = Address::find_program_address(&[b"identity", crate::ID.as_ref()], &vrf);
    assert_eq!(scoped, crate::VRF_CALLBACK_IDENTITY);
    // The IDL is for this program, and pins the same callback identity.
    let idl = idl();
    assert_eq!(idl["address"].as_str().unwrap(), crate::ID.to_string());
    let pinned = find(&find(&idl["instructions"], "on_rip")["accounts"], "vrf_program_identity")["address"].as_str().unwrap().to_string();
    assert_eq!(crate::VRF_CALLBACK_IDENTITY.to_string(), pinned);
    for name in ["delegate_pool", "delegate_table"] {
        let owner = find(&find(&idl["instructions"], name)["accounts"], "owner_program")["address"].as_str().unwrap().to_string();
        assert_eq!(owner, crate::ID.to_string(), "{name}");
    }
}

#[test]
fn rollup_rents_match_the_first_release() {
    // EphemeralPermission::size_of(2) = 134 bytes; crank = 120-byte header + one 3-account, 8-byte ix.
    assert_eq!(crate::instructions::PERMISSION_RENT, 6_208);
    assert_eq!(crate::instructions::REFEREE_CRANK_RENT, 10_336);
}

#[test]
fn vrf_request_is_the_canonical_encoding() {
    use ephemeral_rollups_pinocchio::vrf::{RequestRandomness, REQUEST_SCOPED_RANDOMNESS_DISCRIMINATOR};
    use pinocchio::instruction::InstructionAccount;
    let table = Address::new_from_array([3; 32]);
    let seal = Address::new_from_array([4; 32]);
    let metas = [InstructionAccount::writable(&table), InstructionAccount::writable(&seal)];
    let req = RequestRandomness {
        high_priority: false,
        caller_seed: [9; 32],
        callback_program_id: &crate::ID,
        callback_discriminator: &ix::ON_RIP,
        callback_accounts_metas: &metas,
        callback_args: &[],
    };
    let mut canonical = vec![0u8; req.serialized_size()];
    let n = req.serialize_into(&mut canonical, REQUEST_SCOPED_RANDOMNESS_DISCRIMINATOR).unwrap();
    assert_eq!(&crate::cpi::vrf_request_data([9; 32], &ix::ON_RIP, &table, &seal)[..], &canonical[..n]);
}

#[test]
fn delegate_args_are_the_canonical_encoding() {
    use ephemeral_rollups_pinocchio::types::{DelegateAccountArgs, MAX_DELEGATE_ACCOUNT_ARGS_SIZE};
    let house = [7u8; 32];
    let id = 42u64.to_le_bytes();
    let validator = Address::new_from_array([5; 32]);
    let seeds: [&[u8]; 3] = [TABLE_SEED, &house, &id];
    let mut canonical = [0u8; MAX_DELEGATE_ACCOUNT_ARGS_SIZE];
    let args = DelegateAccountArgs { commit_frequency_ms: u32::MAX, seeds: &seeds, validator: Some(validator) };
    let expected = args.try_to_slice(&mut canonical).unwrap();
    let mut ours = [0u8; crate::cpi::DELEGATE_DATA_MAX];
    let n = crate::cpi::delegate_data(&seeds, &validator, &mut ours).unwrap();
    assert_eq!(&ours[..8], &[0u8; 8]);
    assert_eq!(&ours[8..n], expected);
}

#[test]
fn commits_are_the_intent_bundles_the_first_release_sent() {
    // bincode of ScheduleIntentBundle(MagicIntentBundleArgs { commit: Some(Standalone([2])), .. })
    // and of { commit_and_undelegate: Some({ Standalone([2]), Standalone }), .. }.
    let (c, n) = crate::cpi::intent_bundle(false);
    assert_eq!(&c[..n], &[11, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    let (u, n) = crate::cpi::intent_bundle(true);
    assert_eq!(&u[..n], &[11, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
}

#[test]
fn token_accounts_parse_like_spl_unpack() {
    use crate::checks::parse_token_account;
    let mut d = [0u8; 165];
    d[0..32].copy_from_slice(&[1; 32]);
    d[32..64].copy_from_slice(&[2; 32]);
    d[64..72].copy_from_slice(&77u64.to_le_bytes());
    d[108] = 1;
    let t = parse_token_account(&d).unwrap();
    assert_eq!((t.mint, t.owner, t.amount), (Address::new_from_array([1; 32]), Address::new_from_array([2; 32]), 77));
    let mut bad = d;
    bad[108] = 0;
    assert!(parse_token_account(&bad).is_err(), "uninitialized");
    let mut bad = d;
    bad[108] = 3;
    assert!(parse_token_account(&bad).is_err(), "state out of range");
    let mut bad = d;
    bad[72] = 2;
    assert!(parse_token_account(&bad).is_err(), "bad delegate tag");
    assert!(parse_token_account(&d[..164]).is_err(), "short");
}

#[test]
fn catalogue_args_reject_a_non_boolean_flag() {
    let mut data = vec![];
    for i in 0..SLOTS {
        data.extend_from_slice(&[i as u8 + 1; 32]);
        data.extend_from_slice(&[i as u8 + 100; 32]);
        data.extend_from_slice(&[6, 8, 0, 1]);
        data.extend_from_slice(b"SYM\0\0\0\0\0");
    }
    let cat = crate::instructions::Args::new(&data).catalogue().unwrap();
    assert_eq!(cat[3].mint, Address::new_from_array([4; 32]));
    assert!(cat[9].active);
    data[32 + 32 + 3] = 2;
    assert_eq!(crate::instructions::Args::new(&data).catalogue().err(), Some(CheckError::InstructionDidNotDeserialize.into()));
    assert_eq!(crate::instructions::Args::new(&data[..100]).catalogue().err(), Some(CheckError::InstructionDidNotDeserialize.into()));
}

#[test]
fn events_have_their_borsh_sizes() {
    // `emit` asserts each encoder filled exactly its buffer.
    let k = Address::new_from_array([1; 32]);
    events::chipped_in(&k, 1, &k, 2);
    events::seat_taken(&k, 1, 2, &k);
    events::dealt(&k, 1, 2, 3, &[4; 32]);
    events::picked(&events::Picked { table: k, id: 1, pick_no: 2, seat: 3, card: 4, slot: 5, tier: 6, amount: 7, value: 8, was_sealed: true, auto: false });
    events::closed(&k, 1, &[2; 32], &[3; 32]);
    events::slab_opened(&k, 1, 2, 3, 4, 5, 6);
}

fn blank_table() -> Box<Table> {
    // SAFETY: every field of `Table` accepts the all-zero pattern.
    let mut t: Box<Table> = Box::new(unsafe { core::mem::zeroed() });
    t.cards = [Card::EMPTY; CARDS];
    t.order = [3, 0, 7, 1, 6, 2, 5, 4];
    t.status = status::DRAFTING;
    t.pick_slots = 1_000;
    t
}

#[test]
fn a_picked_slab_shows_nothing_until_it_is_opened() {
    let mut t = blank_table();
    let mut s: Box<Seal> = Box::new(unsafe { core::mem::zeroed() });
    t.cards[5] = Card { sealed: true, ..Card::EMPTY };
    s.cards[5] = SealCard { slot: 2, tier: tier::CHASE, amount: 9, value: 1_000 };
    t.cards[6] = Card { slot: 1, tier: tier::RARE, revealed: true, amount: 4, value: 50, ..Card::EMPTY };
    let before: Vec<u8> = table_bytes(&t);

    crate::instructions::take_card(&mut t, &Address::default(), 5, 100, false).unwrap();
    // Everything a transaction can read after the pick: the slab is still blank.
    let c = t.cards[5];
    assert!(c.sealed && !c.revealed);
    assert_eq!((c.slot, c.tier, c.amount, c.value, c.picked_by, c.pick_no), (NONE, NONE, 0, 0, 3, 0));
    assert_eq!({ t.picks_made }, 1);
    assert_eq!(({ t.clock_start }, { t.deadline }), (100, 1_100));
    // Whatever the seal holds, the table after the pick is the same bytes.
    let mut other = blank_table();
    other.cards[5] = Card { sealed: true, ..Card::EMPTY };
    other.cards[6] = t.cards[6];
    crate::instructions::take_card(&mut other, &Address::default(), 5, 100, false).unwrap();
    assert_eq!(table_bytes(&other), table_bytes(&t));
    assert_ne!(table_bytes(&t), before);

    crate::instructions::open_card(&mut t, &s, &Address::default(), 5);
    let c = t.cards[5];
    assert!(c.sealed && c.revealed);
    assert_eq!((c.slot, c.tier, c.amount, c.value, c.picked_by), (2, tier::CHASE, 9, 1_000, 3));

    let taken = crate::instructions::take_card(&mut t, &Address::default(), 5, 101, false);
    assert_eq!(taken.err(), Some(OxturnError::CardTaken.into()));
    let bad = crate::instructions::take_card(&mut t, &Address::default(), CARDS, 101, false);
    assert_eq!(bad.err(), Some(OxturnError::BadCard.into()));

    // The timed-out seat gets the best face-up card.
    assert_eq!(crate::instructions::auto_choice_of(&t).unwrap(), 6);
    crate::instructions::take_card(&mut t, &Address::default(), 6, 102, true).unwrap();
    assert_eq!(({ t.auto_picks }, t.cards[6].picked_by), (1, 0));
}

fn table_bytes(t: &Table) -> Vec<u8> {
    // SAFETY: `Table` is plain packed data.
    unsafe { core::slice::from_raw_parts(t as *const Table as *const u8, core::mem::size_of::<Table>()) }.to_vec()
}

#[test]
fn the_catalogue_lists_each_token_once() {
    let entry = |m: u8| CatalogueEntry { mint: Address::new_from_array([m; 32]), feed: Address::new_from_array([m + 100; 32]), decimals: 6, expo: 8, kind: 0, active: true, symbol: [0; 8] };
    let mut cat: [CatalogueEntry; SLOTS] = core::array::from_fn(|i| entry(i as u8 + 1));
    assert!(crate::instructions::check_catalogue(&cat).is_ok());
    cat[7].mint = cat[2].mint;
    assert_eq!(crate::instructions::check_catalogue(&cat).err(), Some(OxturnError::BadCatalogue.into()));
    // Empty slots don't count as duplicates.
    let mut sparse: [CatalogueEntry; SLOTS] = core::array::from_fn(|i| entry(i as u8 + 1));
    sparse[3] = CatalogueEntry::default();
    sparse[4] = CatalogueEntry::default();
    assert!(crate::instructions::check_catalogue(&sparse).is_ok());
}

#[test]
fn the_referee_runs_for_a_whole_draft_and_then_some() {
    assert_eq!(crate::instructions::referee_ticks(1_000), 24 * 1_000 / 50 + 40);
    assert_eq!(crate::instructions::referee_ticks(MIN_PICK_SLOTS), 184);
    assert_eq!(crate::instructions::referee_ticks(MAX_PICK_SLOTS), 2_920);
}

#[test]
fn the_last_pick_ends_the_draft() {
    let mut t = blank_table();
    for (i, c) in t.cards.iter_mut().enumerate() {
        *c = Card { slot: 0, tier: tier::COMMON, revealed: true, amount: 1, value: i as u64, ..Card::EMPTY };
    }
    for k in 0..CARDS {
        let choice = crate::instructions::auto_choice_of(&t).unwrap();
        crate::instructions::take_card(&mut t, &Address::default(), choice, 10 + k as u64, true).unwrap();
    }
    assert_eq!(({ t.status }, { t.picks_made }, { t.auto_picks }), (status::DRAFTED, CARDS as u8, CARDS as u8));
    // The clock stops at the last pick, which is the last slot no slab opens in.
    assert_eq!({ t.deadline }, 10 + 22 + 1_000);
    assert_eq!({ t.clock_start }, 10 + 23);
    assert_eq!(crate::instructions::auto_choice_of(&t).err(), Some(OxturnError::BadCard.into()));
}

#[test]
fn seats_are_found_by_key() {
    let mut t = blank_table();
    t.seats[0] = Address::new_from_array([1; 32]);
    t.seats[1] = Address::new_from_array([2; 32]);
    t.seats_taken = 2;
    assert_eq!(t.seat_of(&Address::new_from_array([2; 32])), Some(1));
    assert_eq!(t.seat_of(&Address::new_from_array([3; 32])), None);
    // Default keys past `seats_taken` never match.
    assert_eq!(t.seat_of(&Address::default()), None);
}
