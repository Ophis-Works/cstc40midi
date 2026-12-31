// Copyright 2026 dixie
// SPDX-License-Identifier: GPL-2.0-or-later

#include QMK_KEYBOARD_H

#include "midi.h"
#include "midi_engine.h"
#include "midi_persist.h"

extern MidiDevice midi_device;

// ---------------------------------------------------------------------------
// Custom keycodes (only sentinels; layout/position logic lives in this file)
// ---------------------------------------------------------------------------

enum custom_keycodes {
    MIDI_NOTE = QK_KB_0, // note cell on the play layer (position decides slot)
    CFG_KEY,             // config-layer cell (position + page decides option)
    MODE_KEY,            // 2u spacebar on every layer
    VEL_16_KEY,
    VEL_32_KEY,
    VEL_96_KEY,
    VEL_127_KEY,
    SOST_KEY,
    SUS_KEY,
    MOD_KEY,
    PB_DOWN_KEY,
    PB_UP_KEY,
    SOFT_KEY,
};

// ---------------------------------------------------------------------------
// Logical pages (kept in sync with QMK layers for keymap resolution)
// ---------------------------------------------------------------------------

enum {
    _PLAY = 0,
    _CFG_PITCH,
    _CFG_MIDI,
};

typedef enum {
    UI_PLAY = 0,
    UI_PITCH,
    UI_MIDI,
} ui_mode_t;

static ui_mode_t ui_mode = UI_PLAY;
static bool mode_down = false;
static bool mode_from_play = false;
static bool mode_modified = false;

// Physical key positions (from LAYOUT_planck_mit / keyboard.json)
// Bottom row singles: [3,0] [3,1] [3,2] [3,3] [3,4] [3,5]=2u space [3,7]..[3,11]
#define MODE_ROW 3
#define MODE_COL 5
#define BOTTOM_ROW 3

// ---------------------------------------------------------------------------
// Runtime state
// ---------------------------------------------------------------------------

static midi_state_t state;

static bool state_dirty = false;
static uint16_t state_dirty_timer = 0;

typedef struct {
    bool active;
    uint8_t note;
    uint8_t channel;
} held_note_t;

static held_note_t held_notes[MATRIX_ROWS][MATRIX_COLS];
static uint8_t note_refs[16][128];

typedef struct {
    uint8_t row;
    uint8_t col;
    uint8_t modifier; // MIDI_VEL_MOD_V16 / V32 / V96 / V127
} vel_entry_t;

static vel_entry_t vel_stack[8];
static uint8_t vel_count = 0;

static bool sus_on = false;
static bool sost_on = false;
static bool soft_on = false;
static bool mod_held = false;
static bool pb_down = false;
static bool pb_up = false;

static uint8_t mod_current = 0;   // 0..127 on state.channel
static int16_t bend_current = 0;  // -8192..8191, 0 = center
static uint16_t ctrl_timer = 0;

static bool rst_held = false;
static bool rst_triggered = false;
static uint8_t rst_row = 0xFF;
static uint8_t rst_col = 0xFF;
static uint16_t rst_timer = 0;
static bool rst_flash_active = false;
static uint16_t rst_flash_timer = 0;

#define RST_HOLD_MS 1000
#define RST_FLASH_MS 300
#define STATE_SAVE_DEBOUNCE_MS 500
#define CTRL_TICK_MS 5
#define MOD_STEP_PER_TICK 3     // ~210 ms 0..127
#define BEND_STEP_PER_TICK 250  // ~165 ms 0..8191

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

static uint8_t scale_u8(uint8_t value, uint8_t numerator, uint8_t denominator) {
    return (uint8_t)(((uint16_t)value * numerator) / denominator);
}

static uint8_t add_clamped_u8(uint8_t value, uint8_t extra) {
    const uint16_t sum = (uint16_t)value + extra;
    return sum > 255 ? 255 : (uint8_t)sum;
}

