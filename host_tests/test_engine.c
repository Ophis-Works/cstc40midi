#include <assert.h>
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>

#include "../firmware/keymap/midi_engine.h"

static void test_defaults_and_scales(void) {
    midi_state_t state;
    midi_state_defaults(&state);
    assert(state.root_pc == 0);
    assert(state.scale_idx == 0);
    assert(state.channel == 0);
    assert(state.base_octave == 4); // octave of the root nearest the middle of the sequence
    assert(state.base_velocity == 64); // selectable even base velocity default
    assert(state.split_enabled == 0);
    assert(state.channel == 0);             // first half channel 1
    assert(state.split_second_channel == 1); // second half channel 2
    assert(state.split_half == 0);          // HALF off: edit first half channel

    assert(midi_scale_count() == 12);

    const uint8_t expected_notes[12] = {12, 7, 7, 7, 7, 7, 7, 7, 7, 5, 5, 6};
    const uint8_t expected_intervals[12][7] = {
        {0, 1, 2, 3, 4, 5, 6},       // chromatic (first 7 shown)
        {0, 2, 4, 5, 7, 9, 11},      // major
        {0, 2, 3, 5, 7, 8, 10},      // natural minor
        {0, 2, 3, 5, 7, 8, 11},      // harmonic minor
        {0, 2, 3, 5, 7, 9, 10},      // dorian
        {0, 1, 3, 5, 7, 8, 10},      // phrygian
        {0, 2, 4, 6, 7, 9, 11},      // lydian
        {0, 2, 4, 5, 7, 9, 10},      // mixolydian
        {0, 1, 3, 5, 6, 8, 10},      // locrian
        {0, 2, 4, 7, 9, 0, 0},       // major pentatonic
        {0, 3, 5, 7, 10, 0, 0},      // minor pentatonic
        {0, 3, 5, 6, 7, 10, 0},      // blues
    };

    for (uint8_t i = 0; i < midi_scale_count(); i++) {
        const midi_scale_t *scale = midi_scale_at(i);
        assert(scale->notes == expected_notes[i]);
        assert(scale->intervals[0] == 0);
        for (uint8_t j = 1; j < scale->notes; j++) {
            assert(scale->intervals[j] < 12);
            assert(scale->intervals[j] > scale->intervals[j - 1]);
        }
        for (uint8_t j = 0; j < 7; j++) {
            if (j < scale->notes) {
                assert(scale->intervals[j] == expected_intervals[i][j]);
            }
        }
    }
}

static void test_chromatic_grid(void) {
    midi_state_t state;
    midi_state_defaults(&state);
    state.scale_idx = 0; // chromatic

    // Physical orientation: lowest note at row 2 col 0, highest at row 0 col 11.
    assert(midi_slot_for_cell(2, 0) == 0);
    assert(midi_slot_for_cell(1, 0) == 12);
    assert(midi_slot_for_cell(0, 0) == 24);
    assert(midi_slot_for_cell(0, 11) == 35);
    assert(midi_slot_for_cell(3, 0) == 0xFF);
    assert(midi_slot_for_cell(0, 12) == 0xFF);

    for (uint8_t slot = 0; slot < MIDI_NOTE_SLOTS; slot++) {
        uint8_t note = 0;
        bool is_root = false;
        assert(midi_note_for_slot(&state, slot, &note, &is_root));
        assert(note == 48 + slot);
        assert(is_root == (slot % 12 == 0));
    }
}

static void test_c_major_grid(void) {
    midi_state_t state;
    midi_state_defaults(&state);
    state.scale_idx = 1; // major, N = 7

    // n = 7, so roots are at slots 0,7,14,21,28,35. The root nearest the middle
    // (17.5) is a tie between slots 14 and 21; ties choose the first: slot 14.
    // Base octave 4 puts that middle root at C4 = 60; the run is C2..C7.
    const uint8_t expected[36] = {
        // row 0: C2 D2 E2 F2 G2 A2 B2 C3 D3 E3 F3 G3
        36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53, 55,
        // row 1: A3 B3 C4 D4 E4 F4 G4 A4 B4 C5 D5 E5
        57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76,
        // row 2: F5 G5 A5 B5 C6 D6 E6 F6 G6 A6 B6 C7
        77, 79, 81, 83, 84, 86, 88, 89, 91, 93, 95, 96,
    };

    for (uint8_t slot = 0; slot < MIDI_NOTE_SLOTS; slot++) {
        uint8_t note = 0;
        bool is_root = false;
        assert(midi_note_for_slot(&state, slot, &note, &is_root));
        assert(note == expected[slot]);
        // Roots occur every N=7 consecutive scale degrees: slots 0,7,14,21,28,35.
        assert(is_root == (slot % 7 == 0));
        if (slot > 0) {
            assert(note > expected[slot - 1]); // strictly ascending, no repeats
        }
    }
    // Middle root (ties -> first) is C4 at slot 14.
    uint8_t note = 0;
    bool is_root = false;
    assert(midi_note_for_slot(&state, 14, &note, &is_root));
    assert(note == 60 && is_root);
}

