//! Differential harness: runs the same scenario against the Anchor build (old
//! id) and the Pinocchio build (new id) in LiteSVM and compares results,
//! normalized account states, events and CU.

use litesvm::LiteSVM;
use sha2::{Digest, Sha256};
use solana_account::Account;
use solana_address::Address as Pubkey;
use solana_clock::Clock;
use solana_instruction::{AccountMeta, Instruction};
use solana_keypair::Keypair;
use solana_message::Message;
use solana_signer::Signer;
use solana_transaction::Transaction;
use std::collections::BTreeMap;
use std::str::FromStr;

fn pk(s: &str) -> Pubkey {
    Pubkey::from_str(s).unwrap()
}

/// This harness lives in tests/parity; fixtures are built or fetched by ./fetch-fixtures.sh.
const HERE: &str = env!("CARGO_MANIFEST_DIR");
const REPO: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");

fn ids() -> Ids {
    Ids {
        system: Pubkey::default(),
        token: pk("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"),
        ata: pk("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"),
        dlp: pk("DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh"),
        magic: pk("Magic11111111111111111111111111111111111111"),
        magic_ctx: pk("MagicContext1111111111111111111111111111111"),
        vault: pk("MagicVau1t999999999999999999999999999999999"),
        acl: pk("ACLseoPoyC3cBqoUtkbjZ4aDrkurZW86v19pXz2XQnp1"),
        vrf: pk("Vrf1RNUjXmQGjmQrQLvJHs9SNkvDJEsRVFPkfSQUwGz"),
        queue: pk("5hBR571xnXppuCPveTrctfTU7tJLSN94nq7kv7FRK5Tc"),
        slot_hashes: pk("SysvarS1otHashes111111111111111111111111111"),
        ixs_sysvar: pk("Sysvar1nstructions1111111111111111111111111"),
        hydra: pk("eHyd5BU8QffvHi4GnXwxrK4WpS7pM2x9UGKHBWii7mf"),
        oracle: pk("PriCems5tHihc6UDXDjzjeawomAwBduWMGAi8ZUjppd"),
        validator: pk("MTEWGuqxUpYZGFJQcp8tLN7x5v9BSeoFHYWQQ3n3xzo"),
        compute: pk("ComputeBudget111111111111111111111111111111"),
    }
}

struct Ids {
    system: Pubkey,
    token: Pubkey,
    ata: Pubkey,
    dlp: Pubkey,
    magic: Pubkey,
    magic_ctx: Pubkey,
    vault: Pubkey,
    acl: Pubkey,
    vrf: Pubkey,
    queue: Pubkey,
    slot_hashes: Pubkey,
    ixs_sysvar: Pubkey,
    hydra: Pubkey,
    oracle: Pubkey,
    validator: Pubkey,
    compute: Pubkey,
}

fn sha8(ns: &str, name: &str) -> Vec<u8> {
    Sha256::digest(format!("{ns}:{name}").as_bytes())[..8].to_vec()
}

fn pda(seeds: &[&[u8]], program: &Pubkey) -> (Pubkey, u8) {
    Pubkey::find_program_address(seeds, program)
}

/// Catalogue: (decimals, expo, kind, price_raw).
const CAT: [(u8, u8, u8, i64); 10] = [
    (9, 8, 0, 6_001_000_000),
    (8, 8, 0, 4_647_000_000_000),
    (8, 8, 0, 155_270_000_000),
    (5, 10, 1, 98_000),
    (6, 8, 1, 41_000_000),
    (6, 8, 2, 22_000_000),
    (9, 8, 2, 95_000_000),
    (6, 8, 2, 7_000_000),
    (6, 8, 2, 88_000_000),
    (9, 8, 1, 12_000_000),
];

struct World {
    authority: Keypair,
    players: Vec<Keypair>,
    payer: Keypair,
    usdc: Pubkey,
    mints: Vec<Pubkey>,
    feeds: Vec<Pubkey>,
}

impl World {
    fn new() -> Self {
        let k = |n: u8| Keypair::new_from_array([n; 32]);
        World {
            authority: k(1),
            players: (0..8).map(|i| k(10 + i)).collect(),
            payer: k(2),
            usdc: Pubkey::new_from_array([200; 32]),
            mints: (0..10).map(|i| Pubkey::new_from_array([100 + i as u8; 32])).collect(),
            feeds: (0..10).map(|i| Pubkey::new_from_array([150 + i as u8; 32])).collect(),
        }
    }
}

#[derive(Clone, Debug, PartialEq)]
enum Outcome {
    Ok,
    Err(String),
}

struct Env {
    name: &'static str,
    svm: LiteSVM,
    pid: Pubkey,
    cu: BTreeMap<String, u64>,
}

const T0: i64 = 1_766_000_000;

impl Env {
    fn new(name: &'static str, pid: Pubkey, so: &str, with_dlp: bool) -> Self {
        let i = ids();
        let mut svm = LiteSVM::new().with_sigverify(false).with_blockhash_check(false);
        svm.add_program_from_file(pid, so).unwrap();
        let noop = format!("{HERE}/noop/target/deploy/noop.so");
        for p in [i.magic, i.acl, i.vrf, i.hydra] {
            svm.add_program_from_file(p, &noop).unwrap();
        }
        if with_dlp {
            svm.add_program_from_file(i.dlp, format!("{HERE}/fixtures/dlp.so")).unwrap();
        }
        let w = World::new();
        for k in [&w.authority, &w.payer].into_iter().chain(w.players.iter()) {
            svm.airdrop(&k.pubkey(), 100_000_000_000).unwrap();
        }
        let mut c: Clock = svm.get_sysvar();
        c.slot = 1_000;
        c.unix_timestamp = T0;
        svm.set_sysvar(&c);
        Env { name, svm, pid, cu: BTreeMap::new() }
    }

    fn clock(&mut self, slot: u64, ts: i64) {
        self.svm.warp_to_slot(slot);
        let mut c: Clock = self.svm.get_sysvar();
        c.slot = slot;
        c.unix_timestamp = ts;
        self.svm.set_sysvar(&c);
    }

    fn slot(&self) -> u64 {
        self.svm.get_sysvar::<Clock>().slot
    }

    /// Sends `ixs` signed (or merely marked as signed: sigverify is off) by `signers`.
    fn send(&mut self, label: &str, ixs: Vec<Instruction>, payer: &Pubkey) -> (Outcome, Vec<String>) {
        let (o, logs, _) = self.send_full(label, ixs, payer);
        (o, logs)
    }

    fn send_full(&mut self, label: &str, ixs: Vec<Instruction>, payer: &Pubkey) -> (Outcome, Vec<String>, Vec<(Pubkey, Vec<Pubkey>, Vec<u8>)>) {
        let i = ids();
        let mut all = vec![Instruction::new_with_bytes(i.compute, &{
            let mut d = vec![2u8];
            d.extend_from_slice(&1_400_000u32.to_le_bytes());
            d
        }, vec![])];
        all.extend(ixs);
        let msg = Message::new(&all, Some(payer));
        let keys = msg.account_keys.clone();
        let tx = Transaction::new_unsigned(msg);
        self.svm.expire_blockhash();
        let inner = |m: &litesvm::types::TransactionMetadata| {
            m.inner_instructions
                .iter()
                .flatten()
                .map(|ii| {
                    let c = &ii.instruction;
                    (keys[c.program_id_index as usize], c.accounts.iter().map(|&a| keys[a as usize]).collect(), c.data.clone())
                })
                .collect::<Vec<_>>()
        };
        match self.svm.send_transaction(tx) {
            Ok(m) => {
                self.cu.insert(label.to_string(), m.compute_units_consumed);
                let ii = inner(&m);
                (Outcome::Ok, m.logs, ii)
            }
            Err(f) => {
                let ii = inner(&f.meta);
                (Outcome::Err(format!("{:?}", f.err)), f.meta.logs, ii)
            }
        }
    }