static void send_note_on(uint8_t ch, uint8_t note, uint8_t vel) {
    if (vel == 0) {
        vel = 1; // MIDI note-on velocity 0 means note-off; never send it as note-on.
    }
    midi_send_noteon(&midi_device, ch, note, vel);
}

static void send_note_off(uint8_t ch, uint8_t note) {
    midi_send_noteoff(&midi_device, ch, note, 0);
}

static void send_cc(uint8_t ch, uint8_t cc, uint8_t value) {
    midi_send_cc(&midi_device, ch, cc, value);
}

static void send_bend(uint8_t ch, int16_t value) {
    if (value > 8191) {
        value = 8191;
    } else if (value < -8192) {
        value = -8192;
    }
    midi_send_pitchbend(&midi_device, ch, value);
}

static void mark_state_dirty(void) {
    state_dirty = true;
    state_dirty_timer = timer_read();
}

static void set_ui_mode(ui_mode_t mode) {
    if (ui_mode == mode) {
        return;
    }
    ui_mode = mode;
    switch (mode) {
        case UI_PLAY:
            layer_move(_PLAY);
            break;
        case UI_PITCH:
            layer_move(_CFG_PITCH);
            break;
        case UI_MIDI:
            layer_move(_CFG_MIDI);
            break;
    }
}

static uint8_t current_velocity(void) {
    // Newest valid held modifier wins. A modifier whose computed velocity is out
    // of MIDI range (1..127) is off and skipped; otherwise use base velocity.
    for (int i = (int)vel_count - 1; i >= 0; i--) {
        uint8_t velocity = 0;
        if (midi_modifier_velocity(state.base_velocity, vel_stack[i].modifier, &velocity)) {
            return velocity;
        }
    }
    return midi_base_velocity_to_wire(state.base_velocity);
}

static bool velocity_key_held(uint8_t row, uint8_t col) {
    for (uint8_t i = 0; i < vel_count; i++) {
        if (vel_stack[i].row == row && vel_stack[i].col == col) {
            return true;
        }
    }
    return false;
}

static void velocity_key_down(uint8_t row, uint8_t col, uint8_t modifier) {
    if (velocity_key_held(row, col) || vel_count >= (uint8_t)(sizeof(vel_stack) / sizeof(vel_stack[0]))) {
        return;
    }
    vel_stack[vel_count].row      = row;
    vel_stack[vel_count].col      = col;
    vel_stack[vel_count].modifier = modifier;
    vel_count++;
}

static void velocity_key_up(uint8_t row, uint8_t col) {
    for (uint8_t i = 0; i < vel_count; i++) {
        if (vel_stack[i].row == row && vel_stack[i].col == col) {
            for (uint8_t j = i + 1; j < vel_count; j++) {
                vel_stack[j - 1] = vel_stack[j];
            }
            vel_count--;
            return;
        }
    }
}

// ---------------------------------------------------------------------------
// MIDI note handling
// ---------------------------------------------------------------------------

static void note_key_down(uint8_t row, uint8_t col) {
    if (row >= MIDI_NOTE_ROWS || col >= MIDI_NOTE_COLS) {
        return;
    }
    if (held_notes[row][col].active) {
        return;
    }

    const uint8_t slot = midi_slot_for_cell_mode(row, col, state.split_enabled != 0);
    uint8_t note = 0;
    if (!midi_note_for_slot(&state, slot, &note, NULL)) {
        return; // outside 0..127; key stays unlit and silent
    }

    const uint8_t ch  = midi_channel_for_cell(&state, row, col);
    const uint8_t vel = current_velocity(); // already 7-bit MIDI velocity 1..127
    if (note_refs[ch][note] == 0) {
        send_note_on(ch, note, vel);
    }
    if (note_refs[ch][note] < 255) {
        note_refs[ch][note]++;
    }
    held_notes[row][col].active  = true;
    held_notes[row][col].note    = note;
    held_notes[row][col].channel = ch;
}

