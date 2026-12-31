// Copyright 2026 dixie
// SPDX-License-Identifier: GPL-2.0-or-later

#include "midi_engine.h"

// 12-bit scale masks; bit i = semitone i above the root is in the scale.
// Index order is the config-layer order (Pitch config row 1, columns 0..11).
static const uint16_t scale_masks[MIDI_SCALE_COUNT] = {
    0xFFF, // 0  Chromatic        0,1,2,3,4,5,6,7,8,9,10,11
    0xAB5, // 1  Major            0,2,4,5,7,9,11
    0x5AD, // 2  Natural Minor    0,2,3,5,7,8,10
    0x9AD, // 3  Harmonic Minor   0,2,3,5,7,8,11
    0x6AD, // 4  Dorian           0,2,3,5,7,9,10
    0x5AB, // 5  Phrygian         0,1,3,5,7,8,10
    0xAD5, // 6  Lydian           0,2,4,6,7,9,11
    0x6B5, // 7  Mixolydian       0,2,4,5,7,9,10
    0x56B, // 8  Locrian          0,1,3,5,6,8,10
    0x295, // 9  Major Pentatonic 0,2,4,7,9
    0x4A9, // 10 Minor Pentatonic 0,3,5,7,10
    0x4E9, // 11 Blues            0,3,5,6,7,10
};

static midi_scale_t scales[MIDI_SCALE_COUNT];
static bool scales_ready;

static void scales_init(void) {
    if (scales_ready) {
        return;
    }
    for (uint8_t i = 0; i < MIDI_SCALE_COUNT; i++) {
        midi_scale_t *scale = &scales[i];
        const uint16_t mask  = scale_masks[i];
        scale->mask          = mask;
        scale->notes         = 0;
        for (uint8_t semitone = 0; semitone < 12; semitone++) {
            if (mask & (1u << semitone)) {
                scale->intervals[scale->notes++] = semitone;
            }
        }
    }
    scales_ready = true;
}

static const uint8_t base_velocity_options[MIDI_BASE_VELOCITY_OPTION_COUNT] = {8, 16, 24, 32, 48, 64, 96};

void midi_state_defaults(midi_state_t *state) {
    state->root_pc          = MIDI_DEFAULT_ROOT_PC;
    state->scale_idx        = MIDI_DEFAULT_SCALE_IDX;
    state->channel          = MIDI_DEFAULT_CHANNEL;
    state->base_octave      = MIDI_DEFAULT_BASE_OCTAVE;
    state->base_velocity    = MIDI_DEFAULT_BASE_VELOCITY;
    state->split_enabled       = MIDI_DEFAULT_SPLIT_ENABLED;
    state->split_second_channel = MIDI_DEFAULT_SPLIT_SECOND_CHANNEL;
    state->split_half          = MIDI_DEFAULT_SPLIT_HALF;
}

bool midi_base_velocity_option(uint8_t idx, uint8_t *velocity_out) {
    if (idx >= MIDI_BASE_VELOCITY_OPTION_COUNT) {
        return false;
    }
    if (velocity_out) {
        *velocity_out = base_velocity_options[idx];
    }
    return true;
}

bool midi_base_velocity_valid(uint8_t velocity) {
    for (uint8_t i = 0; i < MIDI_BASE_VELOCITY_OPTION_COUNT; i++) {
        if (base_velocity_options[i] == velocity) {
            return true;
        }
    }
    return false;
}

uint8_t midi_base_velocity_to_wire(uint8_t velocity) {
    return velocity;
}

bool midi_modifier_velocity(uint8_t base_velocity, uint8_t modifier, uint8_t *velocity_out) {
    int16_t velocity;
    switch (modifier) {
        case MIDI_VEL_MOD_V16:
            velocity = (int16_t)(base_velocity / 4);
            break;
        case MIDI_VEL_MOD_V32:
            velocity = (int16_t)(base_velocity / 2);
            break;
        case MIDI_VEL_MOD_V96:
            velocity = (int16_t)(((uint16_t)base_velocity * 3) / 2);
            break;
        case MIDI_VEL_MOD_V127:
            velocity = (int16_t)((uint16_t)base_velocity * 2);
            break;
        default:
            return false;
    }
    if (velocity < 0) {
        velocity = 0;
    } else if (velocity > 127) {
        velocity = 127;
    }
    if (velocity_out) {
        *velocity_out = (uint8_t)velocity;
    }
    return true;
}

bool midi_state_fields_valid(const uint8_t root_pc, const uint8_t scale_idx, const uint8_t channel, const int8_t base_octave, const uint8_t base_velocity) {
    return root_pc < 12 && scale_idx < MIDI_SCALE_COUNT && channel <= CSTC_MIDI_CHANNEL_MAX && base_octave >= MIDI_BASE_OCTAVE_MIN && base_octave <= MIDI_BASE_OCTAVE_MAX && midi_base_velocity_valid(base_velocity);
}

