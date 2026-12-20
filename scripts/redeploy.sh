#!/usr/bin/env bash
# Deploys the program. A program change needs a new id on devnet (the rollup
# caches binaries by id); mainnet reuses the same id and binary as devnet.
#   scripts/redeploy.sh <keypair-name> [devnet|mainnet-beta] [payer-keypair]
# Devnet and mainnet accept SBPF v3 programs only; this machine's Solana CLI is
# too old to deploy them, so the deploy step runs the Agave 4.5 CLI under WSL.
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="$1"
CLUSTER="${2:-devnet}"
PAYER="${3:-keys/house.json}"
OLD=$(grep -oE 'address!\("[^"]+"\)' programs/oxturn/src/lib.rs | head -1 | sed -E 's/address!\("([^"]+)"\)/\1/')
[ -f "keys/$NAME.json" ] || solana-keygen new --no-bip39-passphrase -s -o "keys/$NAME.json" >/dev/null
NEW=$(solana-keygen pubkey "keys/$NAME.json")
echo "program $OLD -> $NEW on $CLUSTER"
if [ "$OLD" != "$NEW" ]; then
  sed -i "s/$OLD/$NEW/g" programs/oxturn/src/lib.rs Anchor.toml
  node scripts/set-idl-address.cjs packages/sdk/src/idl/oxturn.json packages/sdk/src/idl/oxturn.json "$NEW"
  echo "update the pinned VRF identity in programs/oxturn/src/tests.rs before running cargo test"
fi
cargo build-sbf --tools-version v1.57 --arch v3 --manifest-path programs/oxturn/Cargo.toml 2>&1 | grep -E "^error" -A5 || true
WIN=$(pwd -W 2>/dev/null || pwd)
WSLDIR=$(wsl -d Ubuntu-24.04 -- wslpath -a "$WIN")
wsl -d Ubuntu-24.04 -- bash -lc "cd '$WSLDIR' && ~/agave45/solana-release/bin/solana program deploy target/deploy/oxturn.so --program-id keys/$NAME.json -k $PAYER -u $CLUSTER --with-compute-unit-price 50000"