static void note_key_up(uint8_t row, uint8_t col) {
    if (!held_notes[row][col].active) {
        return;
    }
    const uint8_t note = held_notes[row][col].note;
    const uint8_t ch   = held_notes[row][col].channel;
    if (note_refs[ch][note] > 0) {
        note_refs[ch][note]--;
        if (note_refs[ch][note] == 0) {
            send_note_off(ch, note);
        }
    }
    held_notes[row][col].active = false;
}

// ---------------------------------------------------------------------------
// Continuous controllers / pedals
// ---------------------------------------------------------------------------

static bool channel_active_in(const midi_state_t *s, uint8_t ch) {
    if (!s->split_enabled) {
        return s->channel == ch;
    }
    return s->channel == ch || s->split_second_channel == ch;
}

static void send_cc_active(uint8_t cc, uint8_t value) {
    send_cc(state.channel, cc, value);
    if (state.split_enabled && state.split_second_channel != state.channel) {
        send_cc(state.split_second_channel, cc, value);
    }
}

static void send_bend_active(int16_t value) {
    send_bend(state.channel, value);
    if (state.split_enabled && state.split_second_channel != state.channel) {
        send_bend(state.split_second_channel, value);
    }
}

static void apply_channel_change(const midi_state_t *old) {
    for (uint8_t ch = 0; ch < 16; ch++) {
        const bool was = channel_active_in(old, ch);
        const bool now = channel_active_in(&state, ch);
        if (was && !now) {
            if (sus_on) send_cc(ch, 64, 0);
            if (sost_on) send_cc(ch, 66, 0);
            if (soft_on) send_cc(ch, 67, 0);
            send_cc(ch, 1, 0);
            send_bend(ch, 0);
        } else if (!was && now) {
            if (sus_on) send_cc(ch, 64, 127);
            if (sost_on) send_cc(ch, 66, 127);
            if (soft_on) send_cc(ch, 67, 127);
            if (mod_current != 0) send_cc(ch, 1, mod_current);
            if (bend_current != 0) send_bend(ch, bend_current);
        }
    }
}

static void pedal_down(bool *on, uint8_t cc) {
    *on = true;
    send_cc_active(cc, 127);
}

static void pedal_up(bool *on, uint8_t cc) {
    if (*on) {
        send_cc_active(cc, 0);
        *on = false;
    }
}

static void set_first_channel(uint8_t new_channel) {
    if (new_channel > CSTC_MIDI_CHANNEL_MAX || new_channel == state.channel) {
        return;
    }
    const midi_state_t old = state;
    state.channel = new_channel;
    apply_channel_change(&old);
    mark_state_dirty();
}

static void set_second_channel(uint8_t new_channel) {
    if (new_channel > CSTC_MIDI_CHANNEL_MAX || new_channel == state.split_second_channel) {
        return;
    }
    const midi_state_t old = state;
    state.split_second_channel = new_channel;
    apply_channel_change(&old);
    mark_state_dirty();
}

static void panic_all(void) {
    for (uint8_t ch = 0; ch < 16; ch++) {
        send_cc(ch, 120, 0); // All Sound Off
        send_cc(ch, 121, 0); // Reset All Controllers
        send_cc(ch, 123, 0); // All Notes Off
        send_cc(ch, 64, 0);
        send_cc(ch, 66, 0);
        send_cc(ch, 67, 0);
        send_cc(ch, 1, 0);
        send_bend(ch, 0);
    }
    for (uint8_t r = 0; r < MATRIX_ROWS; r++) {
        for (uint8_t c = 0; c < MATRIX_COLS; c++) {
            held_notes[r][c].active = false;
        }
    }
    for (uint8_t ch = 0; ch < 16; ch++) {
        for (uint16_t note = 0; note < 128; note++) {
            note_refs[ch][note] = 0;
        }
    }
    vel_count    = 0;
    sus_on       = false;
    sost_on      = false;
    soft_on      = false;
    mod_held     = false;
    pb_down      = false;
    pb_up        = false;
    mod_current  = 0;
    bend_current = 0;
}

static void do_reset(void) {
    panic_all();
    midi_state_defaults(&state);
    state_dirty = false;
    midi_persist_save(&state);
    rst_flash_active = true;
    rst_flash_timer  = timer_read();
}

