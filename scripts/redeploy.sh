#!/usr/bin/env bash
# New program id for every program change: the rollup caches program binaries by id.
#   scripts/redeploy.sh <new-keypair-name> [devnet|mainnet-beta]
# Devnet and mainnet only accept SBPF v3 programs; this machine's Solana CLI is
# too old to deploy them, so the deploy step runs the Agave 4.5 CLI under WSL.
set -euo pipefail
cd "$(dirname "$0")/.."
NAME="$1"
CLUSTER="${2:-devnet}"
OLD=$(grep -oE 'declare_id!\("[^"]+"\)' programs/oxturn/src/lib.rs | sed -E 's/declare_id!\("([^"]+)"\)/\1/')
[ -f "keys/$NAME.json" ] || solana-keygen new --no-bip39-passphrase -s -o "keys/$NAME.json" >/dev/null
NEW=$(solana-keygen pubkey "keys/$NAME.json")
echo "old $OLD -> new $NEW"
if [ "$OLD" != "$NEW" ]; then sed -i "s/$OLD/$NEW/g" programs/oxturn/src/lib.rs Anchor.toml; fi
cp "keys/$NAME.json" target/deploy/oxturn-keypair.json
cargo build-sbf --tools-version v1.57 --arch v3 --manifest-path programs/oxturn/Cargo.toml 2>&1 | grep -E "^error|stack offset" -A5 || true
anchor idl build -p oxturn -o target/idl/oxturn.json -t target/types/oxturn.ts >/dev/null
cp target/idl/oxturn.json packages/sdk/src/idl/oxturn.json
WIN=$(pwd -W 2>/dev/null || pwd)
WSLDIR=$(wsl -d Ubuntu-24.04 -- wslpath -a "$WIN")
wsl -d Ubuntu-24.04 -- bash -lc "cd '$WSLDIR' && ~/agave45/solana-release/bin/solana program deploy target/deploy/oxturn.so --program-id keys/$NAME.json -k keys/house.json -u $CLUSTER --with-compute-unit-price 50000"
