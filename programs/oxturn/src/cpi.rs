//! Calls into other programs, and the runtime services the handlers use.

use pinocchio::{
    cpi::{invoke_signed, Seed, Signer},
    error::ProgramError,
    instruction::{InstructionAccount, InstructionView},
    AccountView, Address, ProgramResult,
};
use pinocchio_system::instructions::{Allocate, Assign, CreateAccount, Transfer as SystemTransfer};

use crate::constants::ids::{DELEGATION_PROGRAM, SYSTEM_PROGRAM, TOKEN_PROGRAM};
use crate::error::{require, CheckError, Result};

// ───────────────────────────── runtime ─────────────────────────────

/// The current slot and wall-clock time.
pub struct Now {
    pub slot: u64,
    pub unix_timestamp: i64,
}

pub fn now() -> Result<Now> {
    #[cfg(target_os = "solana")]
    {
        let mut clock = [0u64; 5];
        // SAFETY: the clock sysvar is five 8-byte fields.
        #[allow(deprecated)]
        let rc = unsafe { pinocchio::syscalls::sol_get_clock_sysvar(clock.as_mut_ptr() as *mut u8) };
        require!(rc == 0, ProgramError::UnsupportedSysvar);
        Ok(Now { slot: clock[0], unix_timestamp: clock[4] as i64 })
    }
    #[cfg(not(target_os = "solana"))]
    Err(ProgramError::UnsupportedSysvar)
}

/// Lamports for rent exemption at `space` bytes, from the cluster's rent sysvar.
pub fn rent_exempt_minimum(space: usize) -> Result<u64> {
    #[repr(C)]
    struct Rent {
        lamports_per_byte_year: u64,
        exemption_threshold: f64,
        burn_percent: u8,
    }
    #[cfg(target_os = "solana")]
    let rent = {
        let mut rent = core::mem::MaybeUninit::<Rent>::uninit();
        // SAFETY: the syscall fills the whole struct.
        #[allow(deprecated)]
        let rc = unsafe { pinocchio::syscalls::sol_get_rent_sysvar(rent.as_mut_ptr() as *mut u8) };
        require!(rc == 0, ProgramError::UnsupportedSysvar);
        unsafe { rent.assume_init() }
    };
    #[cfg(not(target_os = "solana"))]
    let rent = Rent { lamports_per_byte_year: 3_480, exemption_threshold: 2.0, burn_percent: 50 };
    let _burned_share = rent.burn_percent;
    const ACCOUNT_STORAGE_OVERHEAD: u64 = 128;
    let base = (ACCOUNT_STORAGE_OVERHEAD + space as u64) * rent.lamports_per_byte_year;
    Ok(scale(base, rent.exemption_threshold))
}

/// `base × threshold`, rounded down, without floating-point code. Clusters
/// run with a threshold of 1 (2 before SIMD-0194); any other finite value is
/// applied exactly from its bits.
fn scale(base: u64, threshold: f64) -> u64 {
    let bits = threshold.to_bits();
    if bits == 1f64.to_bits() {
        return base;
    }
    if bits == 2f64.to_bits() {
        return base.saturating_mul(2);
    }
    let exp = ((bits >> 52) & 0x7ff) as i32;
    if bits >> 63 == 1 || exp == 0x7ff {
        return 0;
    }
    let mantissa = (bits & ((1u64 << 52) - 1)) | if exp == 0 { 0 } else { 1u64 << 52 };
    let product = base as u128 * mantissa as u128;
    let shift = exp.max(1) - 1075;
    let scaled = if shift >= 0 { product.checked_shl(shift as u32).unwrap_or(u128::MAX) } else { product.checked_shr((-shift) as u32).unwrap_or(0) };
    u64::try_from(scaled).unwrap_or(u64::MAX)
}

/// Writes a message to the program log.
pub fn log(msg: &str) {
    #[cfg(target_os = "solana")]
    unsafe {
        pinocchio::syscalls::sol_log_(msg.as_ptr(), msg.len() as u64)
    };
    #[cfg(not(target_os = "solana"))]
    let _ = msg;
}

/// Writes binary data to the program log (`Program data: <base64>`).
pub fn log_data(data: &[u8]) {
    #[cfg(target_os = "solana")]
    unsafe {
        let parts: [&[u8]; 1] = [data];
        pinocchio::syscalls::sol_log_data(parts.as_ptr() as *const u8, 1)
    };
    #[cfg(not(target_os = "solana"))]
    let _ = data;
}