    fn data(&self, a: &Pubkey) -> Option<Vec<u8>> {
        self.svm.get_account(a).map(|x| x.data)
    }

    fn account(&self, a: &Pubkey) -> Option<Account> {
        self.svm.get_account(a)
    }

    fn set(&mut self, a: Pubkey, owner: Pubkey, data: Vec<u8>, lamports: u64) {
        self.svm.set_account(a, Account { lamports, data, owner, executable: false, rent_epoch: 0 }).unwrap();
    }

    fn token_account(&mut self, addr: Pubkey, mint: &Pubkey, owner: &Pubkey, amount: u64) {
        let mut d = vec![0u8; 165];
        d[0..32].copy_from_slice(mint.as_ref());
        d[32..64].copy_from_slice(owner.as_ref());
        d[64..72].copy_from_slice(&amount.to_le_bytes());
        d[108] = 1;
        self.set(addr, ids().token, d, 2_039_280);
    }

    fn token_balance(&self, a: &Pubkey) -> u64 {
        let d = self.data(a).unwrap();
        u64::from_le_bytes(d[64..72].try_into().unwrap())
    }

    // ── addresses ──
    fn house(&self, w: &World) -> Pubkey {
        pda(&[b"house", w.authority.pubkey().as_ref()], &self.pid).0
    }
    fn pool(&self, w: &World) -> Pubkey {
        pda(&[b"pool", self.house(w).as_ref()], &self.pid).0
    }
    fn table(&self, w: &World, id: u64) -> Pubkey {
        pda(&[b"table", self.house(w).as_ref(), &id.to_le_bytes()], &self.pid).0
    }
    fn seal(&self, table: &Pubkey) -> Pubkey {
        pda(&[b"seal", table.as_ref()], &self.pid).0
    }
    fn ata(owner: &Pubkey, mint: &Pubkey) -> Pubkey {
        let i = ids();
        pda(&[owner.as_ref(), i.token.as_ref(), mint.as_ref()], &i.ata).0
    }
    fn permission(a: &Pubkey) -> Pubkey {
        pda(&[b"permission:", a.as_ref()], &ids().acl).0
    }

    fn ix(&self, name: &str, args: &[u8], metas: Vec<AccountMeta>) -> Instruction {
        let mut d = sha8("global", name);
        d.extend_from_slice(args);
        Instruction { program_id: self.pid, accounts: metas, data: d }
    }
}

fn w(k: &Pubkey) -> AccountMeta {
    AccountMeta::new(*k, false)
}
fn r(k: &Pubkey) -> AccountMeta {
    AccountMeta::new_readonly(*k, false)
}
fn ws(k: &Pubkey) -> AccountMeta {
    AccountMeta::new(*k, true)
}
fn rs(k: &Pubkey) -> AccountMeta {
    AccountMeta::new_readonly(*k, true)
}

fn catalogue_bytes(w: &World, tweak: impl Fn(usize, &mut Vec<u8>)) -> Vec<u8> {
    let mut out = vec![];
    for (i, (dec, expo, kind, _)) in CAT.iter().enumerate() {
        let mut e = vec![];
        e.extend_from_slice(w.mints[i].as_ref());
        e.extend_from_slice(w.feeds[i].as_ref());
        e.extend_from_slice(&[*dec, *expo, *kind, 1]);
        e.extend_from_slice(b"TOKEN\0\0\0");
        tweak(i, &mut e);
        out.extend(e);
    }
    out
}

// ── normalization: blank out what depends on the program id ──
fn norm_house(mut d: Vec<u8>) -> Vec<u8> {
    d[8 + 864] = 0;
    d[8 + 865] = 0;
    d
}
fn norm_pool(mut d: Vec<u8>) -> Vec<u8> {
    d[8..40].fill(0);
    d[8 + 113] = 0;
    d
}
fn norm_table(mut d: Vec<u8>) -> Vec<u8> {
    d[8..40].fill(0); // house
    d[8 + 997..8 + 1029].fill(0); // commitment
    d[8 + 1095..8 + 1127].fill(0); // crank
    d[8 + 1143] = 0;
    d[8 + 1144] = 0;
    d
}
fn norm_seal(mut d: Vec<u8>) -> Vec<u8> {
    d[8..40].fill(0);
    d[8 + 529] = 0;
    d
}

fn events(logs: &[String], keys: &[Pubkey]) -> Vec<Vec<u8>> {
    use base64::Engine;
    logs.iter()
        .filter_map(|l| l.strip_prefix("Program data: "))
        .map(|b| {
            let mut v = base64::engine::general_purpose::STANDARD.decode(b.trim()).unwrap();
            for k in keys {
                let kb = k.as_ref();
                let mut j = 0;
                while j + 32 <= v.len() {
                    if &v[j..j + 32] == kb {
                        v[j..j + 32].fill(0xEE);
                    }
                    j += 1;
                }
            }
            v
        })
        .collect()
}

struct Diff {
    fails: Vec<String>,
    steps: usize,
}

impl Diff {
    fn eq<T: PartialEq + std::fmt::Debug>(&mut self, what: &str, a: T, b: T) {
        self.steps += 1;
        if a != b {
            let sa = format!("{a:?}");
            let sb = format!("{b:?}");
            self.fails.push(format!("MISMATCH {what}\n   old: {}\n   new: {}", &sa[..sa.len().min(600)], &sb[..sb.len().min(600)]));
        }
    }
    fn check(&mut self, what: &str, ok: bool) {
        self.steps += 1;
        if !ok {
            self.fails.push(format!("FAILED {what}"));
        }
    }
}

/// Runs one step on both programs and compares outcome and events.
fn both(
    d: &mut Diff,
    envs: &mut [Env; 2],
    label: &str,
    build: impl Fn(&Env) -> (Vec<Instruction>, Pubkey),
    keys: impl Fn(&Env) -> Vec<Pubkey>,
) -> Outcome {
    let mut outs = vec![];
    let mut evs = vec![];
    let mut cpis = vec![];
    for e in envs.iter_mut() {
        let (ixs, payer) = build(e);
        let (o, logs, inner) = e.send_full(label, ixs, &payer);
        let specific = program_keys(e);
        let swap = |k: &Pubkey| specific.iter().position(|s| s == k).map(|n| Pubkey::new_from_array([0xE0 ^ n as u8; 32])).unwrap_or(*k);
        cpis.push(
            inner
                .into_iter()
                .map(|(prog, ks, mut data)| {
                    for (n, s) in specific.iter().enumerate() {
                        let mut j = 0;
                        while j + 32 <= data.len() {
                            if &data[j..j + 32] == s.as_ref() {
                                data[j..j + 32].fill(0xE0 ^ n as u8);
                            }
                            j += 1;
                        }
                    }
                    (swap(&prog), ks.iter().map(swap).collect::<Vec<_>>(), data)
                })
                .collect::<Vec<_>>(),
        );
        if std::env::var("OUTCOMES").is_ok() && e.name == "new" {
            println!("  {label}: {o:?}");
        }
        if std::env::var("LOGS").is_ok() {
            println!("[{}] {label}: {:?}\n  {}", e.name, o, logs.join("\n  "));
        }
        evs.push(events(&logs, &keys(e)));
        outs.push(o);
    }
    d.eq(&format!("{label}: outcome"), outs[0].clone(), outs[1].clone());
    d.eq(&format!("{label}: events"), evs[0].clone(), evs[1].clone());
    d.eq(&format!("{label}: cpis"), cpis[0].clone(), cpis[1].clone());
    outs[1].clone()
}

/// The program ids the two builds were compiled with.
fn anchor_id() -> Pubkey {
    id_in("programs/oxturn-anchor/src/lib.rs", "declare_id!(\"")
}
fn pinocchio_id() -> Pubkey {
    id_in("programs/oxturn/src/lib.rs", "address!(\"")
}
fn id_in(file: &str, marker: &str) -> Pubkey {
    let src = std::fs::read_to_string(format!("{REPO}/{file}")).unwrap();
    let at = src.find(marker).unwrap() + marker.len();
    pk(&src[at..at + src[at..].find('"').unwrap()])
}

