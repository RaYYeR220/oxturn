use pinocchio::{AccountView, Address, ProgramResult};
pinocchio::entrypoint!(process);
fn process(_: &Address, _: &mut [AccountView], _: &[u8]) -> ProgramResult {
    Ok(())
}