// ---------------------------------------------------------------------------
// Config selection
// ---------------------------------------------------------------------------

static void select_root(uint8_t pc) {
    if (pc < 12 && pc != state.root_pc) {
        state.root_pc = pc;
        mark_state_dirty();
    }
}

static void select_scale(uint8_t idx) {
    if (idx < MIDI_SCALE_COUNT && idx != state.scale_idx) {
        state.scale_idx = idx;
        mark_state_dirty();
    }
}

static void select_octave(int8_t octave) {
    if (octave >= MIDI_BASE_OCTAVE_MIN && octave <= MIDI_BASE_OCTAVE_MAX && octave != state.base_octave) {
        state.base_octave = octave;
        mark_state_dirty();
    }
}

static void select_base_velocity(uint8_t velocity) {
    if (midi_base_velocity_valid(velocity) && velocity != state.base_velocity) {
        state.base_velocity = velocity;
        mark_state_dirty();
    }
}

static void select_channel(uint8_t channel) {
    // HALF selects the channel target: off = first half, on = second half.
    if (state.split_half) {
        set_second_channel(channel);
    } else {
        set_first_channel(channel);
    }
}

static void toggle_split(void) {
    const midi_state_t old = state;
    state.split_enabled = state.split_enabled ? 0 : 1;
    apply_channel_change(&old);
    mark_state_dirty();
}

static void toggle_split_half(void) {
    state.split_half = state.split_half ? 0 : 1;
    mark_state_dirty();
}

static void rst_key_down(uint8_t row, uint8_t col) {
    if (!rst_held) {
        rst_held      = true;
        rst_triggered = false;
        rst_row       = row;
        rst_col       = col;
        rst_timer     = timer_read();
    }
}

static void rst_key_up(uint8_t row, uint8_t col) {
    if (rst_held && rst_row == row && rst_col == col) {
        rst_held      = false;
        rst_triggered = false;
    }
}

// ---------------------------------------------------------------------------
// Bottom row / mode keys
// ---------------------------------------------------------------------------

static void bottom_key_down(uint8_t col) {
    switch (col) {
        case 0:
            velocity_key_down(BOTTOM_ROW, col, MIDI_VEL_MOD_V16);
            break;
        case 1:
            velocity_key_down(BOTTOM_ROW, col, MIDI_VEL_MOD_V32);
            break;
        case 2:
            velocity_key_down(BOTTOM_ROW, col, MIDI_VEL_MOD_V96);
            break;
        case 3:
            velocity_key_down(BOTTOM_ROW, col, MIDI_VEL_MOD_V127);
            break;
        case 4:
            pedal_down(&sost_on, 66); // sostenuto
            break;
        case 7:
            pedal_down(&sus_on, 64);
            break;
        case 8:
            mod_held = true;
            break;
        case 9:
            pb_down = true;
            break;
        case 10:
            pb_up = true;
            break;
        case 11:
            pedal_down(&soft_on, 67);
            break;
        default:
            break;
    }
}

static void bottom_key_up(uint8_t col) {
    switch (col) {
        case 0:
        case 1:
        case 2:
        case 3:
            velocity_key_up(BOTTOM_ROW, col);
            break;
        case 4:
            pedal_up(&sost_on, 66);
            break;
        case 7:
            pedal_up(&sus_on, 64);
            break;
        case 8:
            mod_held = false;
            break;
        case 9:
            pb_down = false;
            break;
        case 10:
            pb_up = false;
            break;
        case 11:
            pedal_up(&soft_on, 67);
            break;
        default:
            break;
    }
}

static void mode_key_down(void) {
    mode_down = true;
    if (ui_mode == UI_PLAY) {
        mode_from_play = true;
        mode_modified  = false;
        set_ui_mode(UI_PITCH); // show Pitch config immediately so hold works
    } else {
        mode_from_play = false;
        mode_modified  = false;
    }
}