/// Moves both clocks one slot on, keeping the wall-clock time.
fn next_slot(envs: &mut [Env; 2]) {
    for e in envs.iter_mut() {
        let c: Clock = e.svm.get_sysvar();
        e.clock(c.slot + 1, c.unix_timestamp);
    }
}

fn main() {
    let i = ids();
    let w = World::new();
    let (old_id, new_id) = (anchor_id(), pinocchio_id());
    let mut envs = [
        Env::new("old", old_id, &format!("{REPO}/target/deploy/oxturn_anchor.so"), false),
        Env::new("new", new_id, &format!("{REPO}/target/deploy/oxturn.so"), false),
    ];
    let mut d = Diff { fails: vec![], steps: 0 };
    let auth = w.authority.pubkey();
    let none = |_: &Env| vec![];
    let house_keys = |e: &Env| vec![e.house(&World::new())];

    // ── init_house ──
    let cat = catalogue_bytes(&w, |_, _| {});
    let mut args = vec![];
    args.extend_from_slice(w.usdc.as_ref());
    args.extend_from_slice(i.validator.as_ref());
    args.extend_from_slice(&cat);
    let bad_cat = catalogue_bytes(&w, |k, e| {
        if k == 3 {
            e[64] = 13; // decimals > 12
        }
    });
    let mut bad_args = args[..64].to_vec();
    bad_args.extend_from_slice(&bad_cat);
    both(&mut d, &mut envs, "init_house bad catalogue", |e| {
        (vec![e.ix("init_house", &bad_args, vec![ws(&auth), w_(e.house(&w)), w_(e.pool(&w)), r(&i.system)])], auth)
    }, none);
    let dup_cat = catalogue_bytes(&w, |k, e| {
        if k == 6 {
            e[..32].copy_from_slice(World::new().mints[1].as_ref());
        }
    });
    let mut dup_args = args[..64].to_vec();
    dup_args.extend_from_slice(&dup_cat);
    both(&mut d, &mut envs, "init_house lists a token twice", |e| {
        (vec![e.ix("init_house", &dup_args, vec![ws(&auth), w_(e.house(&w)), w_(e.pool(&w)), r(&i.system)])], auth)
    }, none);
    let auth_before: Vec<u64> = envs.iter().map(|e| e.account(&auth).unwrap().lamports).collect();
    both(&mut d, &mut envs, "init_house", |e| {
        (vec![e.ix("init_house", &args, vec![ws(&auth), w_(e.house(&w)), w_(e.pool(&w)), r(&i.system)])], auth)
    }, none);
    let spent: Vec<u64> = envs.iter().zip(auth_before.iter()).map(|(e, b)| b - e.account(&auth).unwrap().lamports).collect();
    d.eq("init_house: authority spent", spent[0], spent[1]);
    d.eq("house data", norm_house(envs[0].data(&envs[0].house(&w)).unwrap()), norm_house(envs[1].data(&envs[1].house(&w)).unwrap()));
    d.eq("pool data", norm_pool(envs[0].data(&envs[0].pool(&w)).unwrap()), norm_pool(envs[1].data(&envs[1].pool(&w)).unwrap()));
    d.eq("pool lamports", envs[0].account(&envs[0].pool(&w)).unwrap().lamports, envs[1].account(&envs[1].pool(&w)).unwrap().lamports);
    both(&mut d, &mut envs, "init_house again", |e| {
        (vec![e.ix("init_house", &args, vec![ws(&auth), w_(e.house(&w)), w_(e.pool(&w)), r(&i.system)])], auth)
    }, none);

    // ── set_catalogue ──
    let stranger = w.payer.pubkey();
    both(&mut d, &mut envs, "set_catalogue stranger", |e| (vec![e.ix("set_catalogue", &cat, vec![rs(&stranger), w_(e.house(&w))])], stranger), none);
    let moved = catalogue_bytes(&w, |k, e| {
        if k == 2 {
            e[0] ^= 1;
        }
    });
    both(&mut d, &mut envs, "set_catalogue moves a listed mint", |e| (vec![e.ix("set_catalogue", &moved, vec![rs(&auth), w_(e.house(&w))])], auth), none);
    let off = catalogue_bytes(&w, |k, e| {
        if k == 9 {
            e[67] = 0;
        }
    });
    both(&mut d, &mut envs, "set_catalogue switch off", |e| (vec![e.ix("set_catalogue", &off, vec![rs(&auth), w_(e.house(&w))])], auth), none);
    both(&mut d, &mut envs, "set_catalogue switch on", |e| (vec![e.ix("set_catalogue", &cat, vec![rs(&auth), w_(e.house(&w))])], auth), none);
    let mut nonbool = cat.clone();
    nonbool[67] = 2;
    both(&mut d, &mut envs, "set_catalogue non-bool", |e| (vec![e.ix("set_catalogue", &nonbool, vec![rs(&auth), w_(e.house(&w))])], auth), none);
    d.eq("house after catalogue", norm_house(envs[0].data(&envs[0].house(&w)).unwrap()), norm_house(envs[1].data(&envs[1].house(&w)).unwrap()));

    // ── open_table ──
    let open_args = |price: u64, rtp: u16, pick: u64| {
        let mut a = price.to_le_bytes().to_vec();
        a.extend_from_slice(&rtp.to_le_bytes());
        a.extend_from_slice(&pick.to_le_bytes());
        a
    };
    for (label, a) in [("open_table zero price", open_args(0, 9200, 1000)), ("open_table rtp", open_args(1, 7999, 1000)), ("open_table clock", open_args(1, 9200, 6001))] {
        both(&mut d, &mut envs, label, |e| {
            let t = e.table(&w, 0);
            (vec![e.ix("open_table", &a, vec![ws(&auth), w_(e.house(&w)), w_(t), w_(e.seal(&t)), r(&i.system)])], auth)
        }, none);
    }
    both(&mut d, &mut envs, "open_table stranger", |e| {
        let t = e.table(&w, 0);
        (vec![e.ix("open_table", &open_args(20_000_000, 9200, 1000), vec![ws(&stranger), w_(e.house(&w)), w_(t), w_(e.seal(&t)), r(&i.system)])], stranger)
    }, none);
    let price = 20_000_000u64;
    for id in 0..2u64 {
        both(&mut d, &mut envs, &format!("open_table {id}"), |e| {
            let t = e.table(&w, id);
            (vec![e.ix("open_table", &open_args(price, 9200, 1000), vec![ws(&auth), w_(e.house(&w)), w_(t), w_(e.seal(&t)), r(&i.system)])], auth)
        }, none);
    }
    let t0: Vec<Pubkey> = envs.iter().map(|e| e.table(&w, 0)).collect();
    d.eq("table 0 data", norm_table(envs[0].data(&t0[0]).unwrap()), norm_table(envs[1].data(&t0[1]).unwrap()));
    d.eq("table 0 lamports", envs[0].account(&t0[0]).unwrap().lamports, envs[1].account(&t0[1]).unwrap().lamports);
    d.eq("seal 0 data", norm_seal(envs[0].data(&envs[0].seal(&t0[0])).unwrap()), norm_seal(envs[1].data(&envs[1].seal(&t0[1])).unwrap()));
    d.eq("house after open", norm_house(envs[0].data(&envs[0].house(&w)).unwrap()), norm_house(envs[1].data(&envs[1].house(&w)).unwrap()));

    // ── chip_in ──
    let p0 = w.players[0].pubkey();
    both(&mut d, &mut envs, "chip_in", |e| {
        let mut a = 7u64.to_le_bytes().to_vec();
        a.extend_from_slice(&123u64.to_le_bytes());
        (vec![e.ix("chip_in", &a, vec![rs(&p0), r(&e.house(&w))])], p0)
    }, house_keys);

    // ── permissions (stand-in permission and magic programs) ──
    both(&mut d, &mut envs, "pool_permission", |e| {
        let pool = e.pool(&w);
        (vec![e.ix("pool_permission", &[], vec![ws(&auth), w_(pool), w_(Env::permission(&pool)), r(&i.acl), w_(i.vault), r(&i.magic)])], auth)
    }, none);
    d.eq("pool after permission", norm_pool(envs[0].data(&envs[0].pool(&w)).unwrap()), norm_pool(envs[1].data(&envs[1].pool(&w)).unwrap()));
    both(&mut d, &mut envs, "seal_permission", |e| {
        let t = e.table(&w, 0);
        let s = e.seal(&t);
        (vec![e.ix("seal_permission", &[], vec![ws(&auth), w_(t), r(&s), w_(Env::permission(&s)), r(&i.acl), w_(i.vault), r(&i.magic)])], auth)
    }, none);

    // ── take_seat ──
    let take = |e: &Env, p: &Pubkey, t: &Pubkey| -> Vec<Instruction> {
        let s = e.seal(t);
        let identity = pda(&[b"identity"], &e.pid).0;
        vec![e.ix(
            "take_seat",
            &[7],
            vec![
                ws(p),
                r(&e.house(&w)),
                w_(*t),
                r(&s),
                r(&Env::permission(&s)),
                w_(Env::ata(p, &w.usdc)),
                w_(Env::ata(t, &w.usdc)),
                w_(i.queue),
                r(&i.token),
                r(&identity),
                r(&i.vrf),
                r(&i.slot_hashes),
                r(&i.system),
            ],
        )]
    };
    both(&mut d, &mut envs, "take_seat before the seal is private", |e| (take(e, &p0, &e.table(&w, 0)), p0), none);
    for e in envs.iter_mut() {
        for id in 0..2u64 {
            let t = e.table(&w, id);
            let s = e.seal(&t);
            e.set(Env::permission(&s), i.acl, vec![1, 255], 1_000_000);
            e.token_account(Env::ata(&t, &w.usdc), &w.usdc, &t, 0);
        }
        for p in w.players.iter() {
            e.token_account(Env::ata(&p.pubkey(), &w.usdc), &w.usdc, &p.pubkey(), 100_000_000);
        }
        e.token_account(Env::ata(&auth, &w.usdc), &w.usdc, &auth, 0);
    }
    let table_keys = |e: &Env| vec![e.table(&World::new(), 0), e.table(&World::new(), 1), e.table(&World::new(), 2), e.house(&World::new())];
    let stray = Pubkey::new_from_array([77; 32]);
    for e in envs.iter_mut() {
        let t = e.table(&w, 0);
        e.token_account(stray, &w.usdc, &t, 0);
    }
    both(&mut d, &mut envs, "take_seat paying into a table account that isn't its ATA", |e| {
        let mut ix = take(e, &p0, &e.table(&w, 0));
        ix[0].accounts[6] = w_(stray);
        (ix, p0)
    }, none);
    for (k, p) in w.players.iter().enumerate() {
        let pkey = p.pubkey();
        both(&mut d, &mut envs, &format!("take_seat {k}"), |e| (take(e, &pkey, &e.table(&w, 0)), pkey), table_keys);
        if k == 1 {
            both(&mut d, &mut envs, "take_seat twice", |e| (take(e, &p0, &e.table(&w, 0)), p0), none);
        }
    }
    let p8 = w.payer.pubkey();
    for e in envs.iter_mut() {
        e.token_account(Env::ata(&p8, &w.usdc), &w.usdc, &p8, 100_000_000);
    }
    both(&mut d, &mut envs, "take_seat when full", |e| (take(e, &p8, &e.table(&w, 0)), p8), none);
    let refund = |e: &Env, payer: &Pubkey, id: u64, seats: &[Pubkey]| {
        let t = e.table(&w, id);
        let mut m = vec![rs(payer), r(&e.house(&w)), w_(t), w_(Env::ata(&t, &w.usdc)), r(&i.token)];
        m.extend(seats.iter().map(|s| w_(Env::ata(s, &w.usdc))));
        vec![e.ix("refund_stuck", &[], m)]
    };
    let all_seats: Vec<Pubkey> = w.players.iter().map(|p| p.pubkey()).collect();
    both(&mut d, &mut envs, "refund_stuck right after the eighth seat", |e| (refund(e, &w.players[5].pubkey(), 0, &all_seats), w.players[5].pubkey()), none);
    d.eq("table 0 seated", norm_table(envs[0].data(&t0[0]).unwrap()), norm_table(envs[1].data(&t0[1]).unwrap()));
    d.eq("table 0 usdc", envs[0].token_balance(&Env::ata(&t0[0], &w.usdc)), envs[1].token_balance(&Env::ata(&t0[1], &w.usdc)));

    // ── leave_seat / cancel_table on table 1 ──
    for k in 0..3 {
        let pkey = w.players[k].pubkey();
        both(&mut d, &mut envs, &format!("take_seat t1 {k}"), |e| (take(e, &pkey, &e.table(&w, 1)), pkey), table_keys);
    }
    let leave = |e: &Env, p: &Pubkey| {
        let t = e.table(&w, 1);
        vec![e.ix("leave_seat", &[], vec![rs(p), r(&e.house(&w)), w_(t), w_(Env::ata(p, &w.usdc)), w_(Env::ata(&t, &w.usdc)), r(&i.token)])]
    };
    let p1 = w.players[1].pubkey();
    let p5 = w.players[5].pubkey();
    both(&mut d, &mut envs, "leave_seat not seated", |e| (leave(e, &p5), p5), none);
    both(&mut d, &mut envs, "leave_seat", |e| (leave(e, &p1), p1), none);
    let t1: Vec<Pubkey> = envs.iter().map(|e| e.table(&w, 1)).collect();
    d.eq("table 1 after leave", norm_table(envs[0].data(&t1[0]).unwrap()), norm_table(envs[1].data(&t1[1]).unwrap()));
    let cancel = |e: &Env, payer: &Pubkey, seats: &[Pubkey]| {
        let t = e.table(&w, 1);
        let mut m = vec![rs(payer), r(&e.house(&w)), w_(t), w_(Env::ata(&t, &w.usdc)), r(&i.token)];
        m.extend(seats.iter().map(|s| w_(Env::ata(s, &w.usdc))));
        vec![e.ix("cancel_table", &[], m)]
    };
    let seated = [w.players[0].pubkey(), w.players[2].pubkey()];
    both(&mut d, &mut envs, "cancel_table stranger too early", |e| (cancel(e, &p5, &seated), p5), none);
    both(&mut d, &mut envs, "cancel_table wrong count", |e| (cancel(e, &auth, &seated[..1]), auth), none);
    both(&mut d, &mut envs, "cancel_table wrong order", |e| (cancel(e, &auth, &[seated[1], seated[0]]), auth), none);
    let stray_seat = Pubkey::new_from_array([78; 32]);
    for e in envs.iter_mut() {
        e.token_account(stray_seat, &w.usdc, &seated[0], 0);
    }
    both(&mut d, &mut envs, "cancel_table refunding to an account that isn't the seat's ATA", |e| {
        let mut ix = cancel(e, &auth, &seated);
        ix[0].accounts[5] = w_(stray_seat);
        (ix, auth)
    }, none);
    for e in envs.iter_mut() {
        e.clock(1_100, T0 + 1_800);
    }
    both(&mut d, &mut envs, "cancel_table stranger after wait", |e| (cancel(e, &p5, &seated), p5), none);
    d.eq("table 1 cancelled", norm_table(envs[0].data(&t1[0]).unwrap()), norm_table(envs[1].data(&t1[1]).unwrap()));

    // ── on_rip ──
    let rip = |e: &Env, signer: &Pubkey, seed: u8| {
        let t = e.table(&w, 0);
        let mut a = vec![seed; 32];
        a[0] = 1;
        vec![e.ix("on_rip", &a, vec![rs(signer), w_(t), w_(e.seal(&t))])]
    };
    let vrf_identity = |e: &Env| pda(&[b"identity", e.pid.as_ref()], &i.vrf).0;
    both(&mut d, &mut envs, "on_rip wrong signer", |e| (rip(e, &auth, 9), auth), none);
    both(&mut d, &mut envs, "on_rip", |e| (rip(e, &vrf_identity(e), 9), auth), none);
    both(&mut d, &mut envs, "on_rip duplicate", |e| (rip(e, &vrf_identity(e), 10), auth), none);
    d.eq("seal 0 seeded", norm_seal(envs[0].data(&envs[0].seal(&t0[0])).unwrap()), norm_seal(envs[1].data(&envs[1].seal(&t0[1])).unwrap()));

    // ── deal ──
    let now = T0 + 1_800;
    for e in envs.iter_mut() {
        for (k, (_, _, _, price)) in CAT.iter().enumerate() {
            let mut f = vec![0u8; 134];
            f[0..8].copy_from_slice(&[234, 161, 14, 36, 172, 239, 15, 232]);
            f[40] = 1;
            f[41..73].copy_from_slice(w.feeds[k].as_ref());
            f[73..81].copy_from_slice(&price.to_le_bytes());
            f[93..101].copy_from_slice(&(now - 5).to_le_bytes());
            f[125..133].copy_from_slice(&55u64.to_le_bytes());
            e.set(w.feeds[k], i.oracle, f, 1_000_000);
        }
        let pool = e.pool(&w);
        for k in 0..10 {
            e.token_account(Env::ata(&pool, &w.mints[k]), &w.mints[k], &pool, 10u64.pow(18));
        }
    }
    let deal = |e: &Env, rem_override: Option<(usize, Pubkey)>| {
        let t = e.table(&w, 0);
        let pool = e.pool(&w);
        let mut m = vec![
            rs(&auth),
            r(&e.house(&w)),
            w_(t),
            w_(e.seal(&t)),
            w_(pool),
            w_(Env::ata(&t, &w.usdc)),
            w_(Env::ata(&auth, &w.usdc)),
            r(&i.token),
        ];
        m.extend(w.feeds.iter().map(r));
        m.extend(w.mints.iter().map(|mint| r(&Env::ata(&pool, mint))));
        if let Some((k, key)) = rem_override {
            m[8 + k] = r(&key);
        }
        vec![e.ix("deal", &[], m)]
    };
    both(&mut d, &mut envs, "deal wrong feed", |e| (deal(e, Some((2, w.feeds[3]))), auth), none);
    let stray_house = Pubkey::new_from_array([79; 32]);
    for e in envs.iter_mut() {
        e.token_account(stray_house, &w.usdc, &auth, 0);
    }
    both(&mut d, &mut envs, "deal paying the House into an account that isn't its ATA", |e| {
        let mut ix = deal(e, None);
        ix[0].accounts[6] = w_(stray_house);
        (ix, auth)
    }, none);
    let stray_stock = Pubkey::new_from_array([80; 32]);
    for e in envs.iter_mut() {
        let pool = e.pool(&w);
        e.token_account(stray_stock, &w.mints[0], &pool, 10u64.pow(18));
    }
    both(&mut d, &mut envs, "deal counting stock outside the pool's ATA", |e| (deal(e, Some((10, stray_stock))), auth), none);
    both(&mut d, &mut envs, "deal pool account elsewhere", |e| (deal(e, Some((14, Pubkey::new_from_array([9; 32])))), auth), none);
    both(&mut d, &mut envs, "deal", |e| (deal(e, None), auth), table_keys);
    d.eq("table 0 dealt", norm_table(envs[0].data(&t0[0]).unwrap()), norm_table(envs[1].data(&t0[1]).unwrap()));
    d.eq("seal 0 dealt", norm_seal(envs[0].data(&envs[0].seal(&t0[0])).unwrap()), norm_seal(envs[1].data(&envs[1].seal(&t0[1])).unwrap()));
    d.eq("pool dealt", norm_pool(envs[0].data(&envs[0].pool(&w)).unwrap()), norm_pool(envs[1].data(&envs[1].pool(&w)).unwrap()));
    d.eq("house usdc", envs[0].token_balance(&Env::ata(&auth, &w.usdc)), envs[1].token_balance(&Env::ata(&auth, &w.usdc)));
    for (k, e) in envs.iter().enumerate() {
        let td = e.data(&t0[k]).unwrap();
        d.check(&format!("{} commitment is sha256 of the deal", e.name), commitment_ok(&td, &t0[k], &e.data(&e.seal(&t0[k])).unwrap(), &w));
    }
    both(&mut d, &mut envs, "deal again", |e| (deal(e, None), auth), none);

    // ── post_seal, arm_referee ──
    both(&mut d, &mut envs, "post_seal", |e| {
        (vec![e.ix("post_seal", &[], vec![ws(&auth), w_(e.table(&w, 0)), r(&i.magic), w_(i.magic_ctx)])], auth)
    }, none);
    let crank = |e: &Env| pda(&[b"crank", e.table(&w, 0).as_ref(), &[0u8; 32]], &i.hydra).0;
    let arm = |e: &Env, c: Pubkey| {
        let t = e.table(&w, 0);
        vec![e.ix("arm_referee", &[], vec![rs(&auth), w_(t), r(&e.seal(&t)), w_(c), w_(i.vault), r(&i.magic), r(&i.hydra)])]
    };
    both(&mut d, &mut envs, "arm_referee wrong crank", |e| (arm(e, Pubkey::new_from_array([3; 32])), auth), none);
    both(&mut d, &mut envs, "arm_referee", |e| (arm(e, crank(e)), auth), none);
    both(&mut d, &mut envs, "arm_referee twice", |e| (arm(e, crank(e)), auth), none);
    for (k, e) in envs.iter().enumerate() {
        let td = e.data(&t0[k]).unwrap();
        d.check(&format!("{} crank recorded", e.name), td[8 + 1095..8 + 1127] == crank(e).to_bytes());
    }

    // ── referee, picks ──
    let referee = |e: &Env, with_trigger: bool| {
        let t = e.table(&w, 0);
        let mut v = vec![];
        if with_trigger {
            v.push(Instruction { program_id: i.hydra, accounts: vec![w_(crank(e)), ws(&w.payer.pubkey()), r(&i.ixs_sysvar)], data: vec![1] });
        }
        v.push(e.ix("referee", &[], vec![w_(t), r(&e.seal(&t)), r(&i.ixs_sysvar)]));
        v
    };
    both(&mut d, &mut envs, "referee called directly", |e| (referee(e, false), auth), none);
    both(&mut d, &mut envs, "referee before the deadline", |e| (referee(e, true), w.payer.pubkey()), none);
    let state = |e: &Env| {
        let td = e.data(&e.table(&w, 0)).unwrap();
        let order: [u8; 8] = td[8 + 316..8 + 324].try_into().unwrap();
        let picks = td[8 + 324];
        let deadline = u64::from_le_bytes(td[8 + 333..8 + 341].try_into().unwrap());
        let seats: Vec<Pubkey> = (0..8).map(|k| Pubkey::new_from_array(td[8 + 59 + 32 * k..8 + 91 + 32 * k].try_into().unwrap())).collect();
        let cards: Vec<(bool, bool, u8, u64)> = (0..24)
            .map(|k| {
                let c = &td[8 + 341 + 23 * k..8 + 341 + 23 * (k + 1)];
                (c[2] == 1, c[3] == 1, c[4], u64::from_le_bytes(c[15..23].try_into().unwrap()))
            })
            .collect();
        (order, picks, deadline, seats, cards, td[8 + 40])
    };
    let keypair_of = |k: &Pubkey| w.players.iter().find(|p| p.pubkey() == *k).unwrap().pubkey();
    let pick = |e: &Env, who: &Pubkey, card: u8| {
        let t = e.table(&w, 0);
        vec![e.ix("pick", &[card], vec![rs(who), w_(t), r(&e.seal(&t))])]
    };
    let auto = |e: &Env| {
        let t = e.table(&w, 0);
        vec![e.ix("auto_pick", &[], vec![rs(&auth), w_(t), r(&e.seal(&t))])]
    };
    let deliver = |e: &Env, card: usize, wrong_owner: bool| {
        let t = e.table(&w, 0);
        let td = e.data(&t).unwrap();
        let c = &td[8 + 341 + 23 * card..8 + 341 + 23 * (card + 1)];
        let mint = w.mints[(c[0] as usize).min(9)];
        let seat = (c[4] as usize).min(7);
        let mut owner = Pubkey::new_from_array(td[8 + 59 + 32 * seat..8 + 91 + 32 * seat].try_into().unwrap());
        if wrong_owner {
            owner = w.payer.pubkey();
        }
        let pool = e.pool(&w);
        vec![e.ix(
            "deliver",
            &[card as u8],
            vec![rs(&auth), r(&e.house(&w)), w_(t), w_(pool), w_(Env::ata(&pool, &mint)), w_(Env::ata(&owner, &mint)), r(&i.token)],
        )]
    };
    for e in envs.iter_mut() {
        for p in w.players.iter().map(|p| p.pubkey()).chain([w.payer.pubkey(), auth]) {
            for mint in w.mints.iter() {
                e.token_account(Env::ata(&p, mint), mint, &p, 0);
            }
        }
    }
    let open_slab = |e: &Env, card: u8| {
        let t = e.table(&w, 0);
        vec![e.ix("open_slab", &[card], vec![rs(&auth), w_(t), r(&e.seal(&t))])]
    };
    let card_of = |e: &Env, card: usize| -> [u8; 23] {
        let td = e.data(&e.table(&w, 0)).unwrap();
        td[8 + 341 + 23 * card..8 + 341 + 23 * (card + 1)].try_into().unwrap()
    };
    let mut first_slab = true;
    let mut slabs_picked = 0;
    let mut k = 0;
    loop {
        let (order, picks, deadline, seats, cards, status) = state(&envs[1]);
        d.eq(&format!("pick {k} state"), state(&envs[0]).1, picks);
        if status != 3 {
            break;
        }
        let round = picks as usize / 8;
        let pos = picks as usize % 8;
        let seat = order[if round % 2 == 0 { pos } else { 7 - pos }] as usize;
        let who = keypair_of(&seats[seat]);
        let open: Vec<usize> = (0..24).filter(|&c| cards[c].2 == 255).collect();
        let slab = open.iter().copied().find(|&c| cards[c].0 && !cards[c].1);
        let face = open.iter().copied().filter(|&c| !(cards[c].0 && !cards[c].1)).max_by_key(|&c| cards[c].3);
        let choice = if seat % 2 == 0 { slab.or(face) } else { face.or(slab) }.unwrap() as u8;
        let is_slab = cards[choice as usize].0 && !cards[choice as usize].1;
        if k == 0 {
            both(&mut d, &mut envs, "open_slab on a card nobody picked", |e| (open_slab(e, choice), auth), none);
            let other = w.players.iter().map(|p| p.pubkey()).find(|p| *p != who).unwrap();
            both(&mut d, &mut envs, "pick out of turn", |e| (pick(e, &other, 0), other), none);
            both(&mut d, &mut envs, "auto_pick while the clock runs", |e| (auto(e), auth), none);
            both(&mut d, &mut envs, "pick no such card", |e| (pick(e, &who, 24), who), none);
        }
        if k == 1 {
            let taken = (0..24).find(|&c| cards[c].2 != 255).unwrap() as u8;
            both(&mut d, &mut envs, "pick a taken card", |e| (pick(e, &who, taken), who), none);
            if !(cards[taken as usize].0) {
                both(&mut d, &mut envs, "open_slab on a face-up card", |e| (open_slab(e, taken), auth), none);
            }
        }
        if is_slab && first_slab && k != 5 && k != 11 {
            // Peek-and-revert: pick a slab and read it in the same transaction.
            both(&mut d, &mut envs, "pick a slab and open it in one transaction", |e| {
                let mut v = pick(e, &who, choice);
                v.extend(open_slab(e, choice));
                (v, who)
            }, table_keys);
        }
        if k == 5 {
            for e in envs.iter_mut() {
                let s = deadline + 1;
                e.clock(s, now + 10);
            }
            both(&mut d, &mut envs, "auto_pick inside the referee grace", |e| (auto(e), auth), none);
            both(&mut d, &mut envs, "referee pick", |e| (referee(e, true), w.payer.pubkey()), table_keys);
        } else if k == 11 {
            for e in envs.iter_mut() {
                let s = deadline + 1_001;
                e.clock(s, now + 20);
            }
            both(&mut d, &mut envs, "auto_pick after the grace", |e| (auto(e), auth), table_keys);
        } else {
            both(&mut d, &mut envs, &format!("pick {k}"), |e| (pick(e, &who, choice), who), table_keys);
            if is_slab {
                slabs_picked += 1;
                for e in envs.iter() {
                    let c = card_of(e, choice as usize);
                    let blank = c[0] == 255 && c[1] == 255 && c[3] == 0 && c[7..23].iter().all(|&b| b == 0);
                    d.check(&format!("{} pick {k}: the slab stays blank", e.name), blank);
                }
                if first_slab {
                    first_slab = false;
                    both(&mut d, &mut envs, "open_slab in the pick's own slot", |e| (open_slab(e, choice), auth), none);
                    both(&mut d, &mut envs, "deliver an unopened slab", |e| (deliver(e, choice as usize, false), auth), none);
                    next_slot(&mut envs);
                    both(&mut d, &mut envs, "open_slab", |e| (open_slab(e, choice), auth), table_keys);
                    both(&mut d, &mut envs, "open_slab twice", |e| (open_slab(e, choice), auth), table_keys);
                    for e in envs.iter() {
                        d.check(&format!("{} slab opened", e.name), card_of(e, choice as usize)[3] == 1);
                    }
                } else if k > 5 && slabs_picked % 2 == 0 {
                    next_slot(&mut envs);
                    both(&mut d, &mut envs, &format!("open_slab {k}"), |e| (open_slab(e, choice), auth), table_keys);
                }
            }
        }
        if k == 5 {
            // The referee's tick opened every slab picked before it.
            for e in envs.iter() {
                let pending = (0..24).filter(|&c| {
                    let b = card_of(e, c);
                    b[4] != 255 && b[2] == 1 && b[3] == 0 && b[5] as usize != k
                });
                d.check(&format!("{} referee opened earlier slabs", e.name), pending.count() == 0);
            }
        }
        k += 1;
        if k > 30 {
            break;
        }
    }
    // After the draft, the crank's next tick opens whatever is still sealed.
    next_slot(&mut envs);
    both(&mut d, &mut envs, "referee opens the last slabs", |e| (referee(e, true), w.payer.pubkey()), table_keys);
    for e in envs.iter() {
        let sealed = (0..24).filter(|&c| {
            let b = card_of(e, c);
            b[2] == 1 && b[3] == 0
        });
        d.check(&format!("{} every slab open after the draft", e.name), sealed.count() == 0);
    }
    d.eq("table 0 drafted", norm_table(envs[0].data(&t0[0]).unwrap()), norm_table(envs[1].data(&t0[1]).unwrap()));

    // ── deliver, close ──
    let close = |e: &Env| {
        let t = e.table(&w, 0);
        vec![e.ix("close_night", &[], vec![ws(&auth), w_(t), r(&e.seal(&t)), r(&i.magic), w_(i.magic_ctx)])]
    };
    both(&mut d, &mut envs, "close_night before delivery", |e| (close(e), auth), none);
    both(&mut d, &mut envs, "deliver to the wrong seat", |e| (deliver(e, 0, true), auth), none);
    let stray_prize = Pubkey::new_from_array([81; 32]);
    for e in envs.iter_mut() {
        let c = card_of(e, 0);
        let td = e.data(&e.table(&w, 0)).unwrap();
        let seat = c[4] as usize;
        let owner = Pubkey::new_from_array(td[8 + 59 + 32 * seat..8 + 91 + 32 * seat].try_into().unwrap());
        e.token_account(stray_prize, &w.mints[c[0] as usize], &owner, 0);
    }
    both(&mut d, &mut envs, "deliver to an account of the seat that isn't its ATA", |e| {
        let mut ix = deliver(e, 0, false);
        ix[0].accounts[5] = w_(stray_prize);
        (ix, auth)
    }, none);
    both(&mut d, &mut envs, "deliver no such card", |e| (vec![e.ix("deliver", &[24], deliver(e, 0, false)[0].accounts.clone())], auth), none);
    for card in 0..24 {
        both(&mut d, &mut envs, &format!("deliver {card}"), |e| (deliver(e, card, false), auth), none);
    }
    both(&mut d, &mut envs, "deliver twice", |e| (deliver(e, 0, false), auth), none);
    d.eq("pool delivered", norm_pool(envs[0].data(&envs[0].pool(&w)).unwrap()), norm_pool(envs[1].data(&envs[1].pool(&w)).unwrap()));
    for p in w.players.iter().map(|p| p.pubkey()) {
        let bal = |e: &Env| w.mints.iter().map(|m| e.token_balance(&Env::ata(&p, m))).collect::<Vec<_>>();
        d.eq("player holdings", bal(&envs[0]), bal(&envs[1]));
    }
    both(&mut d, &mut envs, "close_night", |e| (close(e), auth), table_keys);
    d.eq("table 0 closed", norm_table(envs[0].data(&t0[0]).unwrap()), norm_table(envs[1].data(&t0[1]).unwrap()));
    both(&mut d, &mut envs, "close_night twice", |e| (close(e), auth), none);

    // ── withdraw_stock ──
    let withdraw = |e: &Env, signer: &Pubkey, slot: u8, amount: u64| {
        let pool = e.pool(&w);
        let mint = w.mints[(slot as usize).min(9)];
        let mut a = vec![slot];
        a.extend_from_slice(&amount.to_le_bytes());
        vec![e.ix("withdraw_stock", &a, vec![rs(signer), r(&e.house(&w)), r(&pool), w_(Env::ata(&pool, &mint)), w_(Env::ata(signer, &mint)), r(&i.token)])]
    };
    both(&mut d, &mut envs, "withdraw_stock stranger", |e| (withdraw(e, &stranger, 0, 1), stranger), none);
    both(&mut d, &mut envs, "withdraw_stock bad slot", |e| (withdraw(e, &auth, 10, 1), auth), none);
    both(&mut d, &mut envs, "withdraw_stock too much", |e| (withdraw(e, &auth, 0, 10u64.pow(18)), auth), none);
    both(&mut d, &mut envs, "withdraw_stock from a pool account that isn't its ATA", |e| {
        let mut ix = withdraw(e, &auth, 0, 1);
        ix[0].accounts[3] = w_(stray_stock);
        (ix, auth)
    }, none);
    both(&mut d, &mut envs, "withdraw_stock", |e| (withdraw(e, &auth, 0, 10u64.pow(17)), auth), none);
    d.eq("authority withdrew", envs[0].token_balance(&Env::ata(&auth, &w.mints[0])), envs[1].token_balance(&Env::ata(&auth, &w.mints[0])));

    // ── process_undelegation, called the way the delegation program calls it ──
    let undelegate = |e: &Env, id: u64, sign: bool, payer: &Pubkey| {
        let house = e.house(&w);
        let t = e.table(&w, id);
        let buffer = pda(&[b"undelegate-buffer", t.as_ref()], &i.dlp).0;
        let mut a = 3u32.to_le_bytes().to_vec();
        for s in [&b"table"[..], house.as_ref(), &id.to_le_bytes()] {
            a.extend_from_slice(&(s.len() as u32).to_le_bytes());
            a.extend_from_slice(s);
        }
        let bm = if sign { rs(&buffer) } else { r(&buffer) };
        vec![Instruction { program_id: e.pid, accounts: vec![w_(t), bm, ws(payer), r(&i.system)], data: [vec![196, 28, 41, 206, 48, 37, 51, 167], a].concat() }]
    };
    for e in envs.iter_mut() {
        let t = e.table(&w, 7);
        let buffer = pda(&[b"undelegate-buffer", t.as_ref()], &i.dlp).0;
        let mut data = vec![0u8; 1153];
        data[..8].copy_from_slice(&sha8("account", "Table"));
        data[100] = 42;
        e.set(buffer, i.dlp, data, 10_000_000);
    }
    let pay = w.payer.pubkey();
    both(&mut d, &mut envs, "process_undelegation unsigned buffer", |e| (undelegate(e, 7, false, &pay), pay), none);
    both(&mut d, &mut envs, "process_undelegation with seeds of another account", |e| {
        let mut ix = undelegate(e, 8, true, &pay);
        let t7 = e.table(&w, 7);
        ix[0].accounts[0] = w_(t7);
        ix[0].accounts[1] = rs(&pda(&[b"undelegate-buffer", t7.as_ref()], &i.dlp).0);
        (ix, pay)
    }, none);
    both(&mut d, &mut envs, "process_undelegation", |e| (undelegate(e, 7, true, &pay), pay), none);
    let t7: Vec<Option<Account>> = envs.iter().map(|e| e.account(&e.table(&w, 7))).collect();
    d.eq("undelegated table data", t7[0].as_ref().map(|a| a.data.clone()), t7[1].as_ref().map(|a| a.data.clone()));
    d.eq("undelegated table lamports", t7[0].as_ref().map(|a| a.lamports), t7[1].as_ref().map(|a| a.lamports));
    d.check("undelegated table owned by its program", t7[1].as_ref().map(|a| a.owner) == Some(envs[1].pid));

    // ── unknown instruction, short data ──
    both(&mut d, &mut envs, "unknown instruction", |e| (vec![Instruction { program_id: e.pid, accounts: vec![], data: vec![1, 2, 3, 4, 5, 6, 7, 8] }], auth), none);
    both(&mut d, &mut envs, "short data", |e| (vec![Instruction { program_id: e.pid, accounts: vec![], data: vec![1, 2] }], auth), none);
    both(&mut d, &mut envs, "missing accounts", |e| (vec![e.ix("pick", &[0], vec![rs(&auth)])], auth), none);

    // ── refund_stuck: a full table whose seed never comes ──
    both(&mut d, &mut envs, "open_table 2", |e| {
        let t = e.table(&w, 2);
        (vec![e.ix("open_table", &open_args(price, 9200, 1000), vec![ws(&auth), w_(e.house(&w)), w_(t), w_(e.seal(&t)), r(&i.system)])], auth)
    }, none);
    for e in envs.iter_mut() {
        let t = e.table(&w, 2);
        let s = e.seal(&t);
        e.set(Env::permission(&s), i.acl, vec![1, 255], 1_000_000);
        e.token_account(Env::ata(&t, &w.usdc), &w.usdc, &t, 0);
    }
    let p5 = w.players[5].pubkey();
    both(&mut d, &mut envs, "refund_stuck on an open table", |e| (refund(e, &p5, 2, &[]), p5), none);
    for (k, p) in w.players.iter().enumerate() {
        let pkey = p.pubkey();
        both(&mut d, &mut envs, &format!("take_seat t2 {k}"), |e| (take(e, &pkey, &e.table(&w, 2)), pkey), table_keys);
    }
    both(&mut d, &mut envs, "refund_stuck too early", |e| (refund(e, &p5, 2, &all_seats), p5), none);
    for e in envs.iter_mut() {
        let td = e.data(&e.table(&w, 2)).unwrap();
        let since = u64::from_le_bytes(td[8 + 325..8 + 333].try_into().unwrap());
        let ts = e.svm.get_sysvar::<Clock>().unix_timestamp;
        e.clock(since + 60_001, ts);
    }
    let stray_stuck = Pubkey::new_from_array([82; 32]);
    for e in envs.iter_mut() {
        e.token_account(stray_stuck, &w.usdc, &all_seats[0], 0);
    }
    both(&mut d, &mut envs, "refund_stuck to an account that isn't the seat's ATA", |e| {
        let mut ix = refund(e, &p5, 2, &all_seats);
        ix[0].accounts[5] = w_(stray_stuck);
        (ix, p5)
    }, none);
    both(&mut d, &mut envs, "refund_stuck wrong count", |e| (refund(e, &p5, 2, &all_seats[..7]), p5), none);
    let before: Vec<u64> = all_seats.iter().map(|s| envs[1].token_balance(&Env::ata(s, &w.usdc))).collect();
    both(&mut d, &mut envs, "refund_stuck", |e| (refund(e, &p5, 2, &all_seats), p5), none);
    let t2: Vec<Pubkey> = envs.iter().map(|e| e.table(&w, 2)).collect();
    d.eq("table 2 refunded", norm_table(envs[0].data(&t2[0]).unwrap()), norm_table(envs[1].data(&t2[1]).unwrap()));
    for (s, b) in all_seats.iter().zip(before.iter()) {
        d.eq("seat refunded", envs[0].token_balance(&Env::ata(s, &w.usdc)), envs[1].token_balance(&Env::ata(s, &w.usdc)));
        d.check("seat got its price back", envs[1].token_balance(&Env::ata(s, &w.usdc)) == b + price);
    }
    both(&mut d, &mut envs, "refund_stuck twice", |e| (refund(e, &p5, 2, &all_seats), p5), none);

    report(&d, &envs);
    delegation(&w);
}

