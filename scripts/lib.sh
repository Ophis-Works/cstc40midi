#!/usr/bin/env bash
# Shared helpers for the keyboard MIDI scripts. Source this file; do not run it.
if [[ -n "${_CSTC40_LIB_SH:-}" ]]; then
    return 0
fi
_CSTC40_LIB_SH=1

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
QMK_DIR="${QMK_DIR:-$ROOT/qmk_firmware}"
VENV_DIR="$ROOT/.venv"
KEYBOARD_FILE="$ROOT/.cstc40-keyboard"
REV_FILE="$ROOT/.cstc40-rev"
DEFAULT_KEYBOARD="kprepublic/cstc40"
DEFAULT_REV="rev2"
KEYMAP_NAME="midi"
KEYMAP_SRC="$ROOT/firmware/keymap"
QMK_PATCH="$ROOT/patches/qmk-midi-only.patch"
DFU_SUFFIX_HELPER="$ROOT/scripts/dfu_suffix.py"

die() {
    printf 'error: %s\n' "$*" >&2
    exit 1
}

info() {
    printf '==> %s\n' "$*"
}

warn() {
    printf 'warning: %s\n' "$*" >&2
}

normalize_keyboard() {
    local keyboard="${1:-}"
    [[ -n "$keyboard" ]] || die "keyboard cannot be empty"
    if [[ "$keyboard" == /* || "$keyboard" == */ || "$keyboard" == *//* || "$keyboard" == *..* ]]; then
        die "invalid keyboard '$keyboard'. Use a QMK keyboard path such as kprepublic/cstc40 or planck."
    fi
    if [[ ! "$keyboard" =~ ^[A-Za-z0-9][A-Za-z0-9._/-]*$ ]]; then
        die "invalid keyboard '$keyboard'. Use a QMK keyboard path such as kprepublic/cstc40 or planck."
    fi
    printf '%s\n' "$keyboard"
}

normalize_rev() {
    local rev="${1:-}"
    [[ -n "$rev" ]] || die "revision cannot be empty"
    if [[ "$rev" =~ ^[0-9]+$ ]]; then
        rev="rev$rev"
    fi
    if [[ ! "$rev" =~ ^[A-Za-z0-9][A-Za-z0-9._-]*$ ]]; then
        die "invalid revision '$rev'. Use a revision directory name such as rev1, rev2, rev3, or rev6."
    fi
    printf '%s\n' "$rev"
}

# Precedence: explicit --keyboard > $QMK_KEYBOARD > persisted .cstc40-keyboard > kprepublic/cstc40.
resolve_keyboard() {
    local explicit="${1:-}"
    if [[ -n "$explicit" ]]; then
        normalize_keyboard "$explicit"
        return
    fi
    if [[ -n "${QMK_KEYBOARD:-}" ]]; then
        normalize_keyboard "$QMK_KEYBOARD"
        return
    fi
    if [[ -f "$KEYBOARD_FILE" ]]; then
        local saved
        saved="$(tr -d '[:space:]' < "$KEYBOARD_FILE")"
        if [[ -n "$saved" ]]; then
            normalize_keyboard "$saved"
            return
        fi
    fi
    normalize_keyboard "$DEFAULT_KEYBOARD"
}

# Precedence: explicit --rev > $QMK_REV > $CSTC40_REV > persisted .cstc40-rev > rev2.
resolve_rev() {
    local explicit="${1:-}"
    if [[ -n "$explicit" ]]; then
        normalize_rev "$explicit"
        return
    fi
    if [[ -n "${QMK_REV:-}" ]]; then
        normalize_rev "$QMK_REV"
        return
    fi
    if [[ -n "${CSTC40_REV:-}" ]]; then
        normalize_rev "$CSTC40_REV"
        return
    fi
    if [[ -f "$REV_FILE" ]]; then
        local saved
        saved="$(tr -d '[:space:]' < "$REV_FILE")"
        if [[ -n "$saved" ]]; then
            normalize_rev "$saved"
            return
        fi
    fi
    normalize_rev "$DEFAULT_REV"
}

write_keyboard_file() {
    printf '%s\n' "$1" > "$KEYBOARD_FILE"
}

write_rev_file() {
    printf '%s\n' "$1" > "$REV_FILE"
}

# Parses --keyboard VALUE / --keyboard=VALUE / --rev VALUE / --rev=VALUE /
# -h|--help; leaves other args in ARG_REST.
parse_target_args() {
    ARG_KEYBOARD=""
    ARG_REV=""
    ARG_HELP=0
    ARG_REST=()
    while (($#)); do
        case "$1" in
            --keyboard)
                (($# >= 2)) || die "--keyboard requires a value"
                ARG_KEYBOARD="$2"
                shift 2
                ;;
            --keyboard=*)
                ARG_KEYBOARD="${1#*=}"
                shift
                ;;
            --rev)
                (($# >= 2)) || die "--rev requires a value"
                ARG_REV="$2"
                shift 2
                ;;
            --rev=*)
                ARG_REV="${1#*=}"
                shift
                ;;
            -h | --help)
                ARG_HELP=1
                shift
                ;;
            --)
                shift
                ARG_REST+=("$@")
                break
                ;;
            -*)
                die "unknown option: $1"
                ;;
            *)
                ARG_REST+=("$1")
                shift
                ;;
        esac
    done
}

