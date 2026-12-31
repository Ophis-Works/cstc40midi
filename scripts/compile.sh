#!/usr/bin/env bash
# Compile the selected keyboard revision with QMK tooling.
set -euo pipefail

# shellcheck source=scripts/lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() {
    cat <<'EOF'
Usage: scripts/compile.sh [--keyboard VENDOR/BOARD] [--rev REVISION] [-- <extra qmk compile args>]

Requires scripts/apply.sh to have been run for the same keyboard/revision.
Runs: qmk compile -kb <keyboard>/<rev> -km midi

Defaults: kprepublic/cstc40 + rev2. For CSTC40, --rev also accepts 1|2|3.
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

info "Compiling $TARGET keymap $KEYMAP_NAME"
"$(qmk_bin)" compile -kb "$TARGET" -km "$KEYMAP_NAME" "${ARG_REST[@]}"

TARGET_SAFE="$(printf '%s_%s' "$TARGET" "$KEYMAP_NAME" | tr '/' '_')"
info "Build artifacts:"
for ext in bin hex uf2 elf; do
    f="$QMK_DIR/$TARGET_SAFE.$ext"
    if [[ -f "$f" ]]; then
        printf '  %s\n' "$f"
    fi
done

# Audit the compiled USB descriptors: the firmware must enumerate as a
# MIDI-only device (no HID keyboard interface, no interrupt endpoint).
info "Auditing USB descriptors for MIDI-only device"
AUDITED=0
for ext in bin uf2; do
    f="$QMK_DIR/$TARGET_SAFE.$ext"
    if [[ -f "$f" ]]; then
        python3 "$ROOT/scripts/check_usb_midi_only.py" "$f"
        AUDITED=1
    fi
done
((AUDITED == 1)) || die "no .bin/.uf2 firmware artifact found to audit for $TARGET_SAFE"