static void mode_key_up(void) {
    mode_down = false;
    if (mode_from_play) {
        if (mode_modified) {
            set_ui_mode(UI_PLAY); // held from Play, used a config key: momentary
        }
        // else: tap from Play => stay in Pitch config (locked)
    } else {
        if (ui_mode == UI_PITCH) {
            set_ui_mode(UI_MIDI);
        } else if (ui_mode == UI_MIDI) {
            set_ui_mode(UI_PLAY);
        }
    }
    mode_from_play = false;
    mode_modified  = false;
}

// ---------------------------------------------------------------------------
// Config page handling
// ---------------------------------------------------------------------------

static void pitch_page_down(uint8_t row, uint8_t col) {
    switch (row) {
        case 0:
            select_root(col);
            break;
        case 1:
            select_scale(col);
            break;
        case 2:
            // 10 options in cols 0..9: base octave -1..8 (octave of middle root).
            if (col <= 9) {
                select_octave((int8_t)col - 1);
            }
            break;
        default:
            break;
    }
}

static void midi_page_down(uint8_t row, uint8_t col) {
    switch (row) {
        case 0:
            select_channel(col); // channels 1..12 => 0..11
            break;
        case 1:
            if (col <= 3) {
                select_channel((uint8_t)(12 + col)); // channels 13..16 => 12..15
            }
            break;
        case 2: {
            // cols 0..7: selectable even base velocities 8,16,24,32,48,64,96,128.
            uint8_t velocity = 0;
            if (midi_base_velocity_option(col, &velocity)) {
                select_base_velocity(velocity);
            }
            break;
        }
        default:
            break;
    }
}

// ---------------------------------------------------------------------------
// QMK hooks
// ---------------------------------------------------------------------------

bool process_record_user(uint16_t keycode, keyrecord_t *record) {
    (void)keycode;

    const uint8_t row = record->event.key.row;
    const uint8_t col = record->event.key.col;

    if (!record->event.pressed) {
        if (row == MODE_ROW && col == MODE_COL) {
            mode_key_up();
        } else {
            if (rst_held && rst_row == row && rst_col == col) {
                rst_key_up(row, col);
            }
            if (held_notes[row][col].active) {
                note_key_up(row, col);
            } else if (velocity_key_held(row, col)) {
                velocity_key_up(row, col);
            } else if (row == BOTTOM_ROW) {
                bottom_key_up(col);
            }
        }
        return false;
    }

    // Press
    if (mode_down && mode_from_play && !(row == MODE_ROW && col == MODE_COL)) {
        mode_modified = true;
    }

    if (row == MODE_ROW && col == MODE_COL) {
        mode_key_down();
        return false;
    }

    if (ui_mode == UI_PLAY) {
        if (row < MIDI_NOTE_ROWS) {
            note_key_down(row, col);
        } else if (row == BOTTOM_ROW) {
            bottom_key_down(col);
        }
        return false;
    }

    if (ui_mode == UI_PITCH || ui_mode == UI_MIDI) {
        if (row == BOTTOM_ROW) {
            if (ui_mode == UI_MIDI && col == 0) {
                toggle_split();
            } else if (ui_mode == UI_MIDI && col == 1) {
                toggle_split_half();
            } else if (col == 10) {
                // RST and PANIC are always the two bottom-right keys on config screens.
                rst_key_down(row, col);
            } else if (col == 11) {
                panic_all();
            }
            return false;
        }
    }

    if (ui_mode == UI_PITCH) {
        pitch_page_down(row, col);
    } else if (ui_mode == UI_MIDI) {
        midi_page_down(row, col);
    }
    return false;
}