static void test_root_shift_and_clamping(void) {
    midi_state_t state;
    midi_state_defaults(&state);
    state.scale_idx = 1; // major (N=7), middle root = slot 14 (tie 14/21 -> first)
    state.root_pc = 2;   // D major, base octave 4: middle root D4 = 62; run starts D2 = 38
    uint8_t note = 0;
    assert(midi_note_for_slot(&state, 0, &note, NULL) && note == 38);
    assert(midi_note_for_slot(&state, 1, &note, NULL) && note == 40);
    assert(midi_note_for_slot(&state, 2, &note, NULL) && note == 42);
    assert(midi_note_for_slot(&state, 14, &note, NULL) && note == 62);

    // Base octave 8, root B major: middle root slot 14 = B8 = 119; notes after it
    // rise to 126 at slot 18, then 128 at slot 19 (suppressed). Slots 0..18 are valid.
    state.root_pc = 11;
    state.base_octave = 8;
    uint8_t valid = 0;
    for (uint8_t slot = 0; slot < MIDI_NOTE_SLOTS; slot++) {
        if (midi_note_for_slot(&state, slot, &note, NULL)) {
            valid++;
            assert(note <= 127);
        }
    }
    assert(valid == 19);
    assert(midi_note_for_slot(&state, 0, &note, NULL) && note == 95); // B6, 3 octaves below middle root
    assert(midi_note_for_slot(&state, 14, &note, NULL) && note == 119);
    assert(midi_note_for_slot(&state, 18, &note, NULL) && note == 126);
    assert(!midi_note_for_slot(&state, 19, &note, NULL));

    // Base octave -1 (lowest), root C, chromatic: middle root slot 12 = C-1 = 0.
    // Slots 0..11 fall below 0 and are suppressed; slots 12..35 play 0..23.
    state.scale_idx = 0;
    state.root_pc = 0;
    state.base_octave = -1;
    valid = 0;
    for (uint8_t slot = 0; slot < MIDI_NOTE_SLOTS; slot++) {
        if (midi_note_for_slot(&state, slot, &note, NULL)) {
            valid++;
            assert(note <= 127);
        }
    }
    assert(valid == 24);
    assert(!midi_note_for_slot(&state, 0, &note, NULL));
    assert(!midi_note_for_slot(&state, 11, &note, NULL));
    assert(midi_note_for_slot(&state, 12, &note, NULL) && note == 0);
    assert(midi_note_for_slot(&state, 35, &note, NULL) && note == 23);

    // Base octave 0, root C, chromatic: middle root slot 12 = C0 = 12;
    // slots 12..35 play 12..35; lower slots 0..11 may still be >= 0 for base 0?
    // slot 0 is C-1 = 0, so all 36 slots are valid for base octave 0.
    state.base_octave = 0;
    assert(midi_note_for_slot(&state, 0, &note, NULL) && note == 0);

    // Invalid slot.
    assert(!midi_note_for_slot(&state, MIDI_NOTE_SLOTS, &note, NULL));
}

static void test_all_scales_continuity(void) {
    midi_state_t state;
    midi_state_defaults(&state);
    for (uint8_t s = 0; s < midi_scale_count(); s++) {
        state.scale_idx = s;
        const uint8_t notes_in_scale = midi_scale_at(s)->notes;

        // Find the root nearest the sequence middle (ties -> first).
        uint8_t middle_root = 0;
        int best_distance = 1000;
        for (uint8_t slot = 0; slot < MIDI_NOTE_SLOTS; slot += notes_in_scale) {
            int distance = (2 * (int)slot) - (MIDI_NOTE_SLOTS - 1);
            if (distance < 0) distance = -distance;
            if (distance < best_distance) {
                best_distance = distance;
                middle_root = slot;
            }
        }

        int16_t last_note = -1;
        bool seen_invalid = false;
        for (uint8_t slot = 0; slot < MIDI_NOTE_SLOTS; slot++) {
            uint8_t note = 0;
            bool is_root = false;
            const bool ok = midi_note_for_slot(&state, slot, &note, &is_root);
            if (!ok) {
                seen_invalid = true;
                continue;
            }
            assert(!seen_invalid);
            assert((int16_t)note > last_note); // continuous ascending scale run, no repeats
            last_note = note;
            assert(is_root == (slot % notes_in_scale == 0));
            if (slot == middle_root) {
                // Root nearest the middle is the configured base octave: C4 = 60 at default base 4.
                assert(is_root && note == 60);
            }
        }
        assert(last_note >= 0);
    }
}

