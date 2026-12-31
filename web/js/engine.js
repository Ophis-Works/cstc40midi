// Pure mapping logic mirrored from firmware/keymap/midi_engine.c.
// 7-bit MIDI velocities only (0..127). No DOM or Web MIDI dependencies.

export const SCALE_COUNT = 12;
export const NOTE_ROWS = 3;
export const NOTE_COLS = 12;
export const NOTE_SLOTS = NOTE_ROWS * NOTE_COLS;
export const HALF_COLS = NOTE_COLS / 2; // 6 columns per physical half
export const HALF_SLOTS = NOTE_SLOTS / 2; // 18-note sequence per half in split mode

// 12-bit masks; bit i = semitone i above the root is in the scale.
export const SCALE_MASKS = [
  0xfff, // 0  Chromatic
  0xab5, // 1  Major
  0x5ad, // 2  Natural Minor
  0x9ad, // 3  Harmonic Minor
  0x6ad, // 4  Dorian
  0x5ab, // 5  Phrygian
  0xad5, // 6  Lydian
  0x6b5, // 7  Mixolydian
  0x56b, // 8  Locrian
  0x295, // 9  Major Pentatonic
  0x4a9, // 10 Minor Pentatonic
  0x4e9, // 11 Blues
];

export const SCALE_NAMES = [
  'Chromatic',
  'Major',
  'Natural Minor',
  'Harmonic Minor',
  'Dorian',
  'Phrygian',
  'Lydian',
  'Mixolydian',
  'Locrian',
  'Major Pentatonic',
  'Minor Pentatonic',
  'Blues',
];

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

// Velocity modifier keys (labels only; actual velocity is computed from the
// base velocity: vA = floor(base/4), vB = base/2, vC = min(127, base*1.5), vD = min(127, base*2)).
export const VELOCITY_PRESETS = [
  { modifier: 0, label: 'vA' },
  { modifier: 1, label: 'vB' },
  { modifier: 2, label: 'vC' },
  { modifier: 3, label: 'vD' },
];

// Selectable base velocities (always even), default 64.
export const BASE_VELOCITY_OPTIONS = Object.freeze([8, 16, 24, 32, 48, 64, 96]);
export const DEFAULT_BASE_VELOCITY = 64;
export const DEFAULT_VELOCITY = DEFAULT_BASE_VELOCITY; // backwards-compatible alias

export function baseVelocityValid(value) {
  return BASE_VELOCITY_OPTIONS.includes(value);
}

export function baseVelocityToWire(value) {
  return value;
}

// Returns the MIDI velocity for a held modifier, clamped to 0..127:
// vA = floor(base/4), vB = base/2, vC = min(127, base*1.5), vD = min(127, base*2).
// Returns null only for an unknown modifier.
export function modifierVelocity(baseVelocity, modifier) {
  let velocity;
  switch (modifier) {
    case 0:
      velocity = Math.floor(baseVelocity / 4);
      break;
    case 1:
      velocity = Math.floor(baseVelocity / 2);
      break;
    case 2:
      velocity = Math.floor((baseVelocity * 3) / 2);
      break;
    case 3:
      velocity = baseVelocity * 2;
      break;
    default:
      return null;
  }
  return Math.max(0, Math.min(127, velocity));
}

export const DEFAULT_BASE_OCTAVE = 4; // octave of the root nearest the middle of the sequence
export const MIN_BASE_OCTAVE = -1;
export const MAX_BASE_OCTAVE = 8;

export const SPLIT_COL = NOTE_COLS / 2; // first/left half cols 0..5, second/right half cols 6..11
export const DEFAULT_SPLIT_ENABLED = false;
export const DEFAULT_SPLIT_SECOND_CHANNEL = 1; // channel 2 for the second half
export const DEFAULT_SPLIT_HALF = 0; // 0 = edit first half channel, 1 = edit second half channel

const scales = SCALE_MASKS.map((mask) => {
  const intervals = [];
  for (let semitone = 0; semitone < 12; semitone++) {
    if (mask & (1 << semitone)) intervals.push(semitone);
  }
  return { mask, notes: intervals.length, intervals };
});

export function scaleAt(idx) {
  return scales[Number.isInteger(idx) && idx >= 0 && idx < SCALE_COUNT ? idx : 0];
}

