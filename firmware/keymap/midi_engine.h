// Copyright 2026 dixie
// SPDX-License-Identifier: GPL-2.0-or-later

#pragma once

#include <stdbool.h>
#include <stdint.h>

#define MIDI_SCALE_COUNT 12
#define MIDI_NOTE_ROWS 3
#define MIDI_NOTE_COLS 12
#define MIDI_NOTE_SLOTS (MIDI_NOTE_ROWS * MIDI_NOTE_COLS)

#define MIDI_DEFAULT_ROOT_PC 0
#define MIDI_DEFAULT_SCALE_IDX 0
#define MIDI_DEFAULT_CHANNEL 0
#define MIDI_DEFAULT_BASE_OCTAVE 4   // octave of the root nearest the middle of the 36-note sequence
#define MIDI_DEFAULT_BASE_VELOCITY 64 // selectable even base velocity (8..96), default 64
#define MIDI_BASE_VELOCITY_OPTION_COUNT 7

#define MIDI_HALF_COLS (MIDI_NOTE_COLS / 2) // 6 columns per physical half
#define MIDI_HALF_SLOTS (MIDI_NOTE_SLOTS / 2) // 18-note sequence per half in split mode
#define MIDI_DEFAULT_SPLIT_ENABLED 0
#define MIDI_DEFAULT_SPLIT_SECOND_CHANNEL 1   // channel 2 for the second half; channel is the first half channel
#define MIDI_DEFAULT_SPLIT_HALF 0            // 0 = editing first half channel, 1 = editing second half channel

#define MIDI_VEL_MOD_V16 0
#define MIDI_VEL_MOD_V32 1
#define MIDI_VEL_MOD_V96 2
#define MIDI_VEL_MOD_V127 3

#define MIDI_BASE_OCTAVE_MIN (-1)    // base octave selects the octave of the middle root, range -1..8
#define MIDI_BASE_OCTAVE_MAX 8
#define CSTC_MIDI_CHANNEL_MAX 15

typedef struct {
    uint8_t root_pc;           // 0..11, 0 = C
    uint8_t scale_idx;         // 0..MIDI_SCALE_COUNT-1
    uint8_t channel;           // 0..15 (MIDI channel 1..16): first half channel; all notes when split off
    int8_t  base_octave;       // -1..8: octave of the root nearest the middle of the sequence
    uint8_t base_velocity;     // selectable even velocity 8..96, default 64
    uint8_t split_enabled;     // 0 = all notes use channel, 1 = split left/right note halves
    uint8_t split_second_channel; // 0..15 second/right half channel, cols 6..11 when split on
    uint8_t split_half;        // 0 = channel keys edit first half, 1 = edit second half
} midi_state_t;

typedef struct {
    uint8_t notes;             // N = popcount(mask)
    uint8_t intervals[12];     // sorted semitone offsets, intervals[0] == 0
    uint16_t mask;
} midi_scale_t;

void midi_state_defaults(midi_state_t *state);
bool midi_state_fields_valid(const uint8_t root_pc, const uint8_t scale_idx, const uint8_t channel, const int8_t base_octave, const uint8_t base_velocity);
bool midi_split_fields_valid(const uint8_t split_enabled, const uint8_t split_second_channel, const uint8_t split_half);
uint8_t midi_middle_root_slot(uint8_t scale_idx, bool split_enabled);
uint8_t midi_channel_for_cell(const midi_state_t *state, uint8_t row, uint8_t col);
uint8_t midi_edit_channel(const midi_state_t *state);

// Base velocity options (always even): 8, 16, 24, 32, 48, 64, 96.
bool midi_base_velocity_option(uint8_t idx, uint8_t *velocity_out);
bool midi_base_velocity_valid(uint8_t velocity);
uint8_t midi_base_velocity_to_wire(uint8_t velocity);

// Velocity modifier formulas, clamped to MIDI 0..127 (never off):
//   V16 -> base / 4 (integer division), V32 -> base / 2, V96 -> min(127, base * 1.5), V127 -> min(127, base * 2).
// Returns false only for an unknown modifier.
bool midi_modifier_velocity(uint8_t base_velocity, uint8_t modifier, uint8_t *velocity_out);

uint8_t midi_scale_count(void);
const midi_scale_t *midi_scale_at(uint8_t idx);

// Notes play as one sequence from bottom-left to top-right:
// sequence slot 0 = row 2, col 0 (lowest note on the board)
// sequence slot 35 = row 0, col 11 (highest note on the board)
// Grid rows top-to-bottom are 0..2; rows 2, 1, 0 hold sequence slots 0..11, 12..23, 24..35.
uint8_t midi_slot_for_cell(uint8_t row, uint8_t col);
// In split mode each physical half (cols 0..5 and cols 6..11) uses the same
// 18-slot sequence: slot = (2 - row) * 6 + (col % 6).
uint8_t midi_slot_for_cell_mode(uint8_t row, uint8_t col, bool split_enabled);

// slot 0..35 is the sequence position in non-split mode (0..17 per half in split mode). The root nearest the middle of the
// sequence gets the configured base octave; other notes follow by scale degrees.
// Returns false when the resulting note is outside 0..127 (or slot invalid).
bool midi_note_for_slot(const midi_state_t *state, uint8_t slot, uint8_t *note_out, bool *is_root_out);
