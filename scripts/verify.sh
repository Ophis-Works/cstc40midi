#!/usr/bin/env bash
# Verify the applied keymap: host tests, QMK lint, and selected build options.
set -euo pipefail

# shellcheck source=scripts/lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() {
    cat <<'EOF'
Usage: scripts/verify.sh [--keyboard VENDOR/BOARD] [--rev REVISION]

Defaults: kprepublic/cstc40 + rev2. For CSTC40, --rev also accepts 1|2|3.

Checks:
  1. firmware/keymap is applied unchanged and patches/qmk-midi-only.patch is applied
  2. host unit tests for firmware/keymap/midi_engine.c
  3. qmk lint -kb <keyboard>/<rev> -km midi
  4. QMK show_all_features matches the intended minimal MIDI-only feature set
EOF
}

parse_target_args "$@"
if ((ARG_HELP)); then
    usage
    exit 0
fi
((${#ARG_REST[@]} == 0)) || die "unexpected argument: ${ARG_REST[0]}"

KEYBOARD="$(resolve_keyboard "$ARG_KEYBOARD")"
REV="$(resolve_rev "$ARG_REV")"
TARGET="$(keyboard_for_rev "$KEYBOARD" "$REV")"
BUILD_DIR="$ROOT/.build-host"
mkdir -p "$BUILD_DIR"

require_qmk_submodule
require_keyboard_rev "$KEYBOARD" "$REV"
setup_qmk_env
require_overlay_applied "$KEYBOARD" "$REV"

# 1. Host tests of the pure mapping engine
info "Running host tests for midi_engine"
CC_BIN="${CC:-gcc}"
"$CC_BIN" -std=c11 -Wall -Wextra -Werror -O2 \
    -o "$BUILD_DIR/test_engine" \
    "$ROOT/host_tests/test_engine.c" \
    "$KEYMAP_SRC/midi_engine.c"
"$BUILD_DIR/test_engine"

# 1b. Web simulator JS engine / module smoke tests (SpiderMonkey via gjs if available)
if command -v gjs >/dev/null 2>&1; then
    info "Running JS engine and module smoke tests (gjs)"
    gjs -m "$ROOT/web/tests/engine.test.js"
    gjs -m "$ROOT/web/tests/modules.test.js"
    gjs -m "$ROOT/web/tests/colors.test.js"
else
    warn "gjs not found; skipping web JS tests (run with any ES-module capable JS runtime)."
fi

# 2. QMK lint on the applied keymap
info "Running qmk lint for $TARGET:midi"
"$(qmk_bin)" lint -kb "$TARGET" -km "$KEYMAP_NAME"

# 3. Feature / build-option audit via QMK make target show_all_features
info "Checking QMK build options for $TARGET:midi"
TARGET_SAFE="$(printf '%s' "$TARGET" | tr '/' '_')"
OPTS_FILE="$BUILD_DIR/features_${TARGET_SAFE}.txt"
if ! make -C "$QMK_DIR" "$TARGET:$KEYMAP_NAME:show_all_features" >"$OPTS_FILE" 2>&1; then
    tail -40 "$OPTS_FILE" >&2
    die "failed to query QMK build options"
fi

expect_option() {
    local key="$1" want="$2"
    if grep -Eq "^[[:space:]]+${key}[[:space:]]+=[[:space:]]+${want}([[:space:]]|$)" "$OPTS_FILE"; then
        printf '  ok: %-28s = %s\n' "$key" "$want"
    else
        grep -E "^[[:space:]]+${key}[[:space:]]+=" "$OPTS_FILE" >&2 || true
        die "expected $key = $want"
    fi
}

expect_option MIDI_ENABLE yes
expect_option MIDI_ONLY yes
expect_option RGB_MATRIX_ENABLE yes
expect_option BOOTMAGIC_ENABLE yes
expect_option LTO_ENABLE yes
expect_option MOUSEKEY_ENABLE no
expect_option EXTRAKEY_ENABLE no
expect_option NKRO_ENABLE no
expect_option CONSOLE_ENABLE no
expect_option COMMAND_ENABLE no
expect_option VIA_ENABLE no
expect_option DYNAMIC_KEYMAP_ENABLE no
expect_option TAP_DANCE_ENABLE no
expect_option COMBO_ENABLE no
expect_option RAW_ENABLE no
expect_option AUDIO_ENABLE no
expect_option RGBLIGHT_ENABLE no
expect_option BACKLIGHT_ENABLE no
expect_option OLED_ENABLE no
expect_option ENCODER_ENABLE no
expect_option SPLIT_KEYBOARD no
expect_option CUSTOM_MATRIX no

if [[ "$KEYBOARD" == "$DEFAULT_KEYBOARD" ]]; then
    if [[ "$REV" == rev3 ]]; then
        expect_option RGB_MATRIX_DRIVER ws2812
    else
        expect_option RGB_MATRIX_DRIVER is31fl3733
    fi
fi

if grep -Eq '^[[:space:]]+(MIDI_BASIC|MIDI_ADVANCED)[[:space:]]*=' "$OPTS_FILE"; then
    die "MIDI_BASIC/MIDI_ADVANCED should not be enabled"
fi

# 3b. MIDI-only USB device audit: patch applied, macro wired through, and no HID keyboard paths left unguarded.
info "Checking MIDI-only USB device configuration"
qmk_patch_applied || die "patches/qmk-midi-only.patch is not applied to qmk_firmware"
if grep -Eq '^[[:space:]]*#define[[:space:]]+USB_MIDI_ONLY' "$KEYMAP_SRC/config.h"; then
    die "USB_MIDI_ONLY must come from rules.mk MIDI_ONLY=yes, not config.h"
fi
grep -q '^# *ifndef USB_MIDI_ONLY' "$KEYMAP_SRC/config.h" || die "config.h must fail compilation when USB_MIDI_ONLY is missing"
grep -q 'MIDI_ONLY = yes' "$KEYMAP_SRC/rules.mk" || die "rules.mk must set MIDI_ONLY = yes"
grep -q 'OPT_DEFS += -DUSB_MIDI_ONLY' "$QMK_DIR/tmk_core/protocol.mk" || die "QMK protocol.mk does not define USB_MIDI_ONLY for MIDI_ONLY=yes"
printf '  ok: %s\n' "qmk-midi-only patch applied; MIDI_ONLY=yes -> USB_MIDI_ONLY"

# 4. Overlay sanity: config.h must undef all RGB animation flags declared by the keyboard metadata.
info "Checking keyboard RGB animations are undef'd in config.h"
ANIMATIONS="$(python3 - "$QMK_DIR/keyboards/$KEYBOARD" "$REV" <<'PY'
import json
import sys
from pathlib import Path

base = Path(sys.argv[1])
rev = sys.argv[2]
candidates = [
    base / rev / "keyboard.json",
    base / rev / "info.json",
    base / "keyboard.json",
    base / "info.json",
]
names = set()
seen = set()
for path in candidates:
    if path in seen or not path.is_file():
        continue
    seen.add(path)
    with path.open(encoding="utf-8") as f:
        info = json.load(f)
    for name in info.get("rgb_matrix", {}).get("animations", {}):
        names.add(name.upper())
for name in sorted(names):
    print(name)
PY
)" || die "failed to read keyboard metadata for $TARGET"
if [[ -n "$ANIMATIONS" ]]; then
    while IFS= read -r anim; do
        [[ -n "$anim" ]] || continue
        grep -q "^#undef ENABLE_RGB_MATRIX_${anim}$" "$KEYMAP_SRC/config.h" || die "missing '#undef ENABLE_RGB_MATRIX_${anim}' in firmware/keymap/config.h"
    done <<< "$ANIMATIONS"
    printf '  ok: all %s RGB animations disabled\n' "$(grep -c . <<< "$ANIMATIONS")"
else
    printf '  ok: no RGB animations declared in keyboard metadata\n'
fi

info "All checks passed for $TARGET."
