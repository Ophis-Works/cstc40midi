# CSTC40 MIDI Keyboard

![CSTC40 main layer example with the Phrygian scale, root C, base octave 4, and base velocity 64: rows 0-2 note keys and row 3 function keys](docs/cstc40-main-phrygian.svg)

Turns a KPRepublic **CSTC40** (47-key 4×12 ortholinear, STM32F402, QMK) into a multi-octave USB MIDI keyboard.

Other QMK ChibiOS keyboards work too: pass `--keyboard <vendor/board>` and `--rev <revision>` to the scripts. The default is still the CSTC40 (`kprepublic/cstc40`, `rev2`). The keymap expects a 47-key 4×12 Planck-MIT-style matrix and RGB matrix, so other boards may need layout, LED, or config tweaks. The web flasher and simulator are CSTC40-only.

**Features**

- 36-note continuous scale run across rows 2→1→0: lowest note at row 2 key 0, highest at row 0 key 11, no repeats. Row 3 = function keys.
- 12 scales: Chromatic, Major, Natural Minor, Harmonic Minor, Dorian, Phrygian, Lydian, Mixolydian, Locrian, Major Pentatonic, Minor Pentatonic, Blues.
- 12 roots; base octave −1…8 = octave of the base-octave root in the middle of the sequence.
- On-keyboard Pitch and MIDI config layers via `MODE`; selected options lit; `RST` (hold 1 s, reset to defaults) and `PANIC` (all notes and controllers off) are the two bottom-right keys on both config layers.
- Base velocity selectable on MIDI config: `8 16 24 32 48 64 96` (default `64`); hold modifiers `vA` / `vB` / `vC` / `vD` compute base/4 (integer division), base/2, min(127, base×1.5), min(127, base×2).
- Split mode: ability to split the keyboard into two halves, physical left columns 0–5 and right columns 6–11, each playing the same 18-note sequence on possibly separate configurable MIDI channels.
- Performance keys: `SUS` sustain (CC64), `SOST` sostenuto (CC66), `SOFT` soft pedal (CC67), `MOD` modulation (CC1), `PB-` / `PB+` pitch bend down/up.
- Per-key RGB state feedback; EEPROM-persisted settings.
- Class-compliant USB MIDI-composite device, MIDI-only: no USB HID keyboard interface, no typing, no keyboard endpoint; host product string `CSTC40 MIDI`. Minimal QMK build (no unused features, no RGB animations, Bootmagic Lite, LTO).
- Browser flasher + Web MIDI simulator; per-revision build/flash scripts.

---

## 1. Quick start

```bash
./scripts/init.sh --rev rev2     # check tools, submodules, local QMK CLI, select keyboard/revision
./scripts/apply.sh               # install firmware/keymap into qmk_firmware
./scripts/compile.sh             # qmk compile
./scripts/verify.sh              # tests + qmk lint + build-option/RGB audits
./scripts/flash.sh               # qmk flash (board in bootloader first)
./scripts/web.sh                 # optional browser flasher/simulator: http://localhost:8080/
```

### Folders

| Path | Contents |
|---|---|
| `firmware/keymap/` | Keymap, `config.h`, `rules.mk`, mapping engine, EEPROM persistence |
| `patches/` | `qmk-midi-only.patch`: removes the QMK HID keyboard interface/endpoint so the device enumerates as MIDI only |
| `scripts/` | `init.sh`, `apply.sh`, `compile.sh`, `verify.sh`, `flash.sh`, `web.sh`, `lib.sh`, `dfu_suffix.py`, `check_usb_midi_only.py` |
| `web/` | Browser flasher + Web MIDI simulator |
| `host_tests/`, `web/tests/` | C engine tests; JS engine/module tests |
| `docs/` | SVG diagrams used in this README |
| `qmk_firmware/` | QMK Firmware submodule (pinned) |

---

## 2. Board revisions

| Rev | Board | LEDs | Bootloader | Output |
|---|---|---|---|---|
| `rev1` | Separate USB daughterboard | IS31FL3733 | `stm32-dfu` | `.bin` |
| `rev2` | Single PCB | IS31FL3733 | `stm32-dfu` | `.bin` |
| `rev3` | FXTwink single PCB | WS2812 (no driver IC) | `tinyuf2` | `.uf2` |

