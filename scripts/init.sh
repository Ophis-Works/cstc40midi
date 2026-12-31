#!/usr/bin/env bash
# One-time (or idempotent) repo setup: QMK submodule, local QMK CLI, QMK internal submodules, keyboard/revision choice.
set -euo pipefail

# shellcheck source=scripts/lib.sh
source "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/lib.sh"

usage() {
    cat <<'EOF'
Usage: scripts/init.sh [--keyboard VENDOR/BOARD] [--rev REVISION]

Defaults: kprepublic/cstc40 + rev2. For CSTC40, --rev also accepts 1|2|3.

Initializes qmk_firmware (git submodule), installs the QMK CLI into .venv if
needed, initializes QMK's internal submodules, and selects/persists the
keyboard + revision used by apply/compile/verify/flash.

Keyboard precedence: --keyboard > $QMK_KEYBOARD > .cstc40-keyboard > kprepublic/cstc40.
Revision precedence: --rev > $QMK_REV > $CSTC40_REV > .cstc40-rev > rev2.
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

info "Repo: $ROOT"

# 1. Check requirements up front and report everything missing at once.
MISSING=()

require_cmd() {
    local cmd="$1" why="$2"
    if ! command -v "$cmd" >/dev/null 2>&1; then
        MISSING+=("$cmd: $why")
    fi
}

require_cmd git "needed to fetch/update the qmk_firmware submodule"
require_cmd make "needed by QMK builds"
require_cmd arm-none-eabi-gcc "ARM toolchain, needed to compile the firmware"
require_cmd arm-none-eabi-size "ARM binutils, needed to report firmware size"
require_cmd arm-none-eabi-objcopy "ARM binutils, needed for firmware images"
require_cmd python3 "needed for web.sh and QMK helper scripts"

CC_BIN="${CC:-gcc}"
if ! command -v "$CC_BIN" >/dev/null 2>&1; then
    MISSING+=("$CC_BIN: C compiler needed for host tests (CC=$CC_BIN)")
fi

# QMK CLI: either QMK_BIN, the repo-local .venv, or a way to create .venv.
if [[ -n "${QMK_BIN:-}" ]]; then
    if [[ ! -x "$QMK_BIN" ]]; then
        MISSING+=("QMK_BIN=$QMK_BIN: not executable")
    fi
elif [[ ! -x "$VENV_DIR/bin/qmk" ]]; then
    if ! command -v uv >/dev/null 2>&1; then
        if ! command -v python3 >/dev/null 2>&1; then
            MISSING+=("uv or python3: need one to install the QMK CLI into .venv (or set QMK_BIN)")
        elif ! python3 -c 'import venv, ensurepip' >/dev/null 2>&1; then
            MISSING+=("uv or python3 with venv/ensurepip: needed to install the QMK CLI into .venv (or install uv / set QMK_BIN)")
        fi
    fi
fi

# Bundled DFU suffix helper (used by QMK's STM32 DFU .bin build step) unless
# the caller explicitly supplies DFU_SUFFIX.
if [[ -z "${DFU_SUFFIX:-}" && ! -x "$DFU_SUFFIX_HELPER" ]]; then
    MISSING+=("$DFU_SUFFIX_HELPER: bundled DFU suffix helper is missing or not executable")
fi

if ((${#MISSING[@]} > 0)); then
    {
        printf 'error: missing requirements for %s:\n' "$TARGET"
        for item in "${MISSING[@]}"; do
            printf '  - %s\n' "$item"
        done
        printf 'Install the missing tools (or set QMK_BIN / CC / QMK_KEYBOARD / QMK_REV) and re-run scripts/init.sh --keyboard %s --rev %s\n' "$KEYBOARD" "$REV"
    } >&2
    exit 1
fi

if ! command -v gjs >/dev/null 2>&1; then
    warn "gjs not found (optional): web JS tests will be skipped by scripts/verify.sh."
fi

# dfu-util is only needed for CLI flashing of CSTC40 rev1/rev2 (not build/verify/web flasher).
if [[ "$KEYBOARD" == "$DEFAULT_KEYBOARD" && ( "$REV" == rev1 || "$REV" == rev2 ) ]] && ! command -v dfu-util >/dev/null 2>&1; then
    warn "dfu-util not found: needed for scripts/flash.sh on $REV (CLI DFU flashing). Compilation, verification and the browser flasher do not need it."
fi

# 2. qmk_firmware submodule (pinned commit in .gitmodules / index)
if [[ ! -d "$QMK_DIR/.git" && ! -f "$QMK_DIR/.git" ]]; then
    info "Initializing qmk_firmware submodule"
    git -C "$ROOT" submodule update --init --depth 1 qmk_firmware
fi
require_qmk_submodule

# 2. QMK CLI in a repo-local virtualenv (unless QMK_BIN or local/global qmk exists)
if [[ -n "${QMK_BIN:-}" ]]; then
    info "Using QMK_BIN=$QMK_BIN"
elif [[ -x "$VENV_DIR/bin/qmk" ]]; then
    info "QMK CLI already installed at .venv/bin/qmk"
else
    info "Installing QMK CLI into .venv"
    if command -v uv >/dev/null 2>&1; then
        uv venv --python "${QMK_PYTHON:-3.12}" "$VENV_DIR"
        uv pip install --python "$VENV_DIR/bin/python" -r "$ROOT/requirements-qmk.txt"
    elif command -v python3 >/dev/null 2>&1; then
        python3 -m venv "$VENV_DIR"
        "$VENV_DIR/bin/python" -m pip install --upgrade pip >/dev/null
        "$VENV_DIR/bin/python" -m pip install -r "$ROOT/requirements-qmk.txt"
    else
        die "Need 'uv' or 'python3 -m venv' to install the QMK CLI into .venv (or set QMK_BIN)."
    fi
fi

setup_qmk_env
info "QMK CLI: $("$(qmk_bin)" --version)"

# 3. QMK's internal submodules (chibios, etc.) - shallow via QMK tooling
if git -C "$QMK_DIR" submodule status | grep -q '^-'; then
    info "Initializing QMK internal submodules (shallow)"
    "$(qmk_bin)" git-submodule --sync
else
    info "QMK internal submodules already initialized"
fi

require_keyboard_rev "$KEYBOARD" "$REV"

# 4. Keyboard/revision selection (persisted)
write_keyboard_file "$KEYBOARD"
write_rev_file "$REV"
info "QMK firmware commit: $(git -C "$QMK_DIR" rev-parse --short HEAD)"
info "Selected target: $TARGET (keyboard $KEYBOARD, rev $REV)"
if [[ "$KEYBOARD" == "$DEFAULT_KEYBOARD" ]]; then
    if [[ "$REV" == rev3 ]]; then
        info "rev3 uses tinyuf2: flashing writes a .uf2 to the UF2 drive."
    else
        info "$REV uses stm32-dfu: DFU suffix is generated by the bundled $DFU_SUFFIX_HELPER; CLI flashing uses dfu-util."
    fi
fi
info "Requirements OK for $TARGET."

info "Done. Next: scripts/apply.sh --keyboard $KEYBOARD --rev $REV, then scripts/compile.sh --keyboard $KEYBOARD --rev $REV"
info "     To switch later: scripts/init.sh --keyboard <VENDOR/BOARD> --rev <REV> (or pass --keyboard/--rev to any script)."