// ───────────────────────────── system program ─────────────────────────────

pub fn transfer_lamports(from: &AccountView, to: &AccountView, lamports: u64) -> ProgramResult {
    SystemTransfer { from, to, lamports }.invoke()
}

/// Creates `target` as a `space`-byte account of this program at the PDA that
/// `signer` signs for, rent-exempt and paid by `payer`. Lamports already sent
/// to the address are kept and only the shortfall is paid.
pub fn create_pda(payer: &AccountView, target: &AccountView, space: usize, signer: &[Signer]) -> ProgramResult {
    let lamports = rent_exempt_minimum(space)?;
    let current = target.lamports();
    if current == 0 {
        return CreateAccount { from: payer, to: target, lamports, space: space as u64, owner: &crate::ID }.invoke_signed(signer);
    }
    require!(payer.address() != target.address(), CheckError::TryingToInitPayerAsProgramAccount);
    let shortfall = lamports.max(1).saturating_sub(current);
    if shortfall > 0 {
        SystemTransfer { from: payer, to: target, lamports: shortfall }.invoke()?;
    }
    Allocate { account: target, space: space as u64 }.invoke_signed(signer)?;
    Assign { account: target, owner: &crate::ID }.invoke_signed(signer)
}

// ───────────────────────────── token program ─────────────────────────────

/// SPL Token `Transfer`.
pub fn token_transfer(from: &AccountView, to: &AccountView, authority: &AccountView, amount: u64, signer: &[Signer]) -> ProgramResult {
    let mut data = [0u8; 9];
    data[0] = 3;
    data[1..].copy_from_slice(&amount.to_le_bytes());
    let ix = InstructionView {
        program_id: &TOKEN_PROGRAM,
        accounts: &[
            InstructionAccount::writable(from.address()),
            InstructionAccount::writable(to.address()),
            InstructionAccount::readonly_signer(authority.address()),
        ],
        data: &data,
    };
    invoke_signed(&ix, &[from, to, authority], signer)
}

// ───────────────────────────── VRF ─────────────────────────────

/// Asks the VRF oracle for a seed, delivered later by a `callback` instruction
/// of this program on `table` and `seal` (both writable). Scoped request: the
/// oracle signs the callback with this program's own VRF identity.
#[allow(clippy::too_many_arguments)]
pub fn request_randomness(
    payer: &AccountView,
    program_identity: &AccountView,
    oracle_queue: &AccountView,
    system_program: &AccountView,
    slot_hashes: &AccountView,
    caller_seed: [u8; 32],
    callback: &[u8; 8],
    table: &Address,
    seal: &Address,
) -> ProgramResult {
    use ephemeral_rollups_pinocchio::vrf::{IDENTITY_SEED, VRF_PROGRAM_ID};
    let data = vrf_request_data(caller_seed, callback, table, seal);
    let ix = InstructionView {
        program_id: &VRF_PROGRAM_ID,
        accounts: &[
            InstructionAccount::writable_signer(payer.address()),
            InstructionAccount::readonly_signer(program_identity.address()),
            InstructionAccount::writable(oracle_queue.address()),
            InstructionAccount::readonly(system_program.address()),
            InstructionAccount::readonly(slot_hashes.address()),
        ],
        data: &data,
    };
    let bump = [crate::PROGRAM_IDENTITY.1];
    let identity = seeds!(IDENTITY_SEED, &bump);
    invoke_signed(&ix, &[payer, program_identity, oracle_queue, system_program, slot_hashes], &[Signer::from(&identity)])
}

pub(crate) const VRF_REQUEST_LEN: usize = 8 + 32 + 32 + (4 + 8) + (4 + 2 * 34) + 4;