void housekeeping_task_user(void) {
    // RST hold-to-reset (1 s) on either config page.
    if (rst_held && !rst_triggered && timer_elapsed(rst_timer) >= RST_HOLD_MS) {
        rst_triggered = true;
        do_reset();
    }

    // Mod / pitch-bend ramps on a fixed tick.
    if (timer_elapsed(ctrl_timer) >= CTRL_TICK_MS) {
        ctrl_timer = timer_read();

        const uint8_t mod_target = mod_held ? 127 : 0;
        if (mod_current != mod_target) {
            if (mod_current < mod_target) {
                const uint8_t remaining = (uint8_t)(mod_target - mod_current);
                mod_current = (uint8_t)(mod_current + (remaining < MOD_STEP_PER_TICK ? remaining : MOD_STEP_PER_TICK));
            } else {
                const uint8_t remaining = (uint8_t)(mod_current - mod_target);
                mod_current = (uint8_t)(mod_current - (remaining < MOD_STEP_PER_TICK ? remaining : MOD_STEP_PER_TICK));
            }
            send_cc_active(1, mod_current);
        }

        int16_t bend_target = 0;
        if (pb_up && !pb_down) {
            bend_target = 8191;
        } else if (pb_down && !pb_up) {
            bend_target = -8192;
        }
        if (bend_current != bend_target) {
            if (bend_current < bend_target) {
                const int16_t remaining = (int16_t)(bend_target - bend_current);
                bend_current = (int16_t)(bend_current + (remaining < BEND_STEP_PER_TICK ? remaining : BEND_STEP_PER_TICK));
            } else {
                const int16_t remaining = (int16_t)(bend_current - bend_target);
                bend_current = (int16_t)(bend_current - (remaining < BEND_STEP_PER_TICK ? remaining : BEND_STEP_PER_TICK));
            }
            send_bend_active(bend_current);
        }
    }

    // Debounced EEPROM persistence.
    if (state_dirty && timer_elapsed(state_dirty_timer) >= STATE_SAVE_DEBOUNCE_MS) {
        state_dirty = false;
        midi_persist_save(&state);
    }
}

void keyboard_post_init_user(void) {
    midi_persist_load(&state);

    ui_mode      = UI_PLAY;
    mode_down    = false;
    vel_count    = 0;
    sus_on       = false;
    sost_on      = false;
    soft_on      = false;
    mod_held     = false;
    pb_down      = false;
    pb_up        = false;
    mod_current  = 0;
    bend_current = 0;
    ctrl_timer   = timer_read();
    state_dirty  = false;

    layer_move(_PLAY);
    rgb_matrix_mode_noeeprom(RGB_MATRIX_SOLID_COLOR);
    rgb_matrix_enable_noeeprom();
    rgb_matrix_sethsv_noeeprom(0, 0, 0); // base effect stays black; indicators paint every LED
}

// ---------------------------------------------------------------------------
// RGB indicators
// ---------------------------------------------------------------------------

typedef struct {
    uint8_t r;
    uint8_t g;
    uint8_t b;
} rgb8_t;

// Play layer: cool notes, warm/other function keys. No white anywhere.
// Color rules:
// - non-root notes: lowest brightness; other roots and base-octave root: distinct colors.
// - function keys: distinct colors from immediate neighbors.
// - config screens: unselected options are lowest brightness; selected options are white.
static const rgb8_t COL_NOTE        = {32, 0, 52};     // non-root note: lowest brightness, dim violet
static const rgb8_t COL_ROOT        = {0, 125, 255};   // other root: blue
static const rgb8_t COL_BASE_ROOT   = {0, 215, 75};    // base-octave root (middle root): green
static const rgb8_t COL_VEL_16      = {255, 0, 32};    // vA: red
static const rgb8_t COL_VEL_32      = {255, 235, 0};   // vB: yellow
static const rgb8_t COL_VEL_96      = {235, 0, 180};   // vC: magenta
static const rgb8_t COL_VEL_127     = {255, 145, 0};   // vD: orange
static const rgb8_t COL_SOST        = {160, 0, 255};   // SOST: purple
static const rgb8_t COL_SUS         = {255, 110, 190}; // SUS: pink
static const rgb8_t COL_MOD         = {190, 255, 0};   // MOD: lime
static const rgb8_t COL_SOFT        = {255, 0, 140};   // SOFT: rose
static const rgb8_t COL_PB_MINUS    = {115, 0, 255};   // PB-: deep violet
static const rgb8_t COL_PB_PLUS     = {255, 210, 0};   // PB+: gold
static const rgb8_t COL_MODE        = {0, 225, 255};   // MODE: cyan
static const rgb8_t COL_PANIC       = {220, 0, 0};     // PANIC: red
static const rgb8_t COL_RST         = {255, 150, 0};   // RST: orange

