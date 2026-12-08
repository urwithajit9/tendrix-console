#!/usr/bin/env bash
# Regenerate openapi/canopy.json and src/api/schema.d.ts from Canopy's code
# (CLD-030). Canopy builds the document in `tendrix_canopy_api::openapi::build()`;
# this prints it from a throwaway crate, so no database or server is needed.
#
#   TENDRIX=../tendrix scripts/refresh-openapi.sh
set -euo pipefail

here="$(cd "$(dirname "$0")/.." && pwd)"
tendrix="$(cd "${TENDRIX:-$here/../tendrix}" && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

mkdir -p "$work/src"
cat > "$work/Cargo.toml" <<TOML
[package]
name = "dump-openapi"
version = "0.0.0"
edition = "2021"
publish = false

[dependencies]
tendrix-canopy-api = { path = "$tendrix/crates/canopy-api" }
serde_json = "1"

[workspace]
TOML
cat > "$work/src/main.rs" <<'RS'
fn main() {
    let doc = tendrix_canopy_api::openapi::build();
    println!("{}", serde_json::to_string_pretty(&doc).expect("the document is JSON"));
}
RS
# The main repository's lock file, so the document comes from the same
# dependency versions Canopy ships with.
cp "$tendrix/Cargo.lock" "$work/Cargo.lock"

CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$tendrix/target}" \
  cargo run --quiet --manifest-path "$work/Cargo.toml" > "$here/openapi/canopy.json"
echo "from $(git -C "$tendrix" describe --always --dirty)" >&2

cd "$here"
npx openapi-typescript openapi/canopy.json -o src/api/schema.d.ts