Identify:

- **Visual:** rev1 has a USB daughterboard; rev2/rev3 are single PCB; rev3 uses WS2812 (no IS31FL3733) and is marked FXTwink / rev3.
- **USB (stock/QMK firmware):** `lsusb -d 586a:0040 -v | grep -i bcdDevice` → `1.00` rev1, `2.00` rev2, `3.00` rev3.
- **USB (this MIDI-only firmware):** same `586a:0040` IDs, product string `CSTC40 MIDI`; it exposes only the USB Audio/MIDI function (2 interfaces: Audio Control + MIDI Streaming, bulk endpoints), no HID keyboard interface. `amidi -l` lists it; it does not appear as a keyboard input device.
- **Bootloader:** `lsusb -d 0483:df11` = STM32 DFU (rev1/rev2); a UF2 drive = rev3.
- **rev2 quirk:** if DFU entry fails, hold `R` during boot.

The default target is `kprepublic/cstc40` on `rev2`. Override it for one command with `--keyboard <vendor/board>` and `--rev <revision>` (`--rev 1`, `2`, or `3` also works). `init.sh` and `apply.sh` save the selection in `.cstc40-keyboard` and `.cstc40-rev`; set `QMK_KEYBOARD` or `QMK_REV` (or `$CSTC40_REV`) to override the saved values. `apply.sh` keeps only one revision's `midi` keymap installed per keyboard.

---

## 3. Main / Play layer

![CSTC40 play layer default layout: Chromatic, root C, base octave 4, base velocity 64; 36 notes ascending from row 2 key 0 to row 0 key 11, with the row 3 function keys](docs/cstc40-play-layer.svg)

Default state: Chromatic, root C, base octave 4, base velocity 64. Rows are numbered top to bottom 0–3; columns left to right 0–11.

```
Col:    0     1     2     3     4     5     6     7     8     9    10    11
Row 0: N24   N25   N26   N27   N28   N29   N30   N31   N32   N33  N34   N35   highest row (key 11 = highest note)
Row 1: N12   N13   N14   N15   N16   N17   N18   N19   N20   N21  N22   N23
Row 2: N0    N1    N2    N3    N4    N5    N6    N7    N8    N9   N10   N11   lowest row (key 0 = lowest note)
Row 3: vA   vB   vC   vD  SOST  [     MODE (2u)     ] SUS   MOD   PB-   PB+   SOFT
```

`N0…N35` are the notes in ascending order. Notes run bottom-left to top-right: row 2 → row 1 → row 0, never repeated. Row 3 is the function row; the 2u spacebar is matrix `[3,5]` (cols 5–6).

| Matrix | Key | Function |
|---|---|---|
| `[3,0]` | `vA` | Hold = base velocity / 4 (integer division) |
| `[3,1]` | `vB` | Hold = base velocity / 2 |
| `[3,2]` | `vC` | Hold = min(127, base velocity × 1.5) |
| `[3,3]` | `vD` | Hold = min(127, base velocity × 2) |
| `[3,4]` | `SOST` | Hold = sostenuto, CC66 = 127 → 0 |
| `[3,5]` | `MODE` | Hold = momentary Pitch config; tap = lock / cycle config pages |
| `[3,7]` | `SUS` | Hold = sustain, CC64 = 127 → 0 |
| `[3,8]` | `MOD` | Hold = CC1 ramps 0→127 → 0 (~210 ms) |
| `[3,9]` | `PB-` | Hold = pitch bend down (−8192), release springs to center |
| `[3,10]` | `PB+` | Hold = pitch bend up (+8191), release springs to center |
| `[3,11]` | `SOFT` | Hold = soft pedal, CC67 = 127 → 0 |

Velocity modifiers use the base velocity set on the MIDI config layer; at the default base velocity 64, `vD` clamps 128 to 127. At base 96, `vC` and `vD` both clamp to 127.

### Note mapping

