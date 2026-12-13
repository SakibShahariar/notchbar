#!/usr/bin/env bash
# Builds notchbar-ask from source and installs it to ~/.local/bin (or $1).
# Needs a Rust toolchain (cargo, 1.75 or newer; Ubuntu: sudo apt install cargo) and busctl
# (systemd). Nothing is downloaded except the pinned crates cargo fetches.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
dest=${1:-"$HOME/.local/bin"}
cargo build --release --locked --manifest-path "$here/Cargo.toml"
install -Dm755 "$here/target/release/notchbar-ask" "$dest/notchbar-ask"
echo "Installed $dest/notchbar-ask"
echo "Turn on 'Answer prompts in the island' in the extension's preferences (Extras → Prompts)."