// Config categories: unselected = lowest brightness dim colors; selected = white.
static const rgb8_t COL_SELECTED    = {255, 255, 255};
static const rgb8_t COL_CAT_ROOT     = {0, 24, 64};    // unselected root
static const rgb8_t COL_CAT_SCALE    = {0, 48, 20};    // unselected scale
static const rgb8_t COL_CAT_OCTAVE   = {40, 16, 64};   // unselected base octave
static const rgb8_t COL_CAT_CHANNEL  = {56, 0, 56};    // unselected channel
static const rgb8_t COL_CAT_VELOCITY = {0, 48, 48};    // unselected base velocity
static const rgb8_t COL_SPLIT        = {48, 40, 0};    // SPLIT off (on = white)
static const rgb8_t COL_HALF_FIRST   = {255, 225, 0};  // HALF target: first half (yellow)
static const rgb8_t COL_HALF_SECOND  = {0, 225, 120};  // HALF target: second half (green)

static const rgb8_t COL_OFF         = {0, 0, 0};

static rgb8_t brighten_color(rgb8_t color) {
    color.r = add_clamped_u8(color.r, scale_u8(color.r, 2, 5));
    color.g = add_clamped_u8(color.g, scale_u8(color.g, 2, 5));
    color.b = add_clamped_u8(color.b, scale_u8(color.b, 2, 5));
    return color;
}

static rgb8_t select_option(rgb8_t dim_category, bool selected) {
    return selected ? COL_SELECTED : dim_category;
}

static rgb8_t velocity_key_led(uint8_t modifier, rgb8_t color) {
    uint8_t velocity = 0;
    if (!midi_modifier_velocity(state.base_velocity, modifier, &velocity)) {
        return COL_OFF; // computed velocity outside MIDI 1..127: key off
    }
    return color;
}

static rgb8_t config_action_color(uint8_t col) {
    if (col == MODE_COL) {
        return COL_MODE;
    }
    if (col == 10) {
        return COL_RST;
    }
    if (col == 11) {
        return COL_PANIC;
    }
    return COL_OFF;
}

static rgb8_t play_led_color(uint8_t row, uint8_t col) {
    if (row < MIDI_NOTE_ROWS) {
        const uint8_t slot = midi_slot_for_cell_mode(row, col, state.split_enabled != 0);
        uint8_t note = 0;
        bool is_root = false;
        if (!midi_note_for_slot(&state, slot, &note, &is_root)) {
            return COL_OFF;
        }
        if (slot == midi_middle_root_slot(state.scale_idx, state.split_enabled != 0)) {
            return COL_BASE_ROOT; // the root in the configured base octave
        }
        return is_root ? COL_ROOT : COL_NOTE;
    }
    if (row != BOTTOM_ROW) {
        return COL_OFF;
    }
    switch (col) {
        case 0:
            return velocity_key_led(MIDI_VEL_MOD_V16, COL_VEL_16);
        case 1:
            return velocity_key_led(MIDI_VEL_MOD_V32, COL_VEL_32);
        case 2:
            return velocity_key_led(MIDI_VEL_MOD_V96, COL_VEL_96);
        case 3:
            return velocity_key_led(MIDI_VEL_MOD_V127, COL_VEL_127);
        case 4:
            return COL_SOST;
        case MODE_COL:
            return COL_MODE;
        case 7:
            return COL_SUS;
        case 8:
            return COL_MOD;
        case 9:
            return COL_PB_MINUS;
        case 10:
            return COL_PB_PLUS;
        case 11:
            return COL_SOFT;
        default:
            return COL_OFF;
    }
}

