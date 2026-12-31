// Copyright 2026 dixie
// SPDX-License-Identifier: GPL-2.0-or-later

#pragma once

#include "midi_engine.h"

// Load persisted state from QMK's EEPROM user datablock; falls back to defaults
// when the datablock is missing, invalid, or fails validation.
void midi_persist_load(midi_state_t *state);

// Persist state to QMK's EEPROM user datablock.
void midi_persist_save(const midi_state_t *state);
