// Run with: gjs -m web/tests/engine.test.js   (or any modern ES-module runtime)
import {
  BASE_VELOCITY_OPTIONS,
  DEFAULT_BASE_VELOCITY,
  SCALE_COUNT,
  SCALE_MASKS,
  HALF_COLS,
  HALF_SLOTS,
  VELOCITY_PRESETS,
  baseVelocityToWire,
  baseVelocityValid,
  channelForCell,
  defaultState,
  editChannel,
  fieldsValid,
  midiNoteName,
  middleRootSlot,
  modifierVelocity,
  noteForSlot,
  scaleAt,
  slotForCell,
  splitFieldsValid,
} from '../js/engine.js';

let failures = 0;
function assert(cond, msg) {
  if (!cond) {
    failures++;
    console.error('FAIL:', msg);
  }
}
function eq(actual, expected, msg) {
  assert(actual === expected, `${msg}: expected ${expected}, got ${actual}`);
}

// Defaults / validation
const state = defaultState();
eq(state.baseOctave, 4, 'default base octave = octave of middle root');
eq(state.baseVelocity, DEFAULT_BASE_VELOCITY, 'default base velocity');
eq(DEFAULT_BASE_VELOCITY, 64, 'default base velocity value');
eq(state.splitEnabled, false, 'default split off');
eq(state.channel, 0, 'default first half channel 1');
eq(state.splitSecondChannel, 1, 'default second half channel 2');
eq(state.splitHalf, 0, 'default HALF edit target first half');
assert(fieldsValid(0, 0, 0, -1), 'base octave -1 valid');
assert(fieldsValid(0, 0, 0, 0), 'min-ish fields valid');
assert(fieldsValid(11, 11, 15, 8, 96), 'max fields valid');
assert(!fieldsValid(0, 0, 0, 4, 128), '128 base velocity removed');
assert(fieldsValid(0, 0, 0, 4, 8), 'min base velocity valid');
assert(fieldsValid(0, 0, 0, 4, 64), 'default base velocity valid');
assert(!fieldsValid(12, 0, 0, 4), 'root out of range');
assert(!fieldsValid(0, 12, 0, 4), 'scale out of range');
assert(!fieldsValid(0, 0, 16, 4), 'channel out of range');
assert(!fieldsValid(0, 0, 0, -2), 'base octave below -1');
assert(!fieldsValid(0, 0, 0, 9), 'base octave above 8');
assert(!fieldsValid(0, 0, 0, 4, 127), '127 is not a selectable base velocity');
assert(!fieldsValid(0, 0, 0, 4, 65), 'odd base velocity invalid');
assert(!fieldsValid(0, 0, 0, 4, 100), 'even but not in option list invalid');
assert(!fieldsValid(0, 0, 0, 4, 0), 'zero base velocity invalid');

// Scales
eq(SCALE_COUNT, 12, 'scale count');
eq(SCALE_MASKS.length, 12, 'mask count');
const expectedNotes = [12, 7, 7, 7, 7, 7, 7, 7, 7, 5, 5, 6];
const expectedIntervals = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  [0, 2, 4, 5, 7, 9, 11],
  [0, 2, 3, 5, 7, 8, 10],
  [0, 2, 3, 5, 7, 8, 11],
  [0, 2, 3, 5, 7, 9, 10],
  [0, 1, 3, 5, 7, 8, 10],
  [0, 2, 4, 6, 7, 9, 11],
  [0, 2, 4, 5, 7, 9, 10],
  [0, 1, 3, 5, 6, 8, 10],
  [0, 2, 4, 7, 9],
  [0, 3, 5, 7, 10],
  [0, 3, 5, 6, 7, 10],
];
for (let i = 0; i < SCALE_COUNT; i++) {
  const s = scaleAt(i);
  eq(s.notes, expectedNotes[i], `scale ${i} note count`);
  eq(s.intervals.join(','), expectedIntervals[i].join(','), `scale ${i} intervals`);
}

// Root slot nearest the middle of the 36-note sequence; ties choose the first.
// 17.5 is the exact middle: distances compared as |2*slot - 35|.
// N=12: 12. N=7 (diatonic): 14 vs 21 tie -> 14. N=5 (pentatonic): 15 vs 20 tie -> 15. N=6 (blues): 18.
const expectedMiddleRoots = [12, 14, 14, 14, 14, 14, 14, 14, 14, 15, 15, 18];
for (let i = 0; i < SCALE_COUNT; i++) {
  eq(middleRootSlot(i), expectedMiddleRoots[i], `middle root slot for scale ${i}`);
}

