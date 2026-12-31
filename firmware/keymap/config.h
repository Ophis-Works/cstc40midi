// Copyright 2026 dixie
// SPDX-License-Identifier: GPL-2.0-or-later

#pragma once

// ---------------------------------------------------------------------------
// MIDI-only USB device
// ---------------------------------------------------------------------------
// patches/qmk-midi-only.patch + rules.mk MIDI_ONLY=yes compile the QMK HID
// keyboard interface and endpoint out of the USB descriptors and transport.
// Fail loudly if the keymap is built against unpatched QMK.
#ifndef USB_MIDI_ONLY
#    error "USB_MIDI_ONLY is not defined: apply patches/qmk-midi-only.patch (./scripts/apply.sh) and keep MIDI_ONLY = yes in rules.mk"
#endif

// Host-visible USB product string (generated info_config.h defines PRODUCT as
// "cstc40" guarded by #ifndef, so undef before overriding).
#undef PRODUCT
#define PRODUCT "CSTC40 MIDI"

// ---------------------------------------------------------------------------
// Minimal feature set / debug off
// ---------------------------------------------------------------------------
#define NO_ACTION_TAPPING
#define NO_ACTION_ONESHOT
// Do NOT define NO_ACTION_LAYER: QMK layers resolve _PLAY/_CFG_PITCH/_CFG_MIDI.

// EEPROM user datablock for midi_persist.c (QMK eeconfig user datablock).
#define EECONFIG_USER_DATA_SIZE 16

// ---------------------------------------------------------------------------
// RGB matrix: keep driver, drop sleep + every stock animation.
// Only NONE + SOLID_COLOR remain; all per-key colors come from keymap.c's
// rgb_matrix_indicators_advanced_user().
// ---------------------------------------------------------------------------
#undef RGB_MATRIX_SLEEP
#undef RGB_MATRIX_KEYPRESSES
#undef RGB_MATRIX_KEYREACTIVE_ENABLED
#undef RGB_MATRIX_FRAMEBUFFER_EFFECTS
#define RGB_MATRIX_DEFAULT_ON true
#define RGB_MATRIX_DEFAULT_MODE RGB_MATRIX_SOLID_COLOR
#define RGB_MATRIX_DEFAULT_VAL 255

#undef ENABLE_RGB_MATRIX_ALPHAS_MODS
#undef ENABLE_RGB_MATRIX_GRADIENT_UP_DOWN
#undef ENABLE_RGB_MATRIX_GRADIENT_LEFT_RIGHT
#undef ENABLE_RGB_MATRIX_BREATHING
#undef ENABLE_RGB_MATRIX_BAND_SAT
#undef ENABLE_RGB_MATRIX_BAND_VAL
#undef ENABLE_RGB_MATRIX_BAND_PINWHEEL_SAT
#undef ENABLE_RGB_MATRIX_BAND_PINWHEEL_VAL
#undef ENABLE_RGB_MATRIX_BAND_SPIRAL_SAT
#undef ENABLE_RGB_MATRIX_BAND_SPIRAL_VAL
#undef ENABLE_RGB_MATRIX_CYCLE_ALL
#undef ENABLE_RGB_MATRIX_CYCLE_LEFT_RIGHT
#undef ENABLE_RGB_MATRIX_CYCLE_UP_DOWN
#undef ENABLE_RGB_MATRIX_RAINBOW_MOVING_CHEVRON
#undef ENABLE_RGB_MATRIX_CYCLE_OUT_IN
#undef ENABLE_RGB_MATRIX_CYCLE_OUT_IN_DUAL
#undef ENABLE_RGB_MATRIX_CYCLE_PINWHEEL
#undef ENABLE_RGB_MATRIX_CYCLE_SPIRAL
#undef ENABLE_RGB_MATRIX_DUAL_BEACON
#undef ENABLE_RGB_MATRIX_RAINBOW_BEACON
#undef ENABLE_RGB_MATRIX_RAINBOW_PINWHEELS
#undef ENABLE_RGB_MATRIX_FLOWER_BLOOMING
#undef ENABLE_RGB_MATRIX_RAINDROPS
#undef ENABLE_RGB_MATRIX_JELLYBEAN_RAINDROPS
#undef ENABLE_RGB_MATRIX_HUE_BREATHING
#undef ENABLE_RGB_MATRIX_HUE_PENDULUM
#undef ENABLE_RGB_MATRIX_HUE_WAVE
#undef ENABLE_RGB_MATRIX_PIXEL_FRACTAL
#undef ENABLE_RGB_MATRIX_PIXEL_FLOW
#undef ENABLE_RGB_MATRIX_PIXEL_RAIN
#undef ENABLE_RGB_MATRIX_TYPING_HEATMAP
#undef ENABLE_RGB_MATRIX_DIGITAL_RAIN
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE_SIMPLE
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE_WIDE
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE_MULTIWIDE
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE_CROSS
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE_MULTICROSS
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE_NEXUS
#undef ENABLE_RGB_MATRIX_SOLID_REACTIVE_MULTINEXUS
#undef ENABLE_RGB_MATRIX_SPLASH
#undef ENABLE_RGB_MATRIX_MULTISPLASH
#undef ENABLE_RGB_MATRIX_SOLID_SPLASH
#undef ENABLE_RGB_MATRIX_SOLID_MULTISPLASH
#undef ENABLE_RGB_MATRIX_STARLIGHT
#undef ENABLE_RGB_MATRIX_STARLIGHT_SMOOTH
#undef ENABLE_RGB_MATRIX_STARLIGHT_DUAL_HUE
#undef ENABLE_RGB_MATRIX_STARLIGHT_DUAL_SAT
#undef ENABLE_RGB_MATRIX_RIVERFLOW

// Optional latency tuning if LED I2C writes ever delay key processing:
// #define RGB_MATRIX_LED_FLUSH_LIMIT 22
// #define RGB_MATRIX_LED_PROCESS_LIMIT 8