/// The VRF program's scoped `RequestRandomness` data: discriminator,
/// caller_seed, callback_program_id, callback_discriminator,
/// callback_accounts_metas (pubkey, is_signer, is_writable), callback_args.
pub(crate) fn vrf_request_data(caller_seed: [u8; 32], callback: &[u8; 8], table: &Address, seal: &Address) -> [u8; VRF_REQUEST_LEN] {
    use ephemeral_rollups_pinocchio::vrf::REQUEST_SCOPED_RANDOMNESS_DISCRIMINATOR;
    let mut data = [0u8; VRF_REQUEST_LEN];
    data[..8].copy_from_slice(&REQUEST_SCOPED_RANDOMNESS_DISCRIMINATOR.to_le_bytes());
    data[8..40].copy_from_slice(&caller_seed);
    data[40..72].copy_from_slice(crate::ID.as_ref());
    data[72..76].copy_from_slice(&8u32.to_le_bytes());
    data[76..84].copy_from_slice(callback);
    data[84..88].copy_from_slice(&2u32.to_le_bytes());
    for (at, key) in [(88, table), (122, seal)] {
        data[at..at + 32].copy_from_slice(key.as_ref());
        data[at + 32] = 0;
        data[at + 33] = 1;
    }
    // callback_args: empty (the trailing length stays 0).
    data
}

// ───────────────────────────── commits ─────────────────────────────

/// `MagicBlockInstruction::ScheduleIntentBundle` (bincode) for one account
/// at index 2 of the instruction: a plain commit, or a commit that also hands
/// the account back to Solana.
pub(crate) const fn intent_bundle(undelegate: bool) -> ([u8; 33], usize) {
    const NONE: u8 = 0;
    const SOME: u8 = 1;
    let mut d = [0u8; 33];
    d[0] = 11; // ScheduleIntentBundle (u32 enum tag)
    let mut n = 4;
    if undelegate {
        d[n] = NONE; // commit
        d[n + 1] = SOME; // commit_and_undelegate
        n += 2;
    } else {
        d[n] = SOME; // commit
        n += 1;
    }
    // CommitTypeArgs::Standalone (u32 tag 0) with the account indices: vec![2].
    n += 4;
    d[n] = 1; // u64 length
    n += 8;
    d[n] = 2;
    n += 1;
    if undelegate {
        n += 4; // UndelegateTypeArgs::Standalone (u32 tag 0)
    } else {
        d[n] = NONE; // commit_and_undelegate
        n += 1;
    }
    d[n] = NONE; // commit_finalize
    d[n + 1] = NONE; // commit_finalize_and_undelegate
    n += 2;
    n += 8; // standalone_actions: empty vec (u64 length 0)
    (d, n)
}

/// Schedules `account` to be committed to Solana (and, with `undelegate`,
/// handed back for good). The account's data is what this program has written
/// so far in the transaction.
pub fn schedule_commit(payer: &AccountView, magic_context: &AccountView, magic_program: &AccountView, account: &AccountView, undelegate: bool) -> ProgramResult {
    const COMMIT: ([u8; 33], usize) = intent_bundle(false);
    const COMMIT_AND_UNDELEGATE: ([u8; 33], usize) = intent_bundle(true);
    let (data, len) = if undelegate { &COMMIT_AND_UNDELEGATE } else { &COMMIT };
    let ix = InstructionView {
        program_id: magic_program.address(),
        accounts: &[
            InstructionAccount::writable_signer(payer.address()),
            InstructionAccount::writable(magic_context.address()),
            InstructionAccount::new(account.address(), account.is_writable(), account.is_signer()),
        ],
        data: &data[..*len],
    };
    invoke_signed(&ix, &[payer, magic_context, account], &[])
}

// ───────────────────────────── delegation ─────────────────────────────

pub(crate) const DELEGATE_DATA_MAX: usize = 8 + 4 + 4 + 3 * (4 + 32) + 1 + 32;

/// The delegation program's `Delegate` data: discriminator 0, then
/// `DelegateAccountArgs { commit_frequency_ms: u32::MAX, seeds, validator: Some(validator) }`.
pub(crate) fn delegate_data(pda_seeds: &[&[u8]], validator: &Address, data: &mut [u8; DELEGATE_DATA_MAX]) -> Result<usize> {
    require!(pda_seeds.len() <= 3, ProgramError::InvalidSeeds);
    let mut n = 8;
    data[..8].fill(0);
    data[n..n + 4].copy_from_slice(&u32::MAX.to_le_bytes());
    n += 4;
    data[n..n + 4].copy_from_slice(&(pda_seeds.len() as u32).to_le_bytes());
    n += 4;
    for s in pda_seeds {
        require!(s.len() <= 32, ProgramError::InvalidSeeds);
        data[n..n + 4].copy_from_slice(&(s.len() as u32).to_le_bytes());
        n += 4;
        data[n..n + s.len()].copy_from_slice(s);
        n += s.len();
    }
    data[n] = 1;
    data[n + 1..n + 33].copy_from_slice(validator.as_ref());
    Ok(n + 33)
}