// Orientation: lowest note at row 2 key 0 (bottom note row, left);
// highest note at row 0 key 11 (top row, right). Rows 2,1,0 hold slots 0..11,12..23,24..35.
eq(slotForCell(2, 0), 0, 'lowest note slot is row 2 col 0');
eq(slotForCell(1, 0), 12, 'row 1 col 0 slot');
eq(slotForCell(0, 0), 24, 'row 0 col 0 slot');
eq(slotForCell(0, 11), 35, 'highest note slot is row 0 col 11');
eq(slotForCell(3, 0), null, 'row 3 is not a note row');
eq(slotForCell(0, 12), null, 'col 12 invalid');
eq(noteForSlot(state, slotForCell(2, 0))?.note, 48, 'lowest note on board = slot 0 = C3 (chromatic default)');
eq(noteForSlot(state, slotForCell(0, 11))?.note, 83, 'highest note on board = slot 35 = B5 (chromatic default)');

// Chromatic, default base octave 4: middle root slot 12 = C4 = 60.
// Sequence is C3..B5 (48..83).
for (let slot = 0; slot < 36; slot++) {
  const info = noteForSlot(state, slot);
  assert(info !== null, `chromatic slot ${slot} valid`);
  eq(info.note, 48 + slot, `chromatic note slot ${slot}`);
  eq(info.isRoot, slot % 12 === 0, `chromatic root slot ${slot}`);
}
eq(noteForSlot(state, 12)?.note, 60, 'chromatic middle root C4 = 60');
eq(noteForSlot(state, 0)?.note, 48, 'chromatic slot 0 = C3');

// C major, default base octave 4: N=7, roots at slots 0,7,14,21,28,35.
// Tie 14/21 -> first (slot 14) is the base-octave root = C4 = 60.
// Sequence is C2..C7 (36..96), one continuous run (no repeats).
state.scaleIdx = 1;
const cMajor = [
  36, 38, 40, 41, 43, 45, 47, 48, 50, 52, 53, 55,
  57, 59, 60, 62, 64, 65, 67, 69, 71, 72, 74, 76,
  77, 79, 81, 83, 84, 86, 88, 89, 91, 93, 95, 96,
];
for (let slot = 0; slot < 36; slot++) {
  const info = noteForSlot(state, slot);
  eq(info?.note, cMajor[slot], `C major slot ${slot}`);
  eq(info?.isRoot, slot % 7 === 0, `C major root slot ${slot}`);
  if (slot > 0) assert(info.note > cMajor[slot - 1], `C major slot ${slot} strictly ascending`);
}
eq(noteForSlot(state, 14)?.note, 60, 'C major base-octave root C4 = 60');
eq(noteForSlot(state, 14)?.isRoot, true, 'slot 14 is a root');
eq(noteForSlot(state, 21)?.isRoot, true, 'slot 21 is the next root (C5)');

// Root shift + clamping
state.rootPc = 2; // D major, default base octave 4: middle root slot 14 = D4 = 62; run starts D2 = 38
eq(noteForSlot(state, 0)?.note, 38, 'D major slot 0');
eq(noteForSlot(state, 1)?.note, 40, 'D major slot 1');
eq(noteForSlot(state, 2)?.note, 42, 'D major slot 2');
eq(noteForSlot(state, 14)?.note, 62, 'D major middle root D4');

state.rootPc = 11; // B major
state.baseOctave = 8; // middle root slot 14 = B8 = 119; slots after it reach >127
let valid = 0;
for (let slot = 0; slot < 36; slot++) {
  if (noteForSlot(state, slot)) valid++;
}
eq(valid, 19, 'B major base octave 8 valid note count');
eq(noteForSlot(state, 0)?.note, 95, 'slot 0 = B6');
eq(noteForSlot(state, 14)?.note, 119, 'slot 14 = B8');
eq(noteForSlot(state, 18)?.note, 126, 'slot 18 = F#9 = 126');
eq(noteForSlot(state, 19), null, 'slot 19 > 127 suppressed');

state.scaleIdx = 0; // chromatic
state.rootPc = 0; // C
state.baseOctave = -1; // middle root slot 12 = C-1 = 0; slots 0..11 < 0 suppressed, 12..35 = 0..23
valid = 0;
for (let slot = 0; slot < 36; slot++) {
  if (noteForSlot(state, slot)) valid++;
}
eq(valid, 24, 'base octave -1 valid note count');
eq(noteForSlot(state, 0), null, 'slot 0 below 0');
eq(noteForSlot(state, 11), null, 'slot 11 below 0');
eq(noteForSlot(state, 12)?.note, 0, 'slot 12 = C-1 = 0');
eq(noteForSlot(state, 35)?.note, 23, 'slot 35 = B0 = 23');