```
N    = notes in scale (popcount of 12-bit mask)
slot = (2 - row) * 12 + col        0 = lowest note (row 2 key 0), 35 = highest (row 0 key 11)

Root slots = 0, N, 2N, ... < 36
Middle root s0 = root slot in the middle of the sequence

root_midi = 12 * (base_octave + 1) + root_pc

For any slot s:
rel          = s - s0
octave_delta = floor(rel / N)
idx          = rel - octave_delta * N
note         = root_midi + 12 * octave_delta + intervals[idx]
```

- `base_octave` is **−1…8, default 4**: the octave of the base-octave root (the root in the middle of the sequence, green), not the lowest key.
- Notes outside MIDI 0–127 are suppressed (unlit). Root/scale/base-octave changes affect new notes only.
- The base-octave root is the root in the middle of the 36-note sequence; every other note follows from it by scale degrees.
- With root C, base octave 4 the base-octave root is C4; Chromatic runs C3…B5 and C major runs C2…C7.
- Roots are the keys where `slot % N == 0`; root columns depend on the scale (not fixed). The base-octave root is green.

### Scales

The 12 selectable scales, in Pitch config row 1 order. Intervals are semitones above the root; `N` is the number of notes per octave and equals the popcount of the scale's 12-bit mask. Scale 0 is the default.

| # | Scale | What it is | Intervals | N |
|---|---|---|---|---|
| 0 | Chromatic | All 12 semitones of the octave | 0,1,2,3,4,5,6,7,8,9,10,11 | 12 |
| 1 | Major | Ionian major scale (W-W-H-W-W-W-H) | 0,2,4,5,7,9,11 | 7 |
| 2 | Natural Minor | Aeolian mode; relative minor of Major | 0,2,3,5,7,8,10 | 7 |
| 3 | Harmonic Minor | Natural minor with a raised 7th | 0,2,3,5,7,8,11 | 7 |
| 4 | Dorian | Minor mode with a raised 6th | 0,2,3,5,7,9,10 | 7 |
| 5 | Phrygian | Minor mode with a lowered 2nd | 0,1,3,5,7,8,10 | 7 |
| 6 | Lydian | Major mode with a raised 4th | 0,2,4,6,7,9,11 | 7 |
| 7 | Mixolydian | Major mode with a lowered 7th | 0,2,4,5,7,9,10 | 7 |
| 8 | Locrian | Mode with lowered 2nd and 5th (diminished tonic) | 0,1,3,5,6,8,10 | 7 |
| 9 | Major Pentatonic | Five notes from Major, omitting the 4th and 7th | 0,2,4,7,9 | 5 |
| 10 | Minor Pentatonic | Five notes from Natural Minor, omitting the 2nd and 6th | 0,3,5,7,10 | 5 |
| 11 | Blues | Minor Pentatonic plus a lowered 5th (blue note) | 0,3,5,6,7,10 | 6 |

Scale examples below use root C and base octave 4: the base-octave root (green) is the root in the middle of the sequence, C4 = 60.

#### C Harmonic Minor

![CSTC40 play layer in C Harmonic Minor, root C, base octave 4: 36 notes from C2 at row 2 key 0 to C7 at row 0 key 11, base-octave root C4 in green at row 1 key 2](docs/cstc40-harmonic-minor.svg)