/// Hands `pda` (signed for by `pda_seeds` + `bump`) to the delegation program,
/// pinned to `validator`: the data is parked in `buffer` while the delegation
/// program takes ownership, then the buffer is closed back to `payer`.
#[allow(clippy::too_many_arguments)]
pub fn delegate(
    payer: &AccountView,
    pda: &mut AccountView,
    owner_program: &AccountView,
    buffer: &mut AccountView,
    buffer_bump: u8,
    delegation_record: &AccountView,
    delegation_metadata: &AccountView,
    system_program: &AccountView,
    pda_seeds: &[&[u8]],
    bump: u8,
    validator: &Address,
) -> ProgramResult {
    let pda_key = *pda.address();
    let buffer_bump = [buffer_bump];
    let buffer_seeds = [Seed::from(ephemeral_rollups_pinocchio::consts::BUFFER), Seed::from(pda_key.as_ref()), Seed::from(&buffer_bump)];
    let buffer_signer = [Signer::from(&buffer_seeds)];

    let bump = [bump];
    let mut seeds_buf: [Seed; 4] = core::array::from_fn(|_| Seed::from(&[] as &[u8]));
    require!(pda_seeds.len() < seeds_buf.len(), ProgramError::InvalidSeeds);
    for (slot, s) in seeds_buf.iter_mut().zip(pda_seeds.iter()) {
        *slot = Seed::from(*s);
    }
    seeds_buf[pda_seeds.len()] = Seed::from(&bump);
    let pda_signer = [Signer::from(&seeds_buf[..pda_seeds.len() + 1])];

    // Park the data in a buffer owned by this program (no rent: it closes below).
    let data_len = pda.data_len();
    if buffer.lamports() == 0 {
        CreateAccount { from: payer, to: buffer, lamports: 0, space: data_len as u64, owner: &crate::ID }.invoke_signed(&buffer_signer)?;
    } else {
        Allocate { account: buffer, space: data_len as u64 }.invoke_signed(&buffer_signer)?;
        Assign { account: buffer, owner: &crate::ID }.invoke_signed(&buffer_signer)?;
    }
    {
        let src = pda.try_borrow()?;
        buffer.try_borrow_mut()?.copy_from_slice(&src);
    }
    pda.try_borrow_mut()?.fill(0);

    // Hand the emptied account to the delegation program.
    if !pda.owned_by(&SYSTEM_PROGRAM) {
        // SAFETY: this program owns the account and its data is zeroed.
        unsafe { pda.assign(&SYSTEM_PROGRAM) };
    }
    if !pda.owned_by(&DELEGATION_PROGRAM) {
        Assign { account: pda, owner: &DELEGATION_PROGRAM }.invoke_signed(&pda_signer)?;
    }

    let mut data = [0u8; DELEGATE_DATA_MAX];
    let n = delegate_data(pda_seeds, validator, &mut data)?;
    let ix = InstructionView {
        program_id: &DELEGATION_PROGRAM,
        accounts: &[
            InstructionAccount::writable_signer(payer.address()),
            InstructionAccount::writable_signer(pda.address()),
            InstructionAccount::readonly(owner_program.address()),
            InstructionAccount::writable(buffer.address()),
            InstructionAccount::writable(delegation_record.address()),
            InstructionAccount::writable(delegation_metadata.address()),
            InstructionAccount::readonly(&SYSTEM_PROGRAM),
        ],
        data: &data[..n],
    };
    invoke_signed(&ix, &[payer, &*pda, owner_program, &*buffer, delegation_record, delegation_metadata, system_program], &pda_signer)?;

    // Close the buffer back to the payer.
    let mut payer_view = *payer;
    payer_view.set_lamports(payer_view.lamports() + buffer.lamports());
    buffer.set_lamports(0);
    {
        use pinocchio::Resize;
        buffer.resize(0)?;
    }
    // SAFETY: this program owns the buffer, now empty.
    unsafe { buffer.assign(&SYSTEM_PROGRAM) };
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn rent_scaling_matches_float_math() {
        for base in [0u64, 1, 128, 1_153 * 2_575, 874 * 3_480, 10_485_760 * 6_960] {
            for t in [1.0f64, 2.0, 0.5, 1.5, 2.75, 3.0] {
                assert_eq!(super::scale(base, t), (base as f64 * t) as u64, "{base} × {t}");
            }
        }
    }
}