static rgb8_t config_pitch_color(uint8_t row, uint8_t col) {
    if (row == 0) {
        return select_option(COL_CAT_ROOT, col == state.root_pc);
    }
    if (row == 1) {
        return select_option(COL_CAT_SCALE, col == state.scale_idx);
    }
    if (row == 2) {
        if (col <= 9) {
            return select_option(COL_CAT_OCTAVE, (int8_t)col - 1 == state.base_octave);
        }
        return COL_OFF;
    }
    if (row == BOTTOM_ROW) {
        return config_action_color(col);
    }
    return COL_OFF;
}

static rgb8_t config_midi_color(uint8_t row, uint8_t col) {
    const uint8_t edit_channel = midi_edit_channel(&state);
    if (row == 0) {
        return select_option(COL_CAT_CHANNEL, col == edit_channel);
    }
    if (row == 1) {
        if (col <= 3) {
            return select_option(COL_CAT_CHANNEL, (uint8_t)(12 + col) == edit_channel);
        }
        return COL_OFF;
    }
    if (row == 2) {
        uint8_t velocity = 0;
        if (midi_base_velocity_option(col, &velocity)) {
            return select_option(COL_CAT_VELOCITY, velocity == state.base_velocity);
        }
        return COL_OFF;
    }
    if (row == BOTTOM_ROW) {
        if (col == 0) {
            return select_option(COL_SPLIT, state.split_enabled != 0);
        }
        if (col == 1) {
            return state.split_half ? COL_HALF_SECOND : COL_HALF_FIRST;
        }
        return config_action_color(col);
    }
    return COL_OFF;
}

bool rgb_matrix_indicators_advanced_user(uint8_t led_min, uint8_t led_max) {
    // Confirmation flash after RST: all LEDs amber for 300 ms.
    const bool flash = rst_flash_active && timer_elapsed(rst_flash_timer) < RST_FLASH_MS;
    if (rst_flash_active && !flash) {
        rst_flash_active = false;
    }

    for (uint8_t row = 0; row < MATRIX_ROWS; row++) {
        for (uint8_t col = 0; col < MATRIX_COLS; col++) {
            const uint8_t index = g_led_config.matrix_co[row][col];
            if (index == NO_LED || index < led_min || index >= led_max) {
                continue;
            }

            rgb8_t color;
            if (flash) {
                color = COL_RST;
            } else if (ui_mode == UI_PLAY) {
                color = play_led_color(row, col);
                // Held function keys brighten; note keys keep fixed note/root colors.
                if (row == BOTTOM_ROW) {
                    const bool held_key = (col <= 3 && velocity_key_held(row, col)) ||
                                          (col == 4 && sost_on) || (col == 7 && sus_on) ||
                                          (col == 8 && mod_held) || (col == 9 && pb_down) ||
                                          (col == 10 && pb_up) || (col == 11 && soft_on);
                    if (held_key) {
                        color = brighten_color(color);
                    }
                }
            } else if (ui_mode == UI_PITCH) {
                color = config_pitch_color(row, col);
            } else {
                color = config_midi_color(row, col);
            }

            rgb_matrix_set_color(index, color.r, color.g, color.b);
        }
    }
    return false;
}

// ---------------------------------------------------------------------------
// Keymap
// ---------------------------------------------------------------------------

const uint16_t PROGMEM keymaps[][MATRIX_ROWS][MATRIX_COLS] = {
    [_PLAY] = LAYOUT_planck_mit(
        MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE,
        MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE,
        MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE, MIDI_NOTE,
        VEL_16_KEY, VEL_32_KEY, VEL_96_KEY, VEL_127_KEY, SOST_KEY, MODE_KEY, SUS_KEY, MOD_KEY, PB_DOWN_KEY, PB_UP_KEY, SOFT_KEY
    ),
    [_CFG_PITCH] = LAYOUT_planck_mit(
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY,
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY,
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY,
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, MODE_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY
    ),
    [_CFG_MIDI] = LAYOUT_planck_mit(
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY,
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY,
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY,
        CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, MODE_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY, CFG_KEY
    ),
};
