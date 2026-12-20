use anchor_lang::prelude::*;

#[error_code]
pub enum OxturnError {
    #[msg("Only the House authority can do this")]
    NotHouseAuthority,
    #[msg("The table is not in the right state for this")]
    WrongStatus,
    #[msg("Every seat is taken")]
    TableFull,
    #[msg("You already hold a seat at this table")]
    AlreadySeated,
    #[msg("You don't hold a seat at this table")]
    NotSeated,
    #[msg("It's not your pick")]
    NotYourPick,
    #[msg("That card is already taken")]
    CardTaken,
    #[msg("No such card")]
    BadCard,
    #[msg("The pick clock hasn't run out")]
    ClockRunning,
    #[msg("Wrong or unexpected accounts")]
    BadAccounts,
    #[msg("Seat price, return or clock outside allowed bounds")]
    BadParams,
    #[msg("Catalogue entry invalid")]
    BadCatalogue,
    #[msg("The pool can't cover this pack")]
    PoolTooSmall,
    #[msg("No catalogue token can carry this card")]
    NoTokenFits,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Oracle feed doesn't match the catalogue")]
    OracleWrongFeed,
    #[msg("Oracle update not verified")]
    OracleUnverified,
    #[msg("Oracle price is stale")]
    OracleStale,
    #[msg("Oracle price out of range")]
    OracleBadValue,
    #[msg("The seal must be private first")]
    NotSealed,
    #[msg("Tables run on the House's private-rollup validator only")]
    WrongValidator,
    #[msg("Card already delivered")]
    AlreadyDelivered,
    #[msg("Card not picked yet")]
    NotPicked,
    #[msg("Not every card is delivered")]
    NotDelivered,
    #[msg("Too early to cancel")]
    TooEarly,
    #[msg("This slab hasn't been opened yet")]
    SlabNotOpen,
    #[msg("A slab opens from the slot after its pick")]
    RevealTooSoon,
}
