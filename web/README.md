# CSTC40 web flasher + Web MIDI simulator

Dependency-free static site (HTML/CSS/ES modules).

```bash
scripts/web.sh          # serves this folder at http://localhost:8080/
```

Use `http://localhost` (or HTTPS): WebUSB, File System Access, and Web MIDI require a secure context.

## Flasher tab

Upload a compiled firmware version and flash it from Chrome/Edge:

| Revision | File | Browser API | Notes |
|---|---|---|---|
| rev1 / rev2 | QMK `.bin` (with or without DFU suffix) | WebUSB | STM32 DFU `0483:df11`, DfuSe erase/write/manifest; Chrome/Edge only; Linux needs udev rules, Windows may need WinUSB/libusb driver |
| rev3 | QMK `.uf2` | File System Access | Pick the UF2 bootloader drive (must contain `INFO_UF2.TXT`); writes `firmware.uf2`. Fallback: copy the `.uf2` manually |

The flasher strips the 16-byte DFU suffix appended by QMK (bundled `scripts/dfu_suffix.py`), checks the ARM vector table, parses the DfuSe flash memory descriptor (falling back to the STM32F402 256 KB map), erases sectors, writes in 2048-byte blocks and sends the DfuSe manifestation request. It refuses `.uf2` for rev1/rev2 and `.bin` for rev3.

## Simulator tab

- Same 4×12 layout, scale table, root/scale/base-octave/channel/base-velocity config pages, velocity modifiers (`vA vB vC vD` computed from the base velocity; default base 64), SOST/SUS/MOD/SOFT/PB-/PB+/PANIC/RST and LED color scheme as `firmware/keymap/`. Note rows run bottom-to-top: lowest note at row 2 key 0, highest at row 0 key 11.
- Base octave is −1…8 (default 4) and means the octave of the root nearest the middle of the 36-note sequence (ties choose first); that middle root is green, other roots blue, non-roots dim violet at lowest brightness.
- Pitch config row 2: cols 0–9 = `-1 0 1 2 3 4 5 6 7 8`. MIDI config row 2: cols 0–6 = base velocity `8 16 24 32 48 64 96`; row 3 col 0 `SPLIT` toggles split mode, col 1 `HALF` switches the channel edit target between first half (off) and second half (on). On both config layers `RST` and `PANIC` are always the bottom-right keys (row 3 cols 10 and 11).
- **Enable Web MIDI** and choose an output to send real MIDI messages; without it, messages are only logged.
- `MODE` cycles `Play → Pitch → MIDI → Play`. Velocity keys (`vA`, `vB`, `vC`, `vD`) are momentary modifiers, same as firmware: hold one while pressing notes. They compute base/4 (integer division), base/2, min(127, base×1.5), min(127, base×2); values are clamped to MIDI 0–127 and always active (at default base 64, `vD` = 127). The other performance keys latch on click (toggle) in the simulator for mouse use; physical keys are momentary.
- Split mode splits the keyboard physically into left columns 0–5 and right columns 6–11. Each half is an 18-key 3×6 grid and both halves play the same 18-note sequence: left uses the first half channel, right uses the second half channel (defaults first/left 1, second/right 2). All other settings are shared. The MIDI config channel keys always edit the selected half: HALF off = first/left half, HALF on = second/right half. With split off, all 36 keys play the full 36-note sequence on the first/left half channel.
- `RST` must be held for 1 s; `PANIC` is immediate.
- Computer keyboard mapping (browser-side simulator input only; the firmware itself is a MIDI-only USB device with no HID keyboard interface; physical positions, active while the Simulator tab is open and focus is not in a form field):
  - Row 0: `1 2 3 4 5 6 7 8 9 0 - =`
  - Row 1: `Q W E R T Y U I O P [ ]`
  - Row 2: `A S D F G H J K L ; ' \`
  - Row 3: `Z X C V B` · `Space` (MODE) · `N M , . /`

## Files

```
index.html
css/style.css
js/engine.js       pure mapping engine (mirrors firmware/keymap/midi_engine.c)
js/dfu.js          minimal STM32 DfuSe over WebUSB (adapted from devanlai/webdfu, MIT)
js/flasher.js      validation + transport selection (WebUSB / File System Access)
js/simulator.js    grid, state machine, Web MIDI output
js/app.js          tabs + flasher UI wiring
tests/             gjs-runnable engine and module smoke tests
```

Run tests without Node:

```bash
gjs -m web/tests/engine.test.js
gjs -m web/tests/modules.test.js
gjs -m web/tests/colors.test.js
```

`colors.test.js` checks the color rules: WCAG 2.1 contrast of at least 4.5:1 for text on every key fill (using dark `#05141e` or light `#e8f6ff`, whichever is better); non-root notes have the lowest brightness; note/root/base-root colors differ by LED-output CIEDE2000 at least 30; adjacent function keys differ by LED-output CIEDE2000 at least 40; config unselected options have LED luminance at most 0.18; config selected options are white.
