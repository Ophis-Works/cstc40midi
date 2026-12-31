// Copyright 2026 dixie
// SPDX-License-Identifier: GPL-2.0-or-later

#include "midi_persist.h"

#include <stddef.h>
#include <stdint.h>
#include "eeconfig.h"

#define MIDI_PERSIST_MAGIC 0x4D494449UL // "MIDI"
#define MIDI_PERSIST_VERSION 6          // v6: split toggle, second half channel, HALF edit target

typedef struct {
    uint32_t magic;
    uint8_t  version;
    uint8_t  root_pc;
    uint8_t  scale_idx;
    uint8_t  channel;          // first half channel, used by all notes when split off
    int8_t   base_octave;      // -1..8
    uint8_t  base_velocity;    // selectable even velocity 8..96
    uint8_t  split_enabled;    // 0/1
    uint8_t  split_second_channel; // 0..15 second half channel
    uint8_t  split_half;       // 0 = edit first half, 1 = edit second half
    uint8_t  crc;
} midi_persist_record_t;

_Static_assert(sizeof(midi_persist_record_t) <= EECONFIG_USER_DATA_SIZE, "midi_persist_record_t must fit the EEPROM user datablock");

static uint8_t crc8(const uint8_t *data, size_t length) {
    uint8_t crc = 0;
    for (size_t i = 0; i < length; i++) {
        crc ^= data[i];
        for (uint8_t bit = 0; bit < 8; bit++) {
            crc = (crc & 0x80) ? (uint8_t)((crc << 1) ^ 0x07) : (uint8_t)(crc << 1);
        }
    }
    return crc;
}

void midi_persist_load(midi_state_t *state) {
    midi_state_defaults(state);

    if (!eeconfig_is_user_datablock_valid()) {
        return;
    }

    midi_persist_record_t record;
    eeconfig_read_user_datablock(&record, 0, sizeof(record));

    if (record.magic != MIDI_PERSIST_MAGIC || record.version != MIDI_PERSIST_VERSION) {
        return;
    }

    const uint8_t expected_crc = crc8((const uint8_t *)&record, offsetof(midi_persist_record_t, crc));
    if (record.crc != expected_crc) {
        return;
    }

    if (!midi_state_fields_valid(record.root_pc, record.scale_idx, record.channel, record.base_octave, record.base_velocity) ||
        !midi_split_fields_valid(record.split_enabled, record.split_second_channel, record.split_half)) {
        return;
    }

    state->root_pc             = record.root_pc;
    state->scale_idx           = record.scale_idx;
    state->channel             = record.channel;
    state->base_octave         = record.base_octave;
    state->base_velocity       = record.base_velocity;
    state->split_enabled       = record.split_enabled;
    state->split_second_channel = record.split_second_channel;
    state->split_half          = record.split_half;
}

void midi_persist_save(const midi_state_t *state) {
    midi_persist_record_t record = {0};
    record.magic               = MIDI_PERSIST_MAGIC;
    record.version             = MIDI_PERSIST_VERSION;
    record.root_pc             = state->root_pc;
    record.scale_idx           = state->scale_idx;
    record.channel             = state->channel;
    record.base_octave         = state->base_octave;
    record.base_velocity       = state->base_velocity;
    record.split_enabled       = state->split_enabled;
    record.split_second_channel = state->split_second_channel;
    record.split_half          = state->split_half;
    record.crc                 = crc8((const uint8_t *)&record, offsetof(midi_persist_record_t, crc));

    eeconfig_update_user_datablock(&record, 0, sizeof(record));
}
