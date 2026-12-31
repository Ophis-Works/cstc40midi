#!/usr/bin/env bash
# Apply firmware/keymap into the qmk_firmware tree for the selected keyboard revision.
set -euo pipefail

# shellcheck source=scripts/lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() {
    cat <<'EOF'
Usage: scripts/apply.sh [--keyboard VENDOR/BOARD] [--rev REVISION] [--clean]

Copies firmware/keymap/* into
  qmk_firmware/keyboards/<keyboard>/<rev>/keymaps/midi/
applies patches/qmk-midi-only.patch to qmk_firmware (MIDI-only USB device,
no HID keyboard interface), and persists the selected keyboard and revision.

Defaults: kprepublic/cstc40 + rev2. For CSTC40, --rev also accepts 1|2|3.

Only one revision's midi keymap is kept installed at a time; any previously
applied midi keymap folder under another revision of the same keyboard is
removed.
With --clean, removes the applied midi keymap folders for all revisions of the
selected keyboard and reverses the QMK MIDI-only patch.

The QMK submodule is modified only by the keymaps/midi folder and this patch.
EOF
}

CLEAN=0
PARSE_ARGS=()
for arg in "$@"; do
    case "$arg" in
        --clean) CLEAN=1 ;;
        *) PARSE_ARGS+=("$arg") ;;
    esac
done
parse_target_args "${PARSE_ARGS[@]}"
if ((ARG_HELP)); then
    usage
    exit 0
fi
((${#ARG_REST[@]} == 0)) || die "unknown argument: ${ARG_REST[0]}"

KEYBOARD="$(resolve_keyboard "$ARG_KEYBOARD")"
REV="$(resolve_rev "$ARG_REV")"

[[ -d "$KEYMAP_SRC" ]] || die "missing overlay source directory: $KEYMAP_SRC"
require_qmk_submodule

if ((CLEAN)); then
    remove_keymap_revisions "$KEYBOARD"
    revert_qmk_patch
    info "Removed applied keymap folders for $KEYBOARD and reverted the MIDI-only QMK patch."
    exit 0
fi

require_keyboard_rev "$KEYBOARD" "$REV"
TARGET="$(target_keymap_dir "$KEYBOARD" "$REV")"

apply_qmk_patch
remove_keymap_revisions "$KEYBOARD"
mkdir -p "$TARGET"
cp -a "$KEYMAP_SRC"/. "$TARGET"/
ensure_submodule_exclude "$KEYBOARD"
write_keyboard_file "$KEYBOARD"
write_rev_file "$REV"

info "Applied QMK MIDI-only patch -> $QMK_PATCH"
info "Applied firmware/keymap -> $TARGET"
find "$TARGET" -maxdepth 1 -type f -printf '  - %f\n' | sort
info "Selected target: $KEYBOARD/$REV"
info "Next: scripts/compile.sh --keyboard $KEYBOARD --rev $REV"
