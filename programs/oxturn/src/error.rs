use pinocchio::error::ProgramError;

/// Program errors. Codes are `6000 + index`, in this order, and never move:
/// clients map them by number.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum OxturnError {
    /// Only the House authority can do this
    NotHouseAuthority = 6000,
    /// The table is not in the right state for this
    WrongStatus,
    /// Every seat is taken
    TableFull,
    /// You already hold a seat at this table
    AlreadySeated,
    /// You don't hold a seat at this table
    NotSeated,
    /// It's not your pick
    NotYourPick,
    /// That card is already taken
    CardTaken,
    /// No such card
    BadCard,
    /// The pick clock hasn't run out
    ClockRunning,
    /// Wrong or unexpected accounts
    BadAccounts,
    /// Seat price, return or clock outside allowed bounds
    BadParams,
    /// Catalogue entry invalid
    BadCatalogue,
    /// The pool can't cover this pack
    PoolTooSmall,
    /// No catalogue token can carry this card
    NoTokenFits,
    /// Arithmetic overflow
    Overflow,
    /// Oracle feed doesn't match the catalogue
    OracleWrongFeed,
    /// Oracle update not verified
    OracleUnverified,
    /// Oracle price is stale
    OracleStale,
    /// Oracle price out of range
    OracleBadValue,
    /// The seal must be private first
    NotSealed,
    /// Tables run on the House's private-rollup validator only
    WrongValidator,
    /// Card already delivered
    AlreadyDelivered,
    /// Card not picked yet
    NotPicked,
    /// Not every card is delivered
    NotDelivered,
    /// Too early to cancel
    TooEarly,
    /// This slab hasn't been opened yet
    SlabNotOpen,
    /// A slab opens from the slot after its pick
    RevealTooSoon,
}

impl From<OxturnError> for ProgramError {
    #[inline(always)]
    fn from(e: OxturnError) -> Self {
        ProgramError::Custom(e as u32)
    }
}

/// Account and instruction validation failures. The numbers are the ones the
/// first release of the program used, so a refused transaction reads the same.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum CheckError {
    InstructionFallbackNotFound = 101,
    InstructionDidNotDeserialize = 102,
    EventInstructionStub = 1500,
    ConstraintMut = 2000,
    ConstraintHasOne = 2001,
    ConstraintSeeds = 2006,
    ConstraintAddress = 2012,
    AccountDiscriminatorNotFound = 3001,
    AccountDiscriminatorMismatch = 3002,
    AccountDidNotDeserialize = 3003,
    AccountNotEnoughKeys = 3005,
    AccountOwnedByWrongProgram = 3007,
    InvalidProgramId = 3008,
    InvalidProgramExecutable = 3009,
    AccountNotSigner = 3010,
    AccountNotInitialized = 3012,
    DeclaredProgramIdMismatch = 4100,
    TryingToInitPayerAsProgramAccount = 4101,
}

impl From<CheckError> for ProgramError {
    #[inline(always)]
    fn from(e: CheckError) -> Self {
        ProgramError::Custom(e as u32)
    }
}

pub type Result<T = ()> = core::result::Result<T, ProgramError>;

/// `require!(cond, err)`: fail with `err` unless `cond` holds.
macro_rules! require {
    ($cond:expr, $err:expr) => {
        if !($cond) {
            return Err($err.into());
        }
    };
}
pub(crate) use require;
