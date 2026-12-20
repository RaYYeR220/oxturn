//! Instruction dispatch. Every instruction starts with an 8-byte discriminator
//! (`sha256("global:<name>")[..8]`) followed by its Borsh-encoded arguments.

use pinocchio::{AccountView, Address};

use crate::constants::SLOTS;
use crate::error::{require, CheckError, Result};
use crate::state::CatalogueEntry;

/// Splits the fixed accounts of an instruction off the front of the list.
macro_rules! accounts {
    ($accounts:expr, [$($name:ident),+ $(,)?]) => {
        let [$($name,)+ ..] = $accounts else {
            return Err($crate::error::CheckError::AccountNotEnoughKeys.into());
        };
    };
}

mod draft;
mod house;
mod table;
mod undelegate;

#[cfg(test)]
pub(crate) use draft::{auto_choice_of, open_card, referee_ticks, take_card, REFEREE_CRANK_RENT};
#[cfg(test)]
pub(crate) use house::{check_catalogue, PERMISSION_RENT};

/// Instruction discriminators.
pub mod ix {
    pub const INIT_HOUSE: [u8; 8] = [179, 199, 91, 87, 163, 192, 163, 183];
    pub const SET_CATALOGUE: [u8; 8] = [20, 181, 187, 92, 11, 136, 55, 166];
    pub const DELEGATE_POOL: [u8; 8] = [209, 44, 8, 221, 183, 173, 33, 244];
    pub const OPEN_TABLE: [u8; 8] = [251, 98, 127, 54, 103, 12, 106, 246];
    pub const DELEGATE_TABLE: [u8; 8] = [161, 66, 67, 113, 58, 219, 238, 170];
    pub const CHIP_IN: [u8; 8] = [82, 149, 114, 95, 49, 69, 224, 202];
    pub const POOL_PERMISSION: [u8; 8] = [155, 90, 206, 70, 95, 186, 195, 110];
    pub const SEAL_PERMISSION: [u8; 8] = [37, 35, 209, 187, 78, 161, 183, 183];
    pub const TAKE_SEAT: [u8; 8] = [7, 166, 54, 232, 71, 160, 121, 122];
    pub const LEAVE_SEAT: [u8; 8] = [108, 242, 177, 6, 45, 227, 145, 142];
    pub const ON_RIP: [u8; 8] = [33, 200, 243, 202, 153, 174, 240, 72];
    pub const DEAL: [u8; 8] = [128, 0, 138, 208, 72, 249, 203, 239];
    pub const POST_SEAL: [u8; 8] = [78, 40, 181, 166, 235, 250, 242, 205];
    pub const ARM_REFEREE: [u8; 8] = [185, 103, 191, 228, 123, 199, 205, 114];
    pub const REFEREE: [u8; 8] = [102, 122, 253, 130, 67, 107, 154, 170];
    pub const PICK: [u8; 8] = [245, 194, 203, 3, 198, 81, 178, 103];
    pub const AUTO_PICK: [u8; 8] = [25, 236, 39, 19, 231, 148, 252, 166];
    pub const DELIVER: [u8; 8] = [250, 131, 222, 57, 211, 229, 209, 147];
    pub const CLOSE_NIGHT: [u8; 8] = [76, 105, 254, 246, 212, 23, 119, 172];
    pub const WITHDRAW_STOCK: [u8; 8] = [42, 142, 30, 190, 242, 139, 98, 106];
    pub const CANCEL_TABLE: [u8; 8] = [242, 161, 251, 74, 29, 143, 155, 203];
    pub const OPEN_SLAB: [u8; 8] = [71, 194, 66, 72, 209, 213, 143, 93];
    pub const REFUND_STUCK: [u8; 8] = [225, 137, 94, 251, 252, 138, 99, 88];
    /// Called by the delegation program when an account comes back to Solana.
    pub const PROCESS_UNDELEGATION: [u8; 8] = [196, 28, 41, 206, 48, 37, 51, 167];

    /// Reserved prefix for self-CPI event instructions, which this program doesn't use.
    pub const EVENT_IX_TAG: [u8; 8] = 0x1d9acb512ea545e4u64.to_le_bytes();
}

const fn tag(d: [u8; 8]) -> u64 {
    u64::from_le_bytes(d)
}

