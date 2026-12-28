#!/bin/bash
# Install plannotator (binary only) and the herdr-annotate plugin.
# Re-runs when this script content changes (run_once_after_).
#
# Minimal install keeps agent wiring in chezmoi: pi setup lives in
# dot_pi/agent/settings.json (packages), herdr wiring in
# dot_config/herdr/plugins/plannotator-review/.
set -euo pipefail

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m'

log_info() { echo -e "${BLUE}[INFO]${NC} $1"; }
log_success() { echo -e "${GREEN}[OK]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }
has() { command -v "$1" &>/dev/null; }

if has mise; then
	eval "$(mise activate bash)"
fi

if has plannotator; then
	echo "  → plannotator already installed ($(plannotator --version 2>/dev/null || echo unknown))"
else
	log_info "Installing plannotator (minimal: binary only)..."
	# Download to a temp file first: piping curl into `bash -s` aborts with
	# `curl: (23) Failure writing output` when the installer exits/closes
	# stdin mid-stream (observed on Linux) and fails the whole chezmoi apply.
	installer_tmp="$(mktemp)"
	curl -fsSL https://plannotator.ai/install.sh -o "$installer_tmp"
	bash "$installer_tmp" --minimal
	rm -f "$installer_tmp"
	log_success "plannotator installed"
fi

PLUGIN_REPO="plannotator/herdr-annotate"
if ! has herdr; then
	log_warn "herdr not on PATH — skipping $PLUGIN_REPO"
	exit 0
fi

# Grep herestrings, not a pipe: under pipefail, `grep -q` closing early
# SIGPIPEs the producer and the check reports "not installed" on a match.
if grep -Fq '"repo":"herdr-annotate"' <<<"$(herdr plugin list --json 2>/dev/null || true)"; then
	echo "  → $PLUGIN_REPO already installed"
else
	log_info "Installing $PLUGIN_REPO..."
	herdr plugin install "$PLUGIN_REPO" --yes
	log_success "$PLUGIN_REPO installed"
fi

PI_EXT="npm:@plannotator/pi-extension"
if has pi; then
	if grep -Fq "$PI_EXT" <<<"$(pi list 2>/dev/null || true)"; then
		echo "  → $PI_EXT already installed"
	else
		log_info "Installing $PI_EXT..."
		pi install "$PI_EXT"
		log_success "$PI_EXT installed"
	fi
else
	log_warn "pi not on PATH — skipping $PI_EXT"
fi

LOCAL_PLUGIN="$HOME/.config/herdr/plugins/plannotator-review"
if [[ -d "$LOCAL_PLUGIN" ]]; then
	if grep -Fq '"plugin_id":"local.plannotator-review"' <<<"$(herdr plugin list --json 2>/dev/null || true)"; then
		echo "  → local.plannotator-review already linked"
	else
		log_info "Linking local.plannotator-review..."
		herdr plugin link "$LOCAL_PLUGIN"
		log_success "local.plannotator-review linked"
	fi
fi