state.baseOctave = 0; // middle root slot 12 = C0 = 12; slot 0 = C-1 = 0
eq(noteForSlot(state, 0)?.note, 0, 'base octave 0 slot 0 = C-1');
eq(noteForSlot(state, 12)?.note, 12, 'base octave 0 middle root = C0');
eq(noteForSlot(state, 36), null, 'slot 36 invalid');

// Every scale is one continuous ascending run across the 3x12 grid; no repeats.
const st = defaultState(); // base octave 4
for (let s = 0; s < SCALE_COUNT; s++) {
  st.scaleIdx = s;
  const notesInScale = scaleAt(s).notes;
  const center = middleRootSlot(s);
  let last = -1;
  for (let slot = 0; slot < 36; slot++) {
    const info = noteForSlot(st, slot);
    assert(info !== null, `scale ${s} slot ${slot} valid at default base octave 4`);
    if (!info) continue;
    assert(info.note > last, `scale ${s} slot ${slot}: strictly ascending / unique`);
    last = info.note;
    eq(info.isRoot, slot % notesInScale === 0, `scale ${s} slot ${slot}: root every N degrees`);
    if (slot === center) {
      eq(info.note, 60, `scale ${s}: middle root is C4 = 60`);
      eq(info.isRoot, true, `scale ${s}: middle root slot is a root`);
    }
  }
}

// Base velocity options: always even, 8 16 24 32 48 64 96; default 64.
eq(BASE_VELOCITY_OPTIONS.join(','), '8,16,24,32,48,64,96', 'base velocity options');
assert(BASE_VELOCITY_OPTIONS.every((v) => v % 2 === 0 && baseVelocityValid(v)), 'base velocity options even and valid');
assert(!baseVelocityValid(0) && !baseVelocityValid(100) && !baseVelocityValid(127) && !baseVelocityValid(128), 'non-option base velocities rejected');
eq(baseVelocityToWire(64), 64, 'base 64 wire value');
eq(baseVelocityToWire(96), 96, 'base 96 wire value');

// Velocity modifier keys are labels; computed velocity clamped to 0..127:
// vA = floor(base/4), vB = base/2, vC = min(127, base*1.5), vD = min(127, base*2).
eq(VELOCITY_PRESETS.map((p) => p.label).join(','), 'vA,vB,vC,vD', 'velocity modifier labels');
eq(VELOCITY_PRESETS.map((p) => p.modifier).join(','), '0,1,2,3', 'velocity modifier ids');
const velocityCases = [
  [8, [2, 4, 12, 16]],
  [16, [4, 8, 24, 32]],
  [24, [6, 12, 36, 48]],
  [32, [8, 16, 48, 64]],
  [48, [12, 24, 72, 96]],
  [64, [16, 32, 96, 127]],
  [96, [24, 48, 127, 127]],
];
for (const [base, expected] of velocityCases) {
  for (let mod = 0; mod < 4; mod++) {
    eq(modifierVelocity(base, mod), expected[mod], `modifier ${mod} at base ${base}`);
  }
}
eq(modifierVelocity(64, 4), null, 'unknown modifier is rejected');

// Split mode: each physical half plays the same 18-note sequence on its own
// channel. All other settings are shared. HALF always selects the edit target.
eq(HALF_COLS, 6, 'half column count');
eq(HALF_SLOTS, 18, 'half sequence slots');
assert(splitFieldsValid(false, 1, 0), 'default split fields valid');
assert(splitFieldsValid(true, 15, 1), 'split fields max channel valid');
assert(!splitFieldsValid(true, 16, 0), 'split second channel out of range');
assert(!splitFieldsValid(true, 1, 2), 'split half out of range');
assert(!splitFieldsValid(1, 1, 0), 'split enabled must be boolean');

