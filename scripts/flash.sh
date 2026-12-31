#!/usr/bin/env bash
# Compile and flash the selected keyboard revision using QMK tooling.
set -euo pipefail

# shellcheck source=scripts/lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() {
    cat <<'EOF'
Usage: scripts/flash.sh [--keyboard VENDOR/BOARD] [--rev REVISION] [-- <extra qmk flash args>]

Defaults: kprepublic/cstc40 + rev2. For CSTC40, --rev also accepts 1|2|3.

Runs: qmk flash -kb <keyboard>/<rev> -km midi
Requires scripts/apply.sh for the same keyboard/revision.

CSTC40 notes:
  rev1/rev2 (stm32-dfu): requires dfu-util + udev rules. Put the board in DFU
    bootloader first: hold the top-left key (matrix [0,0]) while plugging in
    (Bootmagic Lite; resets EEPROM), or use the physical reset/BOOT0 button.
    rev2 has a pin A10 quirk: pressing R during boot can help DFU entry.
  rev3 (tinyuf2): put the board in the UF2 bootloader (physical reset); a UF2
    drive should appear. QMK flash copies the UF2 image to it.
EOF
}

parse_target_args "$@"
if ((ARG_HELP)); then
    usage
    exit 0
fi

KEYBOARD="$(resolve_keyboard "$ARG_KEYBOARD")"
REV="$(resolve_rev "$ARG_REV")"
TARGET="$(keyboard_for_rev "$KEYBOARD" "$REV")"
require_qmk_submodule
require_keyboard_rev "$KEYBOARD" "$REV"
setup_qmk_env
require_overlay_applied "$KEYBOARD" "$REV"

if [[ "$KEYBOARD" == "$DEFAULT_KEYBOARD" ]]; then
    if [[ "$REV" == rev3 ]]; then
        info "rev3: put the board in tinyuf2 bootloader now (UF2 drive should appear on the host)."
    else
        if ! command -v dfu-util >/dev/null 2>&1; then
            die "dfu-util not found in PATH: install dfu-util for CLI DFU flashing of $REV, or use the browser flasher (scripts/web.sh)"
        fi
        info "$REV: put the board in stm32-dfu bootloader now (Bootmagic hold top-left at plug-in, or physical reset/BOOT0)."
    fi
else
    info "$TARGET: put the board in its bootloader mode now."
fi

info "Flashing $TARGET keymap $KEYMAP_NAME (qmk flash compiles first if needed)"
"$(qmk_bin)" flash -kb "$TARGET" -km "$KEYMAP_NAME" "${ARG_REST[@]}"
info "Flash finished for $TARGET."