static void test_velocity(void) {
    // Selectable base velocities: always even, 8 16 24 32 48 64 96.
    static const uint8_t options[MIDI_BASE_VELOCITY_OPTION_COUNT] = {8, 16, 24, 32, 48, 64, 96};
    for (uint8_t i = 0; i < MIDI_BASE_VELOCITY_OPTION_COUNT; i++) {
        uint8_t velocity = 0;
        assert(midi_base_velocity_option(i, &velocity));
        assert(velocity == options[i]);
        assert(midi_base_velocity_valid(options[i]));
        assert(!midi_base_velocity_valid((uint8_t)(options[i] + 1)));
    }
    uint8_t velocity = 0;
    assert(!midi_base_velocity_option(MIDI_BASE_VELOCITY_OPTION_COUNT, &velocity));

    midi_state_t state;
    midi_state_defaults(&state);
    assert(state.base_velocity == 64);
    assert(midi_base_velocity_to_wire(64) == 64);
    assert(midi_base_velocity_to_wire(96) == 96);
    assert(!midi_base_velocity_valid(128));

    // Modifier formulas clamped to MIDI 0..127 (always active):
    // V16 = base/4 (integer division), V32 = base/2, V96 = min(127, base*1.5), V127 = min(127, base*2).
    struct {
        uint8_t base;
        uint8_t expected[4];
    } cases[] = {
        {8, {2, 4, 12, 16}},
        {16, {4, 8, 24, 32}},
        {24, {6, 12, 36, 48}},
        {32, {8, 16, 48, 64}},
        {48, {12, 24, 72, 96}},
        {64, {16, 32, 96, 127}},
        {96, {24, 48, 127, 127}},
    };
    for (size_t i = 0; i < sizeof(cases) / sizeof(cases[0]); i++) {
        for (uint8_t mod = 0; mod < 4; mod++) {
            assert(midi_modifier_velocity(cases[i].base, mod, &velocity));
            assert(velocity == cases[i].expected[mod]);
            assert(velocity <= 127);
        }
    }
    assert(!midi_modifier_velocity(64, 4, &velocity)); // invalid modifier
}

