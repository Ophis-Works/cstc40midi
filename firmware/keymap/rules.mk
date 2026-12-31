# Copyright 2026 dixie
# SPDX-License-Identifier: GPL-2.0-or-later

# ---- Needed ----
MIDI_ENABLE = yes
MIDI_ONLY = yes             # USB MIDI only: no HID keyboard interface/endpoint (needs patches/qmk-midi-only.patch)
RGB_MATRIX_ENABLE = yes
BOOTMAGIC_ENABLE = yes      # Bootmagic Lite: hold top-left key at plug-in for bootloader
LTO_ENABLE = yes

SRC += midi_engine.c
SRC += midi_persist.c

# ---- Not used: explicitly off ----

# Keyboard info.json turns these on by default
MOUSEKEY_ENABLE = no        # no mouse emulation
EXTRAKEY_ENABLE = no        # no media/system keys
NKRO_ENABLE = no            # no NKRO report descriptor / HID report path

# Debugging / console
CONSOLE_ENABLE = no         # no hid_listen / dprintf console
COMMAND_ENABLE = no         # no MAGIC command keycodes
DEBUG_ENABLE = no

# Default-enabled generic features (QMK defaults unless disabled)
GRAVE_ESC_ENABLE = no       # no KC_GESC
MAGIC_ENABLE = no           # no magic keycodes
SEND_STRING_ENABLE = no     # no SEND_STRING / text macros
SPACE_CADET_ENABLE = no     # no space cadet

# Unused software features
AUTO_SHIFT_ENABLE = no
AUTOCORRECT_ENABLE = no
CAPS_WORD_ENABLE = no
COMBO_ENABLE = no
DYNAMIC_MACRO_ENABLE = no
DYNAMIC_KEYMAP_ENABLE = no  # no dynamic keymap storage
TAP_DANCE_ENABLE = no
LEADER_ENABLE = no
KEY_OVERRIDE_ENABLE = no
KEY_LOCK_ENABLE = no
LAYER_LOCK_ENABLE = no
REPEAT_KEY_ENABLE = no
SECURE_ENABLE = no
SEQUENCER_ENABLE = no
SWAP_HANDS_ENABLE = no
TRI_LAYER_ENABLE = no
WPM_ENABLE = no
PROGRAMMABLE_BUTTON_ENABLE = no
JOYSTICK_ENABLE = no
DIGITIZER_ENABLE = no
ENCODER_ENABLE = no
ENCODER_MAP_ENABLE = no
DIP_SWITCH_ENABLE = no
STENO_ENABLE = no
VIRTSER_ENABLE = no
PS2_ENABLE = no

# Unused hardware / lighting subsystems
LED_MATRIX_ENABLE = no
RGBLIGHT_ENABLE = no
BACKLIGHT_ENABLE = no
SLEEP_LED_ENABLE = no
OLED_ENABLE = no
QUANTUM_PAINTER_ENABLE = no
HAPTIC_ENABLE = no
AUDIO_ENABLE = no
BLUETOOTH_ENABLE = no

# Unicode / text input
UNICODE_ENABLE = no
UCIS_ENABLE = no
UNICODEMAP_ENABLE = no

# Host-side config protocols not used
VIA_ENABLE = no
RAW_ENABLE = no

# Structure - board is a single 4x12 matrix
CUSTOM_MATRIX = no
SPLIT_KEYBOARD = no
