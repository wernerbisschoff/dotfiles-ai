#!/bin/bash
# shellcheck disable=SC2016  # patch strings are literal JS source, not shell expansions
# Keep Pi's regular-mode TUI from clearing scrollback and replaying the whole
# conversation in Rex sessions.
#
# Rex clients share terminal ownership of a block. When ownership moves between
# clients with different desired sizes (e.g. 83x55 on the Mac and 49x45 on the
# iPhone), the PTY is resized on every flip. Pi's TuiMainScreen answers any
# width or height change with fullRender(true), which writes
# ESC[2J ESC[H ESC[3J (clearing scrollback) and reprints every rendered line.
# In a long session that makes the view flicker and jump back through history.
#
# This patch adds a viewport-only redraw for Rex sessions (REX_BLOCK or
# TERM_PROGRAM=rex): it clears the visible screen and reprints only the last
# `height` lines, leaving scrollback intact. Every fullRender path opts in -
# resize alone was not enough: the clearOnShrink / firstChanged<viewportTop /
# extraLines / deleted-lines fallbacks also replayed everything, and the
# iPhone client appended those replays to its scrollback, splitting and
# repeating paragraphs. Non-Rex terminals keep the existing full replay.
#
# Pi 1.10.0 runs the bundled TUI from dist/bundle/chunks/*.js, not the
# @earendil-works/pi-tui package's readable dist/tui-main-screen.js, so the
# patch targets the bundled chunk that defines isTermuxSession().
#
# Runs on every apply so it survives pi updates. Pi loads pi-tui at startup —
# restart pi (and panes showing the issue) to pick it up.
set -u

GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

log_success() { echo -e "${GREEN}[OK]${NC} $1"; }
log_warn() { echo -e "${YELLOW}[WARN]${NC} $1"; }

pkg_root="$(mise where npm:@earendil-works/pi-coding-agent 2>/dev/null || true)"
if [[ -z "$pkg_root" || ! -d "$pkg_root" ]]; then
	pi_bin="$(command -v pi || true)"
	[[ -n "$pi_bin" ]] || exit 0
	pkg_root="$(cd "$(dirname "$pi_bin")/../.." && pwd)"
fi

