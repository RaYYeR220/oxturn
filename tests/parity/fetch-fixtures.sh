#!/usr/bin/env bash
# Builds what the parity harness loads: both program builds, a no-op stand-in for
# the MagicBlock programs whose own logic is not under test, and the real
# delegation program dumped from devnet.
set -euo pipefail
cd "$(dirname "$0")"
ROOT=../..
cargo build-sbf --tools-version v1.57 --arch v3 --manifest-path $ROOT/programs/oxturn/Cargo.toml
cargo build-sbf --tools-version v1.57 --arch v3 --manifest-path $ROOT/programs/oxturn-anchor/Cargo.toml
cargo build-sbf --tools-version v1.57 --arch v3 --manifest-path noop/Cargo.toml
mkdir -p fixtures
[ -f fixtures/dlp.so ] || solana program dump DELeGGvXpWV2fqJUhqcF5ZSYMS4JTLjteaAMARRSaeSh fixtures/dlp.so -u devnet