pub fn process(program_id: &Address, accounts: &mut [AccountView], data: &[u8]) -> Result {
    require!(*program_id == crate::ID, CheckError::DeclaredProgramIdMismatch);
    require!(data.len() >= 8, CheckError::InstructionFallbackNotFound);
    let (head, rest) = data.split_at(8);
    let args = Args(rest);
    const INIT_HOUSE: u64 = tag(ix::INIT_HOUSE);
    const SET_CATALOGUE: u64 = tag(ix::SET_CATALOGUE);
    const DELEGATE_POOL: u64 = tag(ix::DELEGATE_POOL);
    const OPEN_TABLE: u64 = tag(ix::OPEN_TABLE);
    const DELEGATE_TABLE: u64 = tag(ix::DELEGATE_TABLE);
    const CHIP_IN: u64 = tag(ix::CHIP_IN);
    const POOL_PERMISSION: u64 = tag(ix::POOL_PERMISSION);
    const SEAL_PERMISSION: u64 = tag(ix::SEAL_PERMISSION);
    const TAKE_SEAT: u64 = tag(ix::TAKE_SEAT);
    const LEAVE_SEAT: u64 = tag(ix::LEAVE_SEAT);
    const ON_RIP: u64 = tag(ix::ON_RIP);
    const DEAL: u64 = tag(ix::DEAL);
    const POST_SEAL: u64 = tag(ix::POST_SEAL);
    const ARM_REFEREE: u64 = tag(ix::ARM_REFEREE);
    const REFEREE: u64 = tag(ix::REFEREE);
    const PICK: u64 = tag(ix::PICK);
    const AUTO_PICK: u64 = tag(ix::AUTO_PICK);
    const DELIVER: u64 = tag(ix::DELIVER);
    const CLOSE_NIGHT: u64 = tag(ix::CLOSE_NIGHT);
    const WITHDRAW_STOCK: u64 = tag(ix::WITHDRAW_STOCK);
    const CANCEL_TABLE: u64 = tag(ix::CANCEL_TABLE);
    const OPEN_SLAB: u64 = tag(ix::OPEN_SLAB);
    const REFUND_STUCK: u64 = tag(ix::REFUND_STUCK);
    const PROCESS_UNDELEGATION: u64 = tag(ix::PROCESS_UNDELEGATION);
    const EVENT_IX: u64 = tag(ix::EVENT_IX_TAG);
    match u64::from_le_bytes(*head.first_chunk().unwrap()) {
        // Hot path inside the rollup first.
        PICK => draft::pick(accounts, args),
        REFEREE => draft::referee(accounts),
        DELIVER => draft::deliver(accounts, args),
        OPEN_SLAB => draft::open_slab(accounts, args),
        AUTO_PICK => draft::auto_pick(accounts),
        TAKE_SEAT => table::take_seat(accounts, args),
        ON_RIP => table::on_rip(accounts, args),
        DEAL => draft::deal(accounts),
        POST_SEAL => draft::post_seal(accounts),
        ARM_REFEREE => draft::arm_referee(accounts),
        CLOSE_NIGHT => draft::close_night(accounts),
        CHIP_IN => table::chip_in(accounts, args),
        LEAVE_SEAT => table::leave_seat(accounts),
        CANCEL_TABLE => table::cancel_table(accounts),
        REFUND_STUCK => table::refund_stuck(accounts),
        SEAL_PERMISSION => table::seal_permission(accounts),
        OPEN_TABLE => table::open_table(accounts, args),
        DELEGATE_TABLE => table::delegate_table(accounts, args),
        POOL_PERMISSION => house::pool_permission(accounts),
        WITHDRAW_STOCK => house::withdraw_stock(accounts, args),
        INIT_HOUSE => house::init_house(accounts, args),
        SET_CATALOGUE => house::set_catalogue(accounts, args),
        DELEGATE_POOL => house::delegate_pool(accounts),
        PROCESS_UNDELEGATION => undelegate::process_undelegation(accounts, args),
        EVENT_IX => Err(CheckError::EventInstructionStub.into()),
        _ => Err(CheckError::InstructionFallbackNotFound.into()),
    }
}

/// Borsh reader over instruction arguments. Trailing bytes are ignored.
pub struct Args<'a>(&'a [u8]);

impl<'a> Args<'a> {
    pub fn new(data: &'a [u8]) -> Self {
        Self(data)
    }
    fn take(&mut self, n: usize) -> Result<&'a [u8]> {
        require!(self.0.len() >= n, CheckError::InstructionDidNotDeserialize);
        let (head, rest) = self.0.split_at(n);
        self.0 = rest;
        Ok(head)
    }
    fn array<const N: usize>(&mut self) -> Result<[u8; N]> {
        Ok(*self.take(N)?.first_chunk().unwrap())
    }
    pub fn u8(&mut self) -> Result<u8> {
        Ok(self.take(1)?[0])
    }
    pub fn u16(&mut self) -> Result<u16> {
        Ok(u16::from_le_bytes(self.array()?))
    }
    pub fn u32(&mut self) -> Result<u32> {
        Ok(u32::from_le_bytes(self.array()?))
    }
    pub fn u64(&mut self) -> Result<u64> {
        Ok(u64::from_le_bytes(self.array()?))
    }
    pub fn bytes32(&mut self) -> Result<[u8; 32]> {
        self.array()
    }
    pub fn address(&mut self) -> Result<Address> {
        Ok(Address::new_from_array(self.array()?))
    }
    pub fn bool(&mut self) -> Result<bool> {
        match self.u8()? {
            0 => Ok(false),
            1 => Ok(true),
            _ => Err(CheckError::InstructionDidNotDeserialize.into()),
        }
    }
    /// `[CatalogueEntry; SLOTS]`.
    pub fn catalogue(&mut self) -> Result<[CatalogueEntry; SLOTS]> {
        let mut out = [CatalogueEntry::default(); SLOTS];
        for e in out.iter_mut() {
            *e = CatalogueEntry {
                mint: self.address()?,
                feed: self.address()?,
                decimals: self.u8()?,
                expo: self.u8()?,
                kind: self.u8()?,
                active: self.bool()?,
                symbol: self.array()?,
            };
        }
        Ok(out)
    }
    /// `Vec<Vec<u8>>`, at most `N` entries (more could never sign anyway).
    pub fn seeds<const N: usize>(&mut self) -> Result<([&'a [u8]; N], usize)> {
        let count = self.u32()? as usize;
        require!(count <= N, CheckError::InstructionDidNotDeserialize);
        let mut out: [&'a [u8]; N] = [&[]; N];
        for s in out.iter_mut().take(count) {
            let len = self.u32()? as usize;
            *s = self.take(len)?;
        }
        Ok((out, count))
    }
}