const splitState = defaultState();
splitState.channel = 5;
splitState.splitSecondChannel = 9;
for (let row = 0; row < 3; row++) {
  for (let col = 0; col < 12; col++) {
    eq(channelForCell(splitState, row, col), 5, `split off channel ${row},${col}`);
  }
}
eq(editChannel(splitState), 5, 'HALF off edits first channel when split off');
splitState.splitHalf = 1;
eq(editChannel(splitState), 9, 'HALF on edits second channel when split off');
splitState.splitHalf = 0;
splitState.splitEnabled = true;
splitState.channel = 2;
for (let row = 0; row < 3; row++) {
  for (let col = 0; col < 12; col++) {
    eq(channelForCell(splitState, row, col), col < 6 ? 2 : 9, `split on channel ${row},${col}`);
  }
  for (let lcol = 0; lcol < 6; lcol++) {
    const slot = slotForCell(row, lcol, true);
    eq(slotForCell(row, lcol + 6, true), slot, `same local slot ${row},${lcol}`);
    assert(slot >= 0 && slot < HALF_SLOTS, `local slot in 0..17 ${row},${lcol}`);
  }
}
eq(slotForCell(2, 0, true), 0, 'local slot row 2 col 0');
eq(slotForCell(2, 5, true), 5, 'local slot row 2 col 5');
eq(slotForCell(1, 0, true), 6, 'local slot row 1 col 0');
eq(slotForCell(1, 5, true), 11, 'local slot row 1 col 5');
eq(slotForCell(0, 0, true), 12, 'local slot row 0 col 0');
eq(slotForCell(0, 5, true), 17, 'local slot row 0 col 5');
eq(channelForCell(splitState, 0, 12), 2, 'invalid cell falls back to first channel');

// Default Chromatic, base octave 4: each half is the same 18 notes C3..F4.
eq(middleRootSlot(0, true), 12, 'split chromatic middle root slot');
eq(noteForSlot(splitState, 0)?.note, 48, 'split chromatic slot 0 = C3');
eq(noteForSlot(splitState, 12)?.note, 60, 'split chromatic slot 12 = C4');
eq(noteForSlot(splitState, 12)?.isRoot, true, 'split chromatic slot 12 is root');
eq(noteForSlot(splitState, 17)?.note, 65, 'split chromatic slot 17 = F4');
eq(noteForSlot(splitState, 18), null, 'only 18 slots in split mode');

// Major, base octave 4: each half is the same 18 notes C3..F5.
splitState.scaleIdx = 1;
eq(middleRootSlot(1, true), 7, 'split major middle root slot');
eq(noteForSlot(splitState, 0)?.note, 48, 'split major slot 0 = C3');
eq(noteForSlot(splitState, 7)?.note, 60, 'split major slot 7 = C4');
eq(noteForSlot(splitState, 17)?.note, 77, 'split major slot 17 = F5');
for (let row = 0; row < 3; row++) {
  for (let lcol = 0; lcol < 6; lcol++) {
    const leftNote = noteForSlot(splitState, slotForCell(row, lcol, true));
    const rightNote = noteForSlot(splitState, slotForCell(row, lcol + 6, true));
    eq(rightNote?.note, leftNote?.note, `same note both halves ${row},${lcol}`);
  }
}

// Shared settings affect both halves identically; channels do not affect notes.
const shared = defaultState();
shared.scaleIdx = 1;
shared.rootPc = 2;
shared.baseOctave = 3;
shared.splitEnabled = true;
shared.channel = 4;
shared.splitSecondChannel = 10;
const sharedShift = { ...shared, rootPc: 4, baseOctave: 5, scaleIdx: 3 };
for (let row = 0; row < 3; row++) {
  for (let lcol = 0; lcol < 6; lcol++) {
    const slot = slotForCell(row, lcol, true);
    eq(noteForSlot(shared, slot)?.note, noteForSlot({ ...shared, channel: 1, splitSecondChannel: 1 }, slot)?.note, `channels do not change note ${row},${lcol}`);
    eq(noteForSlot(sharedShift, slot)?.note, noteForSlot({ ...sharedShift, splitSecondChannel: 12 }, slot)?.note, `shared configs apply to both halves ${row},${lcol}`);
  }
}

splitState.splitHalf = 0;
eq(editChannel(splitState), 2, 'HALF off edits first channel');
splitState.splitHalf = 1;
eq(editChannel(splitState), 9, 'HALF on edits second channel');
splitState.splitEnabled = false;
eq(editChannel(splitState), 9, 'HALF still selects second channel when split off');

// Note names
eq(midiNoteName(60), 'C4', 'note name 60');
eq(midiNoteName(48), 'C3', 'note name 48');
eq(midiNoteName(0), 'C-1', 'note name 0');
eq(midiNoteName(127), 'G9', 'note name 127');

if (failures) {
  console.error(`${failures} test(s) failed`);
  throw new Error('engine tests failed');
}
console.log('engine tests passed');