bool midi_split_fields_valid(const uint8_t split_enabled, const uint8_t split_second_channel, const uint8_t split_half) {
    return split_enabled <= 1 && split_second_channel <= CSTC_MIDI_CHANNEL_MAX && split_half <= 1;
}

uint8_t midi_channel_for_cell(const midi_state_t *state, uint8_t row, uint8_t col) {
    if (row >= MIDI_NOTE_ROWS || col >= MIDI_NOTE_COLS) {
        return state->channel;
    }
    // Physical split: left half = cols 0..5, right half = cols 6..11.
    if (state->split_enabled && col >= MIDI_HALF_COLS) {
        return state->split_second_channel;
    }
    return state->channel; // first/left half channel, also used by all notes when split is off
}

uint8_t midi_edit_channel(const midi_state_t *state) {
    // HALF is always the channel edit selector, independent of split on/off.
    return state->split_half ? state->split_second_channel : state->channel;
}

uint8_t midi_scale_count(void) {
    return MIDI_SCALE_COUNT;
}

const midi_scale_t *midi_scale_at(uint8_t idx) {
    scales_init();
    if (idx >= MIDI_SCALE_COUNT) {
        idx = 0;
    }
    return &scales[idx];
}

// The root nearest the middle of the 36-note sequence. Distances are compared
// doubled (|2*slot - 35|) so the exact midpoint 17.5 needs no floats; ties keep
// the first (lowest) root slot.
static uint8_t middle_root_slot(uint8_t notes_in_scale, uint8_t slots) {
    uint8_t best_slot = 0;
    uint16_t best_distance = UINT16_MAX;
    for (uint8_t slot = 0; slot < slots; slot = (uint8_t)(slot + notes_in_scale)) {
        const uint16_t twice = (uint16_t)slot * 2u;
        const uint16_t distance = (twice >= (uint16_t)(slots - 1)) ? (uint16_t)(twice - (slots - 1)) : (uint16_t)((slots - 1) - twice);
        if (distance < best_distance) {
            best_distance = distance;
            best_slot = slot;
        }
    }
    return best_slot;
}

uint8_t midi_slot_for_cell_mode(uint8_t row, uint8_t col, bool split_enabled) {
    if (row >= MIDI_NOTE_ROWS || col >= MIDI_NOTE_COLS) {
        return 0xFF;
    }
    if (split_enabled) {
        return (uint8_t)((MIDI_NOTE_ROWS - 1 - row) * MIDI_HALF_COLS + (col % MIDI_HALF_COLS));
    }
    return (uint8_t)((MIDI_NOTE_ROWS - 1 - row) * MIDI_NOTE_COLS + col);
}

uint8_t midi_slot_for_cell(uint8_t row, uint8_t col) {
    return midi_slot_for_cell_mode(row, col, false);
}

// Slot of the root key nearest the middle of the active sequence
// (36 notes normally, 18 notes per half in split mode).
uint8_t midi_middle_root_slot(uint8_t scale_idx, bool split_enabled) {
    scales_init();
    if (scale_idx >= MIDI_SCALE_COUNT) {
        scale_idx = 0;
    }
    return middle_root_slot(scales[scale_idx].notes, split_enabled ? MIDI_HALF_SLOTS : MIDI_NOTE_SLOTS);
}

// slot 0..35 = sequence position, 0 = lowest note (row 2 col 0), 35 = highest (row 0 col 11); one continuous scale run.
// The root nearest the middle of the sequence is assigned the base octave;
// every other note follows from that root by scale degrees forward/backward.
// Returns false only when the resulting note is outside 0..127 (or slot invalid).
bool midi_note_for_slot(const midi_state_t *state, uint8_t slot, uint8_t *note_out, bool *is_root_out) {
    const bool split = state->split_enabled != 0;
    const uint8_t slots = split ? MIDI_HALF_SLOTS : MIDI_NOTE_SLOTS;
    if (slot >= slots) {
        return false;
    }
    scales_init();

    const uint8_t scale_idx   = state->scale_idx < MIDI_SCALE_COUNT ? state->scale_idx : 0;
    const midi_scale_t *scale = &scales[scale_idx];
    const uint8_t center_root = middle_root_slot(scale->notes, slots);

    // rel = signed number of scale degrees from the middle root.
    const int16_t rel = (int16_t)slot - (int16_t)center_root;
    int16_t octave_delta = rel / (int16_t)scale->notes;
    int16_t idx = rel % (int16_t)scale->notes;
    if (idx < 0) { // floor division for slots below the middle root
        idx += (int16_t)scale->notes;
        octave_delta -= 1;
    }

    const int16_t root_midi = (int16_t)(12 * (state->base_octave + 1) + state->root_pc);
    const int16_t note      = (int16_t)(root_midi + 12 * octave_delta + scale->intervals[idx]);
    if (note < 0 || note > 127) {
        return false;
    }

    if (note_out) {
        *note_out = (uint8_t)note;
    }
    if (is_root_out) {
        *is_root_out = (idx == 0);
    }
    return true;
}