/// Addresses that depend on the program id, in the same order for both builds.
fn program_keys(e: &Env) -> Vec<Pubkey> {
    let w = World::new();
    let i = ids();
    let mut v = vec![e.pid, e.house(&w), e.pool(&w), pda(&[b"identity"], &e.pid).0, pda(&[b"identity", e.pid.as_ref()], &i.vrf).0];
    v.push(Env::permission(&e.pool(&w)));
    for id in 0..8u64 {
        let t = e.table(&w, id);
        let s = e.seal(&t);
        v.extend([t, s, Env::permission(&s), Env::ata(&t, &w.usdc), pda(&[b"crank", t.as_ref(), &[0u8; 32]], &i.hydra).0]);
    }
    for m in w.mints.iter() {
        v.push(Env::ata(&e.pool(&w), m));
    }
    v
}

fn w_(k: Pubkey) -> AccountMeta {
    AccountMeta::new(k, false)
}

fn commitment_ok(td: &[u8], table: &Pubkey, seal: &[u8], w: &World) -> bool {
    let mut pre = b"oxturn-v1".to_vec();
    pre.extend_from_slice(table.as_ref());
    pre.extend_from_slice(&seal[8 + 65..8 + 97]); // salt
    pre.extend_from_slice(&td[8 + 316..8 + 324]); // order
    for k in 0..24 {
        let sc = &seal[8 + 97 + 18 * k..8 + 97 + 18 * (k + 1)];
        let c = &td[8 + 341 + 23 * k..8 + 341 + 23 * (k + 1)];
        pre.extend_from_slice(w.mints[sc[0] as usize].as_ref());
        pre.extend_from_slice(&sc[2..10]);
        pre.push(sc[1]);
        pre.push(c[2]);
    }
    Sha256::digest(&pre)[..] == td[8 + 997..8 + 1029]
}