static void test_split_mode(void) {
    midi_state_t state;
    midi_state_defaults(&state);

    // Split off: full 36-note sequence, all notes use first/left channel.
    state.channel = 5;
    state.split_second_channel = 9;
    assert(midi_slot_for_cell(2, 0) == 0);
    assert(midi_slot_for_cell(1, 0) == 12);
    assert(midi_slot_for_cell(0, 0) == 24);
    assert(midi_slot_for_cell(0, 11) == 35);
    for (uint8_t row = 0; row < MIDI_NOTE_ROWS; row++) {
        for (uint8_t col = 0; col < MIDI_NOTE_COLS; col++) {
            assert(midi_channel_for_cell(&state, row, col) == 5);
        }
    }
    state.split_half = 0;
    assert(midi_edit_channel(&state) == 5);
    state.split_half = 1;
    assert(midi_edit_channel(&state) == 9);

    // Split on: each physical half is the same 18-note sequence.
    // Left half cols 0..5, right half cols 6..11; both use local slots 0..17.
    state.split_enabled = 1;
    state.channel = 2;
    state.split_second_channel = 9;
    for (uint8_t row = 0; row < MIDI_NOTE_ROWS; row++) {
        for (uint8_t lcol = 0; lcol < MIDI_HALF_COLS; lcol++) {
            const uint8_t slot = midi_slot_for_cell_mode(row, lcol, true);
            assert(slot < MIDI_HALF_SLOTS);
            assert(midi_slot_for_cell_mode(row, lcol + MIDI_HALF_COLS, true) == slot);
            assert(midi_channel_for_cell(&state, row, lcol) == 2);
            assert(midi_channel_for_cell(&state, row, lcol + MIDI_HALF_COLS) == 9);
        }
    }
    assert(MIDI_HALF_COLS == 6);
    assert(MIDI_HALF_SLOTS == 18);
    assert(midi_slot_for_cell_mode(2, 0, true) == 0);
    assert(midi_slot_for_cell_mode(2, 5, true) == 5);
    assert(midi_slot_for_cell_mode(1, 0, true) == 6);
    assert(midi_slot_for_cell_mode(1, 5, true) == 11);
    assert(midi_slot_for_cell_mode(0, 0, true) == 12);
    assert(midi_slot_for_cell_mode(0, 5, true) == 17);
    assert(midi_slot_for_cell_mode(0, 12, true) == 0xFF);

    // Default Chromatic, base octave 4, split sequence = 18 notes C3..F4 on each half.
    uint8_t note = 0;
    bool is_root = false;
    assert(midi_middle_root_slot(0, true) == 12); // C4 at local slot 12, on both halves
    assert(midi_note_for_slot(&state, 0, &note, &is_root) && note == 48);     // C3
    assert(midi_note_for_slot(&state, 12, &note, &is_root) && note == 60 && is_root); // C4
    assert(midi_note_for_slot(&state, 17, &note, NULL) && note == 65); // F4
    assert(!midi_note_for_slot(&state, 18, &note, NULL)); // only 18 slots in split mode

    // Major, base octave 4, split sequence = 18 notes C3..F5 on each half.
    state.scale_idx = 1;
    assert(midi_middle_root_slot(1, true) == 7); // C4 at local slot 7, on both halves
    assert(midi_note_for_slot(&state, 0, &note, NULL) && note == 48);  // C3
    assert(midi_note_for_slot(&state, 7, &note, NULL) && note == 60);  // C4
    assert(midi_note_for_slot(&state, 17, &note, NULL) && note == 77); // F5

    // Every key in the right half plays the same note as the matching left key,
    // on the second half channel; all other settings are shared.
    for (uint8_t row = 0; row < MIDI_NOTE_ROWS; row++) {
        for (uint8_t lcol = 0; lcol < MIDI_HALF_COLS; lcol++) {
            uint8_t left_note = 0;
            uint8_t right_note = 0;
            assert(midi_note_for_slot(&state, midi_slot_for_cell_mode(row, lcol, true), &left_note, NULL));
            assert(midi_note_for_slot(&state, midi_slot_for_cell_mode(row, lcol + MIDI_HALF_COLS, true), &right_note, NULL));
            assert(left_note == right_note);
        }
    }

    // HALF off edits first/left channel; HALF on edits second/right channel.
    state.split_half = 0;
    assert(midi_edit_channel(&state) == 2);
    state.split_half = 1;
    assert(midi_edit_channel(&state) == 9);
    state.split_enabled = 0;
    assert(midi_edit_channel(&state) == 9); // still selects second half target
    state.split_half = 0;
    assert(midi_edit_channel(&state) == 2); // and first half target
}

static void test_field_validation(void) {
    assert(midi_state_fields_valid(0, 0, 0, 0, 64));
    assert(midi_state_fields_valid(0, 0, 0, -1, 8));
    assert(midi_state_fields_valid(11, 11, 15, 8, 96));
    assert(!midi_state_fields_valid(12, 0, 0, 4, 64));
    assert(!midi_state_fields_valid(0, 12, 0, 4, 64));
    assert(!midi_state_fields_valid(0, 0, 16, 4, 64));
    assert(!midi_state_fields_valid(0, 0, 0, 9, 64));
    assert(!midi_state_fields_valid(0, 0, 0, -2, 64));
    assert(!midi_state_fields_valid(0, 0, 0, 4, 65));   // odd velocity not selectable
    assert(!midi_state_fields_valid(0, 0, 0, 4, 100));  // even but not in the option list
    assert(!midi_state_fields_valid(0, 0, 0, 4, 128));  // removed option

    assert(midi_split_fields_valid(0, 1, 0));
    assert(midi_split_fields_valid(1, 15, 1)); // same channel allowed; each half is configurable
    assert(!midi_split_fields_valid(2, 1, 0));
    assert(!midi_split_fields_valid(0, 16, 0));
    assert(!midi_split_fields_valid(0, 1, 2));
}

int main(void) {
    test_defaults_and_scales();
    test_chromatic_grid();
    test_c_major_grid();
    test_root_shift_and_clamping();
    test_all_scales_continuity();
    test_velocity();
    test_split_mode();
    test_field_validation();
    puts("midi_engine: all tests passed");
    return 0;
}
