#!/bin/bash
# Register the AI toolchain (pi, herdr) as GLOBAL mise tools and install
# them. Runs once per content hash (run_once_after_).
#
# Why: `pi` is not pinned in [tools] (this repo). ~/.config/mise/config.toml
# is owned by the MAIN dotfiles repo and no longer declares AI tools. This
# script re-asserts pi/herdr globally so their shims stay available
set -euo pipefail

GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info() { echo -e "${BLUE}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[OK]${NC} $1"; }
has() { command -v "$1" &>/dev/null; }

if ! has mise; then
	log_info "mise not installed — skipping global AI tool registration"
	exit 0
fi

eval "$(mise activate bash)"

# node is registered globally too: pi spawns `npm` for extension updates and
# run_once_after_npm-globals.sh shells out to it — a mise npm-backend pi
# install does not provide an npm shim on its own (fresh Omarchy/Arch,
# where /usr/bin/node ships without npm).
mise use -g --remove pi npm:@earendil-works/pi-coding-agent@latest herdr@latest node@22
mise install
mise upgrade --bump npm:@earendil-works/pi-coding-agent herdr

log_success "AI mise tools registered globally (pi, herdr)"