// Notes play from bottom-left (row 2, col 0 = sequence slot 0, lowest note)
// to top-right (row 0, col 11 = sequence slot 35, highest note).
// Rows 2, 1, 0 hold sequence slots 0..11, 12..23, 24..35.
export function slotForCell(row, col, splitEnabled = false) {
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= NOTE_ROWS || col < 0 || col >= NOTE_COLS) return null;
  if (splitEnabled) {
    // Each physical half uses the same 18-note sequence: 6 columns per row.
    return (NOTE_ROWS - 1 - row) * HALF_COLS + (col % HALF_COLS);
  }
  return (NOTE_ROWS - 1 - row) * NOTE_COLS + col;
}

export function defaultState() {
  return {
    rootPc: 0,
    scaleIdx: 0,
    channel: 0,
    baseOctave: DEFAULT_BASE_OCTAVE,
    baseVelocity: DEFAULT_BASE_VELOCITY,
    splitEnabled: DEFAULT_SPLIT_ENABLED,
    splitSecondChannel: DEFAULT_SPLIT_SECOND_CHANNEL,
    splitHalf: DEFAULT_SPLIT_HALF,
  };
}

export function splitFieldsValid(splitEnabled, splitSecondChannel, splitHalf) {
  return (
    typeof splitEnabled === 'boolean' &&
    Number.isInteger(splitSecondChannel) &&
    splitSecondChannel >= 0 &&
    splitSecondChannel <= 15 &&
    (splitHalf === 0 || splitHalf === 1)
  );
}

export function channelForCell(state, row, col) {
  if (!Number.isInteger(row) || !Number.isInteger(col) || row < 0 || row >= NOTE_ROWS || col < 0 || col >= NOTE_COLS) {
    return state.channel;
  }
  // Physical split: left half = cols 0..5, right half = cols 6..11.
  if (state.splitEnabled && col >= HALF_COLS) return state.splitSecondChannel;
  return state.channel; // first/left half channel, used by all notes when split is off
}

export function editChannel(state) {
  // HALF is always the channel edit selector, independent of split on/off.
  return state.splitHalf ? state.splitSecondChannel : state.channel;
}

export function fieldsValid(rootPc, scaleIdx, channel, baseOctave, baseVelocity = DEFAULT_BASE_VELOCITY) {
  return (
    Number.isInteger(rootPc) &&
    rootPc >= 0 &&
    rootPc < 12 &&
    Number.isInteger(scaleIdx) &&
    scaleIdx >= 0 &&
    scaleIdx < SCALE_COUNT &&
    Number.isInteger(channel) &&
    channel >= 0 &&
    channel <= 15 &&
    Number.isInteger(baseOctave) &&
    baseOctave >= MIN_BASE_OCTAVE &&
    baseOctave <= MAX_BASE_OCTAVE &&
    baseVelocityValid(baseVelocity)
  );
}

// The root nearest the middle of the 36-note sequence; distance doubled so the
// exact midpoint 17.5 needs no floats. Ties keep the first (lowest) root.
export function middleRootSlot(scaleIdx, splitEnabled = false) {
  const scale = scaleAt(scaleIdx);
  const slots = splitEnabled ? HALF_SLOTS : NOTE_SLOTS;
  let bestSlot = 0;
  let bestDistance = Infinity;
  for (let slot = 0; slot < slots; slot += scale.notes) {
    const distance = Math.abs(2 * slot - (slots - 1));
    if (distance < bestDistance) {
      bestDistance = distance;
      bestSlot = slot;
    }
  }
  return bestSlot;
}

// slot 0..35 = play-layer row 0..2, col 0..11; one continuous scale run.
// The root nearest the middle of the sequence is assigned state.baseOctave
// (default 4); other notes follow from that root by scale degrees forward/back.
// Returns { note, isRoot, idx, octave } or null when the note is outside 0..127.
export function noteForSlot(state, slot) {
  const split = !!state.splitEnabled;
  const slots = split ? HALF_SLOTS : NOTE_SLOTS;
  if (!Number.isInteger(slot) || slot < 0 || slot >= slots) return null;

  const scale = scaleAt(state.scaleIdx);
  const centerRoot = middleRootSlot(state.scaleIdx, split);
  const rel = slot - centerRoot;
  const octaveDelta = Math.floor(rel / scale.notes);
  const idx = rel - octaveDelta * scale.notes;
  const rootMidi = 12 * (state.baseOctave + 1) + state.rootPc;
  const note = rootMidi + 12 * octaveDelta + scale.intervals[idx];
  if (note < 0 || note > 127) return null;

  return { note, isRoot: idx === 0, idx, octave: state.baseOctave + octaveDelta };
}

export function midiNoteName(note) {
  if (note < 0 || note > 127) return '--';
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`;
}