targets=()
for candidate in "$pkg_root"/node_modules/.mise/@earendil-works+pi-coding-agent@*/node_modules/@earendil-works/pi-coding-agent/dist/bundle/chunks/*.js; do
	[[ -f "$candidate" ]] || continue
	grep -qF 'function isTermuxSession(){return!!process.env.TERMUX_VERSION}' "$candidate" && targets+=("$candidate")
done

if [[ ${#targets[@]} -eq 0 ]]; then
	log_warn "bundled pi-tui chunk not found under $pkg_root — patch skipped (layout changed?)"
	exit 0
fi

contains() {
	P="$2" perl -0777 -ne 'exit(index($_, $ENV{P}) >= 0 ? 0 : 1)' "$1"
}

replace_text() {
	TARGET="$1" ORIGINAL="$2" PATCHED="$3" perl -0777 -i -pe '
		BEGIN { $o = $ENV{ORIGINAL}; $p = $ENV{PATCHED} }
		$n = s/\Q$o\E/$p/;
		die "replacement count $n\n" unless $n == 1;
	' "$1"
}

labels=()
originals=()
patcheds=()
add_patch() {
	labels+=("$1")
	originals+=("$2")
	patcheds+=("$3")
}

add_patch "Rex session detection" \
	'function isTermuxSession(){return!!process.env.TERMUX_VERSION}' \
	'function isRexSession(){return!!(process.env.REX_BLOCK||process.env.TERM_PROGRAM==="rex")}function isTermuxSession(){return!!process.env.TERMUX_VERSION}'

add_patch "viewport-only fullRender" \
	'fullRender=clear=>{this.fullRedrawCount+=1;' \
	'fullRender=(clear,viewportOnly=!1)=>{let firstLine=viewportOnly?Math.max(0,newLines.length-height):0;this.fullRedrawCount+=1;'

add_patch "viewport-only clear" \
	'output2.append("\x1B[2J\x1B[H\x1B[3J")' \
	'output2.append(viewportOnly?"\x1B[2J\x1B[H":"\x1B[2J\x1B[H\x1B[3J")'

add_patch "viewport-only line range" \
	'for(let i=0;i<newLines.length;i++){i>0&&output2.append(' \
	'for(let i=firstLine;i<newLines.length;i++){i>firstLine&&output2.append('

add_patch "viewport-only cursor clamp" \
	'this.previousViewportTop=Math.max(0,bufferLength-height),this.positionHardwareCursor(cursorPos,newLines.length),this.commitFrame(frame),this.previousWidth=width,this.previousHeight=height}' \
	'this.previousViewportTop=Math.max(0,bufferLength-height);const hardwareCursorPos=viewportOnly&&cursorPos&&cursorPos.row<firstLine?{...cursorPos,row:firstLine}:cursorPos;this.positionHardwareCursor(hardwareCursorPos,newLines.length),this.commitFrame(frame),this.previousWidth=width,this.previousHeight=height}'

add_patch "width change uses Rex viewport redraw" \
	'if(widthChanged){logRedraw(`terminal width changed (${this.previousWidth} -> ${width})`),fullRender(!0);return}' \
	'if(widthChanged){logRedraw(`terminal width changed (${this.previousWidth} -> ${width})`),fullRender(!0,isRexSession());return}'

add_patch "height change uses Rex viewport redraw" \
	'if(heightChanged&&!isTermuxSession()){logRedraw(`terminal height changed (${this.previousHeight} -> ${height})`),fullRender(!0);return}' \
	'if(heightChanged&&!isTermuxSession()){logRedraw(`terminal height changed (${this.previousHeight} -> ${height})`),fullRender(!0,isRexSession());return}'

add_patch "clearOnShrink uses Rex viewport redraw" \
	'logRedraw(`clearOnShrink (maxLinesRendered=${this.maxLinesRendered})`),fullRender(!0);return}' \
	'logRedraw(`clearOnShrink (maxLinesRendered=${this.maxLinesRendered})`),fullRender(!0,isRexSession());return}'

add_patch "deleted-lines viewport fallback uses Rex viewport redraw" \
	'logRedraw(`deleted lines moved viewport up (${targetRow} < ${prevViewportTop})`),fullRender(!0);return}' \
	'logRedraw(`deleted lines moved viewport up (${targetRow} < ${prevViewportTop})`),fullRender(!0,isRexSession());return}'

add_patch "extraLines fallback uses Rex viewport redraw" \
	'logRedraw(`extraLines > height (${extraLines} > ${height})`),fullRender(!0);return}' \
	'logRedraw(`extraLines > height (${extraLines} > ${height})`),fullRender(!0,isRexSession());return}'

add_patch "firstChanged fallback uses Rex viewport redraw" \
	'logRedraw(`firstChanged < viewportTop (${firstChanged} < ${prevViewportTop})`),fullRender(!0);return}' \
	'logRedraw(`firstChanged < viewportTop (${firstChanged} < ${prevViewportTop})`),fullRender(!0,isRexSession());return}'

add_patch "kitty-height fallback uses Rex viewport redraw" \
	'logRedraw(`kitty image taller than screen (${imageReservedRows} > ${height})`),fullRender(!0);return}' \
	'logRedraw(`kitty image taller than screen (${imageReservedRows} > ${height})`),fullRender(!0,isRexSession());return}'

for target in "${targets[@]}"; do
	missing=0
	for i in "${!labels[@]}"; do
		if contains "$target" "${patcheds[$i]}"; then
			continue
		fi
		if ! contains "$target" "${originals[$i]}"; then
			log_warn "${labels[$i]}: target text not found in $target — patch skipped (upstream changed it?)"
			missing=1
		fi
	done
	[[ $missing -eq 0 ]] || continue
	for i in "${!labels[@]}"; do
		if contains "$target" "${patcheds[$i]}"; then
			continue
		fi
		replace_text "$target" "${originals[$i]}" "${patcheds[$i]}" || {
			log_warn "could not write $target — patch skipped"
			exit 0
		}
	done
	if contains "$target" "function isRexSession(){"; then
		log_success "Patched bundled pi-tui Rex viewport redraw (restart pi to load it)"
	else
		log_warn "patch did not take effect in $target"
	fi
done
exit 0