`N=7`, intervals `0,2,3,5,7,8,11` (C D D# F G G# B). Roots are at slots 0, 7, 14, 21, 28, 35 → row 2 cols 0,7 · row 1 cols 2,9 · row 0 cols 4,11. The base-octave root (green) is the root in the middle of the sequence: C4 at slot 14 (row 1 key 2). Sequence C2…C7: row 2 key 0 = C2, row 0 key 11 = C7.

#### C Major Pentatonic

![CSTC40 play layer in C Major Pentatonic, root C, base octave 4: 36 notes from C1 at row 2 key 0 to C8 at row 0 key 11, base-octave root C4 in green at row 1 key 3](docs/cstc40-major-pentatonic.svg)

`N=5`, intervals `0,2,4,7,9` (C D E G A). Roots are at slots 0, 5, 10, 15, 20, 25, 30, 35 → row 2 cols 0,5,10 · row 1 cols 3,8 · row 0 cols 1,6,11. The base-octave root (green) is the root in the middle of the sequence: C4 at slot 15 (row 1 key 3). Sequence C1…C8: row 2 key 0 = C1 (24), row 0 key 11 = C8 (108).

### Velocity

MIDI output velocity is 7-bit **1–127** for note-on (0 is note-off). Selectable base velocities are always even:

| Base velocity | Where |
|---|---|
| `8 16 24 32 48 64 96` | MIDI config row 2, cols 0–6 |

Default base velocity is `64`.

| Held key | Computed velocity |
|---|---|
| `vA` | base / 4 (integer division) |
| `vB` | base / 2 |
| `vC` | min(127, base × 1.5) |
| `vD` | min(127, base × 2) |
| none | base velocity |

Computed values are clamped to MIDI 0–127, so modifiers are always active. Held modifiers are momentary; the newest held modifier wins, and release falls back to the remaining held modifiers then the base velocity. Velocity is captured at note-on only; note-off velocity is 0 and note-on velocity is never 0.

| Base | `vA` | `vB` | `vC` | `vD` |
|---|---|---|---|---|
| 8 | 2 | 4 | 12 | 16 |
| 16 | 4 | 8 | 24 | 32 |
| 24 | 6 | 12 | 36 | 48 |
| 32 | 8 | 16 | 48 | 64 |
| 48 | 12 | 24 | 72 | 96 |
| 64 | 16 | 32 | 96 | 127 |
| 96 | 24 | 48 | 127 | 127 |

### Performance keys

- `SUS` CC64, `SOST` CC66, `SOFT` CC67: 127 on press, 0 on release, on the channel where pressed.
- `MOD`: CC1 ramps to 127 while held, back to 0 on release.
- `PB-`/`PB+`: 14-bit bend, center 8192; hold ramps to limit, release returns to center.
- Channel change or split toggle: held notes release on their original channel; pedals release on channels leaving the active set and re-assert on new ones; mod/bend neutralize on old channels and carry their current value to new ones.

---

## 4. Config layers

`MODE` (2u spacebar):

- From Play: hold = momentary Pitch config (release returns to Play); tap = lock Pitch config.
- In Pitch config: tap → MIDI config. In MIDI config: tap → Play.
- On both config layers, `RST` and `PANIC` are always the two bottom-right keys (row 3 cols 10 and 11).
- Config keys are silent and affect new notes only; selecting an option keeps you on that page.
- `PANIC`: all 16 channels get CC120, CC121, CC123, CC64/66/67 = 0, CC1 = 0, bend center; clears held-note state.
- `RST` (hold 1 s): sends PANIC, restores the defaults (Chromatic, root C, first/left half channel 1, base octave 4, base velocity 64, split off, second/right half channel 2, HALF off) and saves them to EEPROM. To confirm the reset, all key LEDs flash for 0.3 seconds and then go back to normal.

### Pitch config layer

![CSTC40 Pitch config layer: row 0 roots C to B, row 1 scales, row 2 base octave -1 to 8, row 3 MODE with RST and PANIC at bottom right](docs/cstc40-pitch-config.svg)

Row 0 root C…B · row 1 scale · row 2 cols 0–9 base octave `-1…8` (col 0 = -1, …, col 9 = 8) · row 3: `MODE` on the 2u spacebar, `RST` at col 10, `PANIC` at col 11. Selected options are bright; unselected options dim; dark cells are non-options. Shown: root C, Chromatic, base octave 4.

```
Col:    0    1    2    3    4    5    6    7    8    9   10   11
Row 0: C    C#   D    D#   E    F    F#   G    G#   A    A#   B      root
Row 1: Chr  Maj  Min  Hmn  Dor  Phr  Lyd  Mix  Loc  MajP MinP Blu    scale
Row 2: -1   0    1    2    3    4    5    6    7    8    -    -      base octave
Row 3: -    -    -    -    -    [      MODE (2u)      ] -    -    -    RST  PANIC
```

### MIDI config layer

![CSTC40 MIDI config layer: row 0 channels 1 to 12, row 1 channels 13 to 16, row 2 base velocity options 8 to 96, row 3 SPLIT, HALF, MODE, RST and PANIC](docs/cstc40-midi-config.svg)

Row 0 cols 0–11 = channels 1–12 · row 1 cols 0–3 = channels 13–16 · row 2 cols 0–6 = base velocity `8 16 24 32 48 64 96` · row 3: `SPLIT` at col 0, `HALF` at col 1, `MODE` on the 2u spacebar, `RST` at col 10, `PANIC` at col 11. The selected option in each row is bright; unselected options dim; dark cells are non-options. Shown: channel 1, base velocity 64, split off. Channels are sent as 0–15 on the wire. `RST` and `PANIC` are the same bottom-right keys on both config layers.

```
Col:    0    1    2    3    4    5    6    7    8    9   10   11
Row 0: 1    2    3    4    5    6    7    8    9    10   11   12      channel
Row 1: 13   14   15   16   -    -      -    -    -    -    -    -      channel 13–16
Row 2: 8    16   24   32   48   64     96   -    -    -    -    -      base velocity
Row 3: SPLIT HALF -    -    -    [      MODE (2u)      ] -    -    -    RST  PANIC
```

### Split mode

![CSTC40 split mode in C Major: physical left columns 0 to 5 and right columns 6 to 11 both play the same 18 notes C3 to F5, left outlined blue on channel 1 and right outlined yellow on channel 2, with the normal row 3 function keys](docs/cstc40-split-mode.svg)

Split mode: ability to split the keyboard into two halves, physical left columns 0–5 and right columns 6–11, each playing the same 18-note sequence on possibly separate configurable MIDI channels. Each half is a 3×6 grid of 18 keys.

`SPLIT` toggles split mode. `HALF` selects the channel edit target: off = first half, on = second half. Its LED is yellow for first half and green for second half, independent of split on/off.

| Half | Physical keys | Notes | Default channel |
|---|---|---|---|
| First (left) | rows 0–2 cols 0–5 | same 18-note sequence | 1 |
| Second (right) | rows 0–2 cols 6–11 | same 18-note sequence | 2 |

The 18-note sequence is generated with the shared root, scale, and base octave, 6 notes per row bottom to top; the base-octave root is the root nearest the middle of that 18-note sequence. Example: C Major with base octave 4 plays C3–F5 on both halves; Chromatic plays C3–F4 on both halves.

The MIDI config channel keys always edit the selected half's channel, and the channel grid highlights that channel. With split off, all 36 keys play the full 36-note sequence on the first/left half channel. With split on, both halves play the same 18-note sequence on their own channels: columns 0–5 use the first/left half channel, columns 6–11 use the second/right half channel. Root, scale, base octave, base velocity, and all Pitch config settings are shared by both halves. Held notes keep the channel they started on.

---

## 5. LED colors

All 47 keys are repainted from state; RGB animations are disabled (solid-color base is black).

**Where colors are defined:** firmware palette constants `COL_*` (plus config category colors `COL_CAT_*`) at the RGB indicators section of `firmware/keymap/keymap.c`; they are applied per key in `rgb_matrix_indicators_advanced_user()`, with `brighten_color()` used for held function keys; config selected options are white and unselected options use dim category colors. The simulator mirrors the same values in the `COLORS` object in `web/js/simulator.js`, and the SVG diagrams in `docs/` use the same static colors.

| Key | Constant | RGB | Notes |
|---|---|---|---|
| Non-root note | `COL_NOTE` | `(32, 0, 52)` | dim violet; lowest brightness |
| Other root | `COL_ROOT` | `(0, 125, 255)` | blue |
| **Base-octave root** | `COL_BASE_ROOT` | `(0, 215, 75)` | green; root in the middle of the sequence |
| Out-of-range note | `COL_OFF` | `(0, 0, 0)` | off |
| `vA` | `COL_VEL_16` | `(255, 0, 32)` | red; base/4 (integer division); held brightens |
| `vB` | `COL_VEL_32` | `(255, 235, 0)` | yellow; base/2; held brightens |
| `vC` | `COL_VEL_96` | `(235, 0, 180)` | magenta; min(127, base×1.5); held brightens |
| `vD` | `COL_VEL_127` | `(255, 145, 0)` | orange; min(127, base×2); held brightens |
| `SUS` | `COL_SUS` | `(255, 110, 190)` | pink; held brightens |
| `SOST` | `COL_SOST` | `(160, 0, 255)` | purple; held brightens |
| `MOD` | `COL_MOD` | `(190, 255, 0)` | lime; held brightens |
| `SOFT` | `COL_SOFT` | `(255, 0, 140)` | rose; held brightens |
| `PB-` | `COL_PB_MINUS` | `(115, 0, 255)` | deep violet; held brightens |
| `PB+` | `COL_PB_PLUS` | `(255, 210, 0)` | gold; held brightens |
| `MODE` | `COL_MODE` | `(0, 225, 255)` | cyan |
| `SPLIT` | `COL_SPLIT` | `(48, 40, 0)` | off dim; on white (255, 255, 255) |
| `HALF` first | `COL_HALF_FIRST` | `(255, 225, 0)` | yellow; channel target is first half |
| `HALF` second | `COL_HALF_SECOND` | `(0, 225, 120)` | green; channel target is second half |

- No note key uses white.
- Config layers: unselected options are the lowest-brightness dim category colors; selected options are white (`COL_SELECTED` `(255,255,255)`). Unselected categories: root `COL_CAT_ROOT` `(0,24,64)`, scale `COL_CAT_SCALE` `(0,48,20)`, base octave `COL_CAT_OCTAVE` `(40,16,64)`, channel `COL_CAT_CHANNEL` `(56,0,56)`, base velocity `COL_CAT_VELOCITY` `(0,48,48)`. Actions: `RST` `COL_RST` orange `(255,150,0)`, `PANIC` `COL_PANIC` red `(220,0,0)`, `MODE` `COL_MODE` cyan `(0,225,255)`, `SPLIT` off dim `(48,40,0)` / on white, `HALF` first yellow `(255,225,0)`, `HALF` second green `(0,225,120)`. `RST` and `PANIC` are bottom-right on both config layers.
- Color checks (`web/tests/colors.test.js`, run by `./scripts/verify.sh`): every fill has WCAG 2.1 text contrast at least 4.5:1; non-root notes have lower LED luminance than roots; note/root/base-root colors are separated by LED-output CIEDE2000 at least 30; adjacent function keys are separated by LED-output CIEDE2000 at least 40; config unselected options have LED luminance at most 0.18; selected config options are white.

---

## 6. State and persistence

Defaults: root C, Chromatic, first/left half channel 1, base octave 4, base velocity 64, split off, second/right half channel 2, HALF off (first half).

Stored in QMK's EEPROM user datablock (`EECONFIG_USER_DATA_SIZE = 16`):

```c
typedef struct {
    uint32_t magic;            // 0x4D494449 ('MIDI')
    uint8_t  version;              // 6
    uint8_t  root_pc;              // 0..11
    uint8_t  scale_idx;            // 0..11
    uint8_t  channel;              // 0..15 first half channel
    int8_t   base_octave;          // -1..8
    uint8_t  base_velocity;        // 8,16,24,32,48,64,96
    uint8_t  split_enabled;        // 0/1
    uint8_t  split_second_channel; // 0..15 second half channel
    uint8_t  split_half;           // 0 first half / 1 second half edit target
    uint8_t  crc;                  // CRC-8 (poly 0x07)
} midi_persist_record_t;
```

Loaded at boot (invalid/old record → defaults); saved ~500 ms after a change; `RST` saves immediately. `RST` and Bootmagic reset settings to defaults.

---

## 7. Firmware

| File | Role |
|---|---|
| `midi_engine.c/.h` | Pure logic: scale masks, slot mapping, base-octave root selection, root/note lookup, base velocity options and modifier formulas, split channel mapping, field validation |
| `midi_persist.c/.h` | Versioned EEPROM record load/save |
| `keymap.c` | QMK layers, custom keycodes, `MODE` state machine, notes/controllers, `PANIC`/`RST`, RGB indicators |
| `config.h` | MIDI-only compile guard, `PRODUCT` = `CSTC40 MIDI`, feature defines, `EECONFIG_USER_DATA_SIZE`, `#undef` of all 48 RGB animations + sleep |
| `rules.mk` | `MIDI_ENABLE`, `MIDI_ONLY`, `RGB_MATRIX_ENABLE`, `BOOTMAGIC_ENABLE`, `LTO_ENABLE`, engine/persist sources, disable list |
| `patches/qmk-midi-only.patch` | QMK patch applied by `apply.sh`; `MIDI_ONLY=yes` defines `USB_MIDI_ONLY`, which compiles out the HID keyboard report/interface/endpoint and makes `send_keyboard()` a no-op |

- QMK MIDI is used only as USB transport (`MIDI_ENABLE = yes`; no `MIDI_BASIC`/`MIDI_ADVANCED`); firmware calls `midi_send_noteon/noteoff/cc/pitchbend` directly.
- **USB MIDI only, no regular keyboard:** `MIDI_ONLY = yes` in `rules.mk` plus `patches/qmk-midi-only.patch` (applied by `apply.sh`) define `USB_MIDI_ONLY`. QMK then omits the HID keyboard report descriptor (`KeyboardReport`), HID keyboard interface, interrupt IN endpoint and HID class request handling, and `send_keyboard()` is a no-op. `config.h` has a compile-time `#error` guard if `USB_MIDI_ONLY` is missing. The USB configuration descriptor contains only the Audio/MIDI IAD, Audio Control interface and MIDI Streaming interface with one bulk OUT and one bulk IN endpoint. `compile.sh` audits the built `.bin`/`.uf2` with `scripts/check_usb_midi_only.py` and fails if an HID/keyboard interface or interrupt endpoint appears.
- Keys are sentinels resolved by physical matrix position; releases/velocity/pedals/bend/`RST` are tracked by physical position so layer changes cannot stick notes.
- Per-key `held_notes[row][col]` stores sounding note/channel; note-off uses the stored values. Per-(channel, note) refcount guards duplicates.
- Enabled: matrix/debounce, layers, USB MIDI only, RGB matrix (IS31FL3733 rev1/rev2, WS2812 rev3; solid color + indicators), EEPROM, Bootmagic Lite, LTO. All other QMK features off (no HID keyboard, mouse, media keys, NKRO, console, raw HID or VIA).

---

## 8. Build, verify, flash

`init.sh` checks requirements before setting anything up and exits with a list of everything missing: `git`, `make`, `arm-none-eabi-gcc`, `arm-none-eabi-size`, `arm-none-eabi-objcopy`, `gcc` (or `$CC`), `python3`, `uv` or `python3` with `venv`/`ensurepip` (to install QMK CLI into `.venv`, unless `QMK_BIN` is set), and the bundled `scripts/dfu_suffix.py` helper. No system `dfu-suffix` is required: `setup_qmk_env()` in `lib.sh` exports `DFU_SUFFIX=$ROOT/scripts/dfu_suffix.py` (unless `DFU_SUFFIX` is already set), and QMK's rev1/rev2 build step calls it to append the 16-byte USB DFU suffix to the `.bin`. `dfu-util` is needed only for CLI flashing of rev1/rev2 (`flash.sh` fails with an install hint if it is missing; the browser flasher does not need it), and `init.sh` only warns if it is absent. `gjs` is optional (only for the web JS tests). Flashing rev1/rev2 also needs QMK udev rules.

| Script | Action |
|---|---|
| `./scripts/init.sh [--keyboard KB] [--rev R]` | Check tools, initialize QMK, install local QMK CLI, save target |
| `./scripts/apply.sh [--keyboard KB] [--rev R] [--clean]` | Apply the QMK patch and copy `firmware/keymap/` to the selected board; `--clean` removes it and reverses the patch |
| `./scripts/compile.sh [--keyboard KB] [--rev R]` | Build and audit the firmware |
| `./scripts/verify.sh [--keyboard KB] [--rev R]` | Tests, QMK lint, and build-option checks |
| `./scripts/flash.sh [--keyboard KB] [--rev R]` | Flash with `qmk flash` |
| `./scripts/web.sh [port]` | Serve `web/` at `http://localhost:8080` |

Defaults are `kprepublic/cstc40` + `rev2`. Env overrides: `QMK_DIR`, `QMK_BIN`, `QMK_PYTHON`, `QMK_KEYBOARD`, `QMK_REV` (`CSTC40_REV` still works), `CC`, `DFU_SUFFIX`.

**Bootloader:** Bootmagic Lite is enabled: hold the top-left key (matrix `[0,0]`) at plug-in; Bootmagic resets EEPROM. Or use physical reset/BOOT0 to preserve settings. Bootmagic is internal matrix handling at boot; it does not add a USB HID keyboard interface.

- rev1/rev2: enter DFU (`lsusb -d 0483:df11`); install `dfu-util` + udev rules for CLI `flash.sh`, or use the browser flasher; rev2 `R` trick if needed.
- rev3: enter UF2 bootloader (physical reset); UF2 drive appears; `qmk flash` writes `.uf2`.

---

## 9. Web flasher and simulator

```bash
./scripts/web.sh            # http://localhost:8080/ (use localhost or HTTPS)
```

- **Flasher:** upload `.bin` (rev1/rev2) or `.uf2` (rev3); revision auto-detected from filename (e.g. `kprepublic_cstc40_rev3_midi.uf2`) or chosen manually.
  - rev1/rev2 → WebUSB DfuSe: strips 16-byte DFU suffix, checks vector table, parses DfuSe memory map (STM32F402 256 KB fallback), erases/writes 2048-byte blocks, manifests.
  - rev3 → File System Access: checks UF2 magic, writes `firmware.uf2` to the UF2 drive containing `INFO_UF2.TXT` (fallback: copy manually).
- **Simulator:** on-screen 4×12 grid using the same mapping; Web MIDI output for notes, CC64/66/67, CC1, pitch bend; log-only without Web MIDI. `MODE` cycles Play → Pitch → MIDI → Play. Velocity keys (`vA`, `vB`, `vC`, `vD`) are momentary modifiers, same as firmware: hold one while pressing notes. The other performance keys latch on click in the simulator for mouse use; physical keys are momentary. `MIDI config` row 2 selects the base velocity (8 16 24 32 48 64 96); row 3 adds `SPLIT` (toggle split) and `HALF` (channel edit target: first/left or second/right half); `RST` and `PANIC` are always the bottom-right keys on both config layers. `RST` hold 1 s; `PANIC` immediate.
- **Simulator keyboard:** row 0 = `1 2 3 4 5 6 7 8 9 0 - =` · row 1 = `Q W E R T Y U I O P [ ]` · row 2 = `A S D F G H J K L ; ' \` · row 3 = `Z X C V B` + `Space` (MODE) + `N M , . /`. Matched by physical position; active only on Simulator tab and not in form fields.
- Tests: `gjs -m web/tests/engine.test.js`, `gjs -m web/tests/modules.test.js`, `gjs -m web/tests/colors.test.js` (WCAG 2.1 contrast >= 4.5:1, non-root note lowest brightness, root/base-root separation >= 30, adjacent function key separation >= 40 in LED output space, config unselected lowest brightness, config selected white), run by `./scripts/verify.sh`.

---

## License

GPL-2.0-or-later: see [`LICENSE`](LICENSE). Same license family as QMK Firmware; firmware files carry `SPDX-License-Identifier: GPL-2.0-or-later` headers.

`web/js/dfu.js` contains code adapted from devanlai/webdfu (MIT); see [`web/THIRD_PARTY_NOTICES.md`](web/THIRD_PARTY_NOTICES.md).

`patches/qmk-midi-only.patch` is a local change applied to the pinned QMK Firmware submodule (GPL-2.0-or-later); see the patch for the exact files and guarded build option `MIDI_ONLY`.