fn report(d: &Diff, envs: &[Env; 2]) {
    println!("\n== CU (LiteSVM; stand-in programs for VRF / Magic / Hydra / permissions) ==");
    println!("{:<44} {:>9} {:>9}", "instruction", "anchor", "pinocchio");
    for (label, cu_new) in envs[1].cu.iter() {
        let cu_old = envs[0].cu.get(label).copied().unwrap_or(0);
        println!("{label:<44} {cu_old:>9} {cu_new:>9}");
    }
    println!("\n{} comparisons, {} mismatches", d.steps, d.fails.len());
    for f in d.fails.iter() {
        println!("{f}");
    }
}

/// Delegation against the real delegation program binary.
fn delegation(w: &World) {
    let i = ids();
    println!("\n== delegation (real delegation program) ==");
    for (name, pid, so) in [
        ("old", anchor_id(), format!("{REPO}/target/deploy/oxturn_anchor.so")),
        ("new", pinocchio_id(), format!("{REPO}/target/deploy/oxturn.so")),
    ] {
        let mut e = Env::new(name, pid, &so, true);
        let auth = w.authority.pubkey();
        let mut args = vec![];
        args.extend_from_slice(w.usdc.as_ref());
        args.extend_from_slice(i.validator.as_ref());
        args.extend_from_slice(&catalogue_bytes(w, |_, _| {}));
        let house = e.house(w);
        let pool = e.pool(w);
        let ix = e.ix("init_house", &args, vec![ws(&auth), w_(house), w_(pool), r(&i.system)]);
        let o = e.send("init_house", vec![ix], &auth);
        let mut a = 20_000_000u64.to_le_bytes().to_vec();
        a.extend_from_slice(&9200u16.to_le_bytes());
        a.extend_from_slice(&1000u64.to_le_bytes());
        let t = e.table(w, 0);
        let ix = e.ix("open_table", &a, vec![ws(&auth), w_(house), w_(t), w_(e.seal(&t)), r(&i.system)]);
        let o2 = e.send("open_table", vec![ix], &auth);
        let del = |e: &Env, acct: &Pubkey| {
            (
                pda(&[b"buffer", acct.as_ref()], &e.pid).0,
                pda(&[b"delegation", acct.as_ref()], &i.dlp).0,
                pda(&[b"delegation-metadata", acct.as_ref()], &i.dlp).0,
            )
        };
        let (b, rec, meta) = del(&e, &pool);
        let ix = e.ix(
            "delegate_pool",
            &[],
            vec![ws(&auth), r(&house), w_(b), w_(rec), w_(meta), w_(pool), r(&i.validator), r(&e.pid), r(&i.dlp), r(&i.system)],
        );
        let (o3, logs3) = e.send("delegate_pool", vec![ix], &auth);
        let pool_owner = e.account(&pool).map(|a| a.owner);
        let delegate_table = |e: &Env, id: u64| {
            let t = e.table(w, id);
            let s = e.seal(&t);
            let (bt, rt, mt) = del(e, &t);
            let (bs, rs_, ms) = del(e, &s);
            e.ix(
                "delegate_table",
                &id.to_le_bytes(),
                vec![
                    ws(&w.payer.pubkey()),
                    r(&house),
                    w_(bt),
                    w_(rt),
                    w_(mt),
                    w_(t),
                    w_(bs),
                    w_(rs_),
                    w_(ms),
                    w_(s),
                    r(&i.validator),
                    r(&e.pid),
                    r(&i.dlp),
                    r(&i.system),
                ],
            )
        };
        let ix = delegate_table(&e, 0);
        let (o4, logs4) = e.send("delegate_table", vec![ix], &w.payer.pubkey());
        let t_owner = e.account(&t).map(|a| a.owner);
        let rec_t = e.account(&del(&e, &t).1).map(|a| (a.owner, a.data.len()));
        let ix = delegate_table(&e, 5);
        let (o5, _) = e.send("delegate_table unopened id", vec![ix], &w.payer.pubkey());
        println!(
            "[{name}] init {:?} open {:?} delegate_pool {:?} (pool owner {:?}) delegate_table {:?} (table owner {:?}, record {:?}) unopened id {:?}",
            o.0, o2.0, o3, pool_owner, o4, t_owner, rec_t, o5
        );
        if std::env::var("LOGS").is_ok() || o3 != Outcome::Ok || o4 != Outcome::Ok {
            println!("  {}", logs3.join("\n  "));
            println!("  {}", logs4.join("\n  "));
        }
        println!("  CU: {:?}", e.cu);
    }
}