qmk_bin() {
    if [[ -n "${QMK_BIN:-}" ]]; then
        [[ -x "$QMK_BIN" ]] || die "QMK_BIN=$QMK_BIN is not executable"
        printf '%s\n' "$QMK_BIN"
        return
    fi
    if [[ -x "$VENV_DIR/bin/qmk" ]]; then
        printf '%s\n' "$VENV_DIR/bin/qmk"
        return
    fi
    if command -v qmk >/dev/null 2>&1; then
        command -v qmk
        return
    fi
    die "qmk CLI not found. Run scripts/init.sh first."
}

setup_qmk_env() {
    export QMK_HOME="$QMK_DIR"
    local qb
    qb="$(qmk_bin)"
    export PATH="$(dirname "$qb"):$PATH"
    # QMK's STM32 DFU build step calls `dfu-suffix`; use the bundled portable
    # implementation unless the caller explicitly configured another tool.
    if [[ -z "${DFU_SUFFIX:-}" ]]; then
        [[ -x "$DFU_SUFFIX_HELPER" ]] || die "missing executable DFU suffix helper: $DFU_SUFFIX_HELPER"
        export DFU_SUFFIX="$DFU_SUFFIX_HELPER"
    fi
}

keyboard_for_rev() {
    local keyboard="$1"
    local rev="$2"
    printf '%s/%s\n' "$keyboard" "$rev"
}

target_keymap_dir() {
    local keyboard="$1"
    local rev="$2"
    printf '%s/keyboards/%s/%s/keymaps/%s\n' "$QMK_DIR" "$keyboard" "$rev" "$KEYMAP_NAME"
}

require_qmk_submodule() {
    [[ -d "$QMK_DIR/keyboards" ]] || die "QMK submodule not initialized at $QMK_DIR. Run scripts/init.sh."
}

require_keyboard_rev() {
    local keyboard="$1"
    local rev="$2"
    local path="$QMK_DIR/keyboards/$keyboard/$rev"
    [[ -d "$path" ]] || die "QMK keyboard revision not found: $path (check --keyboard and --rev)"
}

check_overlay_applied() {
    local keyboard="$1"
    local rev="$2"
    local target
    target="$(target_keymap_dir "$keyboard" "$rev")"
    [[ -d "$target" ]] || return 1

    local src rel
    while IFS= read -r -d '' src; do
        rel="${src#"$KEYMAP_SRC"/}"
        [[ -f "$target/$rel" ]] || return 1
        cmp -s "$src" "$target/$rel" || return 1
    done < <(find "$KEYMAP_SRC" -type f -print0)
    return 0
}

# Returns 0 when patches/qmk-midi-only.patch is already applied to qmk_firmware.
qmk_patch_applied() {
    [[ -f "$QMK_PATCH" ]] || return 1
    git -C "$QMK_DIR" apply --reverse --check "$QMK_PATCH" >/dev/null 2>&1
}

qmk_patch_can_apply() {
    [[ -f "$QMK_PATCH" ]] || return 1
    git -C "$QMK_DIR" apply --check "$QMK_PATCH" >/dev/null 2>&1
}

apply_qmk_patch() {
    [[ -f "$QMK_PATCH" ]] || die "missing QMK MIDI-only patch: $QMK_PATCH"
    if qmk_patch_applied; then
        return 0
    fi
    if ! qmk_patch_can_apply; then
        die "cannot apply $QMK_PATCH cleanly to qmk_firmware; check 'git -C $QMK_DIR status' and restore the submodule working tree"
    fi
    git -C "$QMK_DIR" apply "$QMK_PATCH"
}

revert_qmk_patch() {
    if qmk_patch_applied; then
        git -C "$QMK_DIR" apply --reverse "$QMK_PATCH"
    fi
}

require_overlay_applied() {
    local keyboard="$1"
    local rev="$2"
    local target
    target="$(keyboard_for_rev "$keyboard" "$rev")"
    if ! check_overlay_applied "$keyboard" "$rev"; then
        die "keymap overlay is not applied for $target (or differs from firmware/keymap). Run scripts/apply.sh --keyboard $keyboard --rev $rev"
    fi
    if ! qmk_patch_applied; then
        die "MIDI-only QMK patch is not applied for $target. Run scripts/apply.sh --keyboard $keyboard --rev $rev"
    fi
}

remove_keymap_revisions() {
    local keyboard="$1"
    local base="$QMK_DIR/keyboards/$keyboard"
    [[ -d "$base" ]] || return 0

    local target
    while IFS= read -r -d '' target; do
        rm -rf "$target"
    done < <(find "$base" -mindepth 3 -maxdepth 3 -type d -path '*/keymaps/midi' -print0)
}

# Keep the generated midi keymap folders invisible to git status of the submodule.
ensure_submodule_exclude() {
    local keyboard="$1"
    local exclude
    exclude="$(git -C "$QMK_DIR" rev-parse --git-path info/exclude)"
    mkdir -p "$(dirname "$exclude")"
    touch "$exclude"
    local pattern="keyboards/$keyboard/*/keymaps/midi/"
    if ! grep -qxF "$pattern" "$exclude"; then
        printf '%s\n' "$pattern" >> "$exclude"
    fi
}
