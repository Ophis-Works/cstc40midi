// On-screen CSTC40 simulator using Web MIDI.
// Mirrors firmware/keymap logic: scale grid, root/scale/base-octave/channel/
// base-velocity config pages, optional split mode (two 18-note halves with
// separate channels; all other settings shared), velocity modifiers
// (vA/vB/vC/vD computed from base velocity, default base 64),
// sostenuto/sustain/soft pedals, mod/pitch-bend, PANIC/RST.
//
// Velocity keys are momentary modifiers in the simulator too: hold to apply,
// release to fall back to the previous valid held modifier or base velocity.
// The other performance keys (SUS/SOST/MOD/SOFT/PB-/PB+) latch on click for
// mouse convenience; the physical firmware keys are all momentary.

import {
  BASE_VELOCITY_OPTIONS,
  NOTE_NAMES,
  SCALE_NAMES,
  VELOCITY_PRESETS,
  baseVelocityToWire,
  channelForCell,
  defaultState,
  editChannel,
  midiNoteName,
  middleRootSlot,
  modifierVelocity,
  noteForSlot,
  scaleAt,
  slotForCell,
} from './engine.js';

const UI_PLAY = 'PLAY';
const UI_PITCH = 'PITCH';
const UI_MIDI = 'MIDI';

const SCALE_SHORT = ['Chr', 'Maj', 'Min', 'Hmn', 'Dor', 'Phr', 'Lyd', 'Mix', 'Loc', 'MajP', 'MinP', 'Blu'];
const MODE_LABELS = { PLAY: 'Play', PITCH: 'Pitch config', MIDI: 'MIDI config' };

export const COLORS = {
  note: [32, 0, 52], // non-root note: lowest brightness
  root: [0, 125, 255], // other roots: blue
  baseRoot: [0, 215, 75], // base-octave root (middle root): green
  vel: [
    [255, 0, 32], // modifier 0: vA
    [255, 235, 0], // modifier 1: vB
    [235, 0, 180], // modifier 2: vC
    [255, 145, 0], // modifier 3: vD
  ],
  sost: [160, 0, 255],
  sus: [255, 110, 190],
  mod: [190, 255, 0],
  soft: [255, 0, 140],
  pbMinus: [115, 0, 255],
  pbPlus: [255, 210, 0],
  mode: [0, 225, 255],
  panic: [220, 0, 0],
  rst: [255, 150, 0],
  selected: [255, 255, 255],
  split: [48, 40, 0],
  halfFirst: [255, 225, 0],
  halfSecond: [0, 225, 120],
  cat: {
    root: [0, 24, 64],
    scale: [0, 48, 20],
    octave: [40, 16, 64],
    channel: [56, 0, 56],
    velocity: [0, 48, 48],
  },
};

const keyDefs = [];
for (let row = 0; row < 3; row++) {
  for (let col = 0; col < 12; col++) {
    keyDefs.push({ id: `k-${row}-${col}`, kind: 'cell', row, col });
  }
}
// Bottom row physical columns: 0..4, 5 = 2u space spanning 5-6, 7..11.
const bottom = [
  ...VELOCITY_PRESETS.map((p, col) => ({ col, kind: 'vel', modifier: p.modifier, label: p.label })),
  { col: 4, kind: 'sost', label: 'SOST' },
  { col: 5, kind: 'mode', label: 'MODE', span: 2 },
  { col: 7, kind: 'sus', label: 'SUS' },
  { col: 8, kind: 'mod', label: 'MOD' },
  { col: 9, kind: 'pbdown', label: 'PB-' },
  { col: 10, kind: 'pbup', label: 'PB+' },
  { col: 11, kind: 'soft', label: 'SOFT' },
];
for (const def of bottom) keyDefs.push({ ...def, row: 3, id: `b-${def.col}` });

// Computer-keyboard mapping (uses physical key positions, event.code):
//   row 0 -> number row 1 2 3 4 5 6 7 8 9 0 - =
//   row 1 -> Q W E R T Y U I O P [ ]
//   row 2 -> A S D F G H J K L ; ' \
//   row 3 -> Z X C V B  Space(MODE)  N M , . /
export const KEYBOARD_MAP = Object.freeze({
  Digit1: { row: 0, col: 0 }, Digit2: { row: 0, col: 1 }, Digit3: { row: 0, col: 2 }, Digit4: { row: 0, col: 3 },
  Digit5: { row: 0, col: 4 }, Digit6: { row: 0, col: 5 }, Digit7: { row: 0, col: 6 }, Digit8: { row: 0, col: 7 },
  Digit9: { row: 0, col: 8 }, Digit0: { row: 0, col: 9 }, Minus: { row: 0, col: 10 }, Equal: { row: 0, col: 11 },

  KeyQ: { row: 1, col: 0 }, KeyW: { row: 1, col: 1 }, KeyE: { row: 1, col: 2 }, KeyR: { row: 1, col: 3 },
  KeyT: { row: 1, col: 4 }, KeyY: { row: 1, col: 5 }, KeyU: { row: 1, col: 6 }, KeyI: { row: 1, col: 7 },
  KeyO: { row: 1, col: 8 }, KeyP: { row: 1, col: 9 }, BracketLeft: { row: 1, col: 10 }, BracketRight: { row: 1, col: 11 },

  KeyA: { row: 2, col: 0 }, KeyS: { row: 2, col: 1 }, KeyD: { row: 2, col: 2 }, KeyF: { row: 2, col: 3 },
  KeyG: { row: 2, col: 4 }, KeyH: { row: 2, col: 5 }, KeyJ: { row: 2, col: 6 }, KeyK: { row: 2, col: 7 },
  KeyL: { row: 2, col: 8 }, Semicolon: { row: 2, col: 9 }, Quote: { row: 2, col: 10 }, Backslash: { row: 2, col: 11 },

  KeyZ: { row: 3, col: 0 }, KeyX: { row: 3, col: 1 }, KeyC: { row: 3, col: 2 }, KeyV: { row: 3, col: 3 },
  KeyB: { row: 3, col: 4 }, Space: { row: 3, col: 5 }, KeyN: { row: 3, col: 7 }, KeyM: { row: 3, col: 8 },
  Comma: { row: 3, col: 9 }, Period: { row: 3, col: 10 }, Slash: { row: 3, col: 11 },
});

const keyDefByRowCol = new Map(keyDefs.map((def) => [`${def.row},${def.col}`, def]));

export function initSimulator() {
  const board = document.getElementById('sim-board');
  const logEl = document.getElementById('midi-log');
  const statusEl = document.getElementById('sim-status');
  const enableBtn = document.getElementById('midi-enable');
  const outputSelect = document.getElementById('midi-output');
  const midiStatus = document.getElementById('midi-status');
  const panicBtn = document.getElementById('sim-panic');
  if (!board) return;

  const state = defaultState();
  let uiMode = UI_PLAY;
  let midiAccess = null;
  let midiOutput = null;
  let flashTimer = null;

  // Physical held notes: keyId -> { note, channel }
  const heldNotes = new Map();
  const noteRefs = new Map(); // `${ch}:${note}` -> count
  const activeVel = []; // activation-ordered hold stack for velocity modifiers: { modifier, source }
  const controllers = { sus: false, sost: false, mod: false, soft: false, pbDown: false, pbUp: false };
  const logLines = [];
  const elements = new Map();

  // ---------- MIDI TX ----------
  function hex(bytes) {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0').toUpperCase()).join(' ');
  }
  function logLine(text) {
    logLines.push(text);
    if (logLines.length > 120) logLines.shift();
    if (logEl) logEl.textContent = logLines.join('\n');
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
  }
  function midiSend(bytes) {
    logLine(`TX ${hex(bytes)}`);
    if (midiOutput) {
      try {
        midiOutput.send(bytes);
      } catch (error) {
        logLine(`MIDI send error: ${error.message}`);
      }
    }
  }
  function sendNoteOn(ch, note, vel) {
    const v = Math.max(1, Math.min(127, Math.round(vel)));
    midiSend([0x90 | (ch & 15), note & 127, v]);
  }
  function sendNoteOff(ch, note) {
    midiSend([0x80 | (ch & 15), note & 127, 0]);
  }
  function sendCC(ch, cc, value) {
    midiSend([0xb0 | (ch & 15), cc & 127, Math.max(0, Math.min(127, value)) & 127]);
  }
  function sendBend(ch, value) {
    const v = Math.max(0, Math.min(16383, Math.round(value) + 8192));
    midiSend([0xe0 | (ch & 15), v & 0x7f, (v >> 7) & 0x7f]);
  }

  // ---------- Web MIDI ----------
  function refreshOutputs() {
    if (!outputSelect) return;
    const previous = outputSelect.value;
    outputSelect.innerHTML = '';
    const none = document.createElement('option');
    none.value = '';
    none.textContent = '(no output - log only)';
    outputSelect.appendChild(none);
    if (midiAccess) {
      for (const output of midiAccess.outputs.values()) {
        const option = document.createElement('option');
        option.value = output.id;
        option.textContent = `${output.manufacturer || ''} ${output.name || output.id}`.trim();
        outputSelect.appendChild(option);
      }
    }
    outputSelect.value = Array.from(outputSelect.options).some((o) => o.value === previous) ? previous : '';
    midiOutput = midiAccess && outputSelect.value ? midiAccess.outputs.get(outputSelect.value) || null : null;
  }
  async function enableMidi() {
    if (!navigator.requestMIDIAccess) {
      if (midiStatus) midiStatus.textContent = 'Web MIDI not available in this browser. MIDI messages are logged only.';
      return;
    }
    try {
      midiAccess = await navigator.requestMIDIAccess({ sysex: false });
      midiAccess.onstatechange = () => {
        refreshOutputs();
        update();
      };
      if (enableBtn) enableBtn.disabled = true;
      if (midiStatus) midiStatus.textContent = 'Web MIDI ready. Choose an output above.';
      refreshOutputs();
      logLine('Web MIDI enabled');
      update();
    } catch (error) {
      if (midiStatus) midiStatus.textContent = `Web MIDI error: ${error.message}`;
      logLine(`Web MIDI error: ${error.message}`);
    }
  }
  if (enableBtn) enableBtn.addEventListener('click', enableMidi);
  if (outputSelect) {
    outputSelect.addEventListener('change', () => {
      midiOutput = midiAccess && outputSelect.value ? midiAccess.outputs.get(outputSelect.value) || null : null;
      logLine(midiOutput ? `MIDI output: ${midiOutput.name || midiOutput.id}` : 'MIDI output: none');
    });
  }

  // ---------- Simulator logic ----------
  function currentVelocity() {
    // Newest held modifier wins; values are clamped to 0..127. Otherwise base velocity.
    for (let i = activeVel.length - 1; i >= 0; i--) {
      const velocity = modifierVelocity(state.baseVelocity, activeVel[i].modifier);
      if (velocity !== null) return velocity;
    }
    return baseVelocityToWire(state.baseVelocity);
  }
  function velocityHeld(modifier) {
    return activeVel.some((entry) => entry.modifier === modifier);
  }
  function velocityDown(modifier, source) {
    activeVel.push({ modifier, source });
    update();
  }
  function velocityUp(source) {
    const idx = activeVel.findIndex((entry) => entry.source === source);
    if (idx >= 0) {
      activeVel.splice(idx, 1);
      update();
    }
  }
  function noteKey(ch, note) {
    return `${ch}:${note}`;
  }
  function refsUp(ch, note) {
    return noteRefs.get(noteKey(ch, note)) || 0;
  }

  function noteDown(id, row, col) {
    if (heldNotes.has(id)) return;
    const slot = slotForCell(row, col, state.splitEnabled);
    const info = noteForSlot(state, slot);
    if (!info) {
      logLine(`Slot ${slot}: note out of MIDI range, ignored`);
      return;
    }
    const ch = channelForCell(state, row, col);
    const vel = currentVelocity();
    const key = noteKey(ch, info.note);
    const count = noteRefs.get(key) || 0;
    if (count === 0) sendNoteOn(ch, info.note, vel);
    noteRefs.set(key, count + 1);
    heldNotes.set(id, { note: info.note, channel: ch });
    update();
  }

  function noteUp(id) {
    const held = heldNotes.get(id);
    if (!held) return;
    const key = noteKey(held.channel, held.note);
    const count = Math.max(0, (noteRefs.get(key) || 1) - 1);
    if (count === 0) {
      noteRefs.delete(key);
      sendNoteOff(held.channel, held.note);
    } else {
      noteRefs.set(key, count);
    }
    heldNotes.delete(id);
    update();
  }

  function activeChannels() {
    const channels = [state.channel];
    if (state.splitEnabled && state.splitSecondChannel !== state.channel) channels.push(state.splitSecondChannel);
    return channels;
  }
  function sendCCActive(cc, value) {
    for (const ch of activeChannels()) sendCC(ch, cc, value);
  }
  function sendBendActive(value) {
    for (const ch of activeChannels()) sendBend(ch, value);
  }
  function applyChannelSetChange(oldChannels) {
    const oldSet = new Set(oldChannels);
    const newSet = new Set(activeChannels());
    for (const ch of oldSet) {
      if (newSet.has(ch)) continue;
      if (controllers.sus) sendCC(ch, 64, 0);
      if (controllers.sost) sendCC(ch, 66, 0);
      if (controllers.soft) sendCC(ch, 67, 0);
      sendCC(ch, 1, 0);
      sendBend(ch, 0);
    }
    for (const ch of newSet) {
      if (oldSet.has(ch)) continue;
      if (controllers.sus) sendCC(ch, 64, 127);
      if (controllers.sost) sendCC(ch, 66, 127);
      if (controllers.soft) sendCC(ch, 67, 127);
      if (controllers.mod) sendCC(ch, 1, 127);
      if (controllers.pbDown || controllers.pbUp) sendBend(ch, bendValue());
    }
  }
  function toggleSus() {
    controllers.sus = !controllers.sus;
    sendCCActive(64, controllers.sus ? 127 : 0);
    update();
  }
  function toggleSoft() {
    controllers.soft = !controllers.soft;
    sendCCActive(67, controllers.soft ? 127 : 0);
    update();
  }
  function toggleSost() {
    controllers.sost = !controllers.sost;
    sendCCActive(66, controllers.sost ? 127 : 0);
    update();
  }
  function toggleMod() {
    controllers.mod = !controllers.mod;
    sendCCActive(1, controllers.mod ? 127 : 0);
    update();
  }
  function bendValue() {
    if (controllers.pbUp && !controllers.pbDown) return 8191;
    if (controllers.pbDown && !controllers.pbUp) return -8192;
    return 0;
  }
  function updateBend() {
    sendBendActive(bendValue());
    update();
  }
  function togglePb(which) {
    controllers[which] = !controllers[which];
    updateBend();
  }

  function setFirstChannel(newChannel) {
    if (newChannel === state.channel) return;
    const oldChannels = activeChannels();
    state.channel = newChannel;
    applyChannelSetChange(oldChannels);
    logLine(`First half channel -> ${newChannel + 1}`);
    update();
  }
  function setSecondChannel(newChannel) {
    if (newChannel === state.splitSecondChannel) return;
    const oldChannels = activeChannels();
    state.splitSecondChannel = newChannel;
    applyChannelSetChange(oldChannels);
    logLine(`Second half channel -> ${newChannel + 1}`);
    update();
  }
  function assignChannel(newChannel) {
    // HALF selects the channel target: off = first half, on = second half.
    if (state.splitHalf !== 0) setSecondChannel(newChannel);
    else setFirstChannel(newChannel);
  }
  function toggleSplit() {
    const oldChannels = activeChannels();
    state.splitEnabled = !state.splitEnabled;
    applyChannelSetChange(oldChannels);
    logLine(`Split -> ${state.splitEnabled ? 'on' : 'off'} (first ch${state.channel + 1}, second ch${state.splitSecondChannel + 1})`);
    update();
  }
  function toggleSplitHalf() {
    state.splitHalf = state.splitHalf ? 0 : 1;
    logLine(`HALF -> ${state.splitHalf ? 'second half' : 'first half'}`);
    update();
  }

  function panicAll(silent = false) {
    for (let ch = 0; ch < 16; ch++) {
      sendCC(ch, 120, 0);
      sendCC(ch, 121, 0);
      sendCC(ch, 123, 0);
      sendCC(ch, 64, 0);
      sendCC(ch, 66, 0);
      sendCC(ch, 67, 0);
      sendCC(ch, 1, 0);
      sendBend(ch, 0);
    }
    heldNotes.clear();
    noteRefs.clear();
    activeVel.length = 0;
    Object.assign(controllers, { sus: false, sost: false, soft: false, mod: false, pbDown: false, pbUp: false });
    if (!silent) logLine('PANIC (all 16 channels)');
    update();
  }

  function resetState() {
    panicAll(true);
    Object.assign(state, defaultState());
    uiMode = UI_PLAY;
    logLine('RST: PANIC + defaults (Chromatic, root C, channel 1, base octave 4, base velocity 64, split off)');
    document.body.classList.add('sim-flash');
    clearTimeout(flashTimer);
    flashTimer = setTimeout(() => {
      document.body.classList.remove('sim-flash');
      update();
    }, 300);
    update();
  }

  function advanceMode() {
    uiMode = uiMode === UI_PLAY ? UI_PITCH : uiMode === UI_PITCH ? UI_MIDI : UI_PLAY;
    logLine(`MODE -> ${MODE_LABELS[uiMode]}`);
    update();
  }

  // ---------- Input handling ----------
  function isHeldController(kind) {
    if (kind === 'sus') return controllers.sus;
    if (kind === 'sost') return controllers.sost;
    if (kind === 'soft') return controllers.soft;
    if (kind === 'mod') return controllers.mod;
    if (kind === 'pbdown') return controllers.pbDown;
    if (kind === 'pbup') return controllers.pbUp;
    return false;
  }

  function configPress(def) {
    const { row, col } = def;
    if (uiMode === UI_PITCH) {
      if (row === 0) {
        state.rootPc = col;
        logLine(`Root -> ${NOTE_NAMES[col]}`);
      } else if (row === 1) {
        state.scaleIdx = col;
        logLine(`Scale -> ${SCALE_NAMES[col]}`);
      } else if (row === 2) {
        if (col <= 9) {
          state.baseOctave = col - 1; // -1..8: octave of the root nearest the sequence middle
          logLine(`Base octave -> ${state.baseOctave} (middle root)`);
        } else return;
      } else return;
      update();
    } else if (uiMode === UI_MIDI) {
      if (row === 0) {
        assignChannel(col);
      } else if (row === 1) {
        if (col <= 3) assignChannel(12 + col);
      } else if (row === 2) {
        if (col < BASE_VELOCITY_OPTIONS.length) {
          state.baseVelocity = BASE_VELOCITY_OPTIONS[col];
          logLine(`Base velocity -> ${state.baseVelocity}`);
          update();
        }
      }
    }
  }

  let rstKeyId = null;
  let rstTimeout = null;
  function startRst(keyId = 'rst') {
    if (rstTimeout) return;
    rstKeyId = keyId;
    logLine('RST: hold for 1 s...');
    rstTimeout = setTimeout(() => {
      rstTimeout = null;
      rstKeyId = null;
      resetState();
    }, 1000);
  }
  function cancelRst() {
    if (rstTimeout) {
      clearTimeout(rstTimeout);
      rstTimeout = null;
      rstKeyId = null;
      logLine('RST cancelled');
    }
  }

  function press(def, source = def.id) {
    if (def.kind === 'mode') {
      advanceMode();
      return;
    }
    if (uiMode !== UI_PLAY) {
      // MIDI config bottom row: SPLIT (col 0), HALF (col 1), MODE (spacebar),
      // RST (col 10), PANIC (col 11).
      if (def.row === 3) {
        if (uiMode === UI_MIDI && def.col === 0) toggleSplit();
        else if (uiMode === UI_MIDI && def.col === 1) toggleSplitHalf();
        else if (def.col === 10) startRst(def.id);
        else if (def.col === 11) panicAll();
      } else if (def.kind === 'cell') {
        configPress(def);
      }
      return;
    }
    switch (def.kind) {
      case 'cell':
        noteDown(def.id, def.row, def.col);
        break;
      case 'vel':
        velocityDown(def.modifier, source);
        break;
      case 'sost':
        toggleSost();
        break;
      case 'sus':
        toggleSus();
        break;
      case 'mod':
        toggleMod();
        break;
      case 'pbdown':
        togglePb('pbDown');
        break;
      case 'pbup':
        togglePb('pbUp');
        break;
      case 'soft':
        toggleSoft();
        break;
      default:
        break;
    }
  }
  function release(def, source = def.id) {
    if (rstKeyId === def.id) cancelRst();
    if (def.kind === 'cell') noteUp(def.id);
    if (def.kind === 'vel') velocityUp(source);
  }

  // ---------- Rendering ----------
  const DARK_TEXT_RGB = [5, 20, 30]; // #05141e
  const LIGHT_TEXT_RGB = [232, 246, 255]; // #e8f6ff
  function relativeLuminance([r, g, b]) {
    const lin = (c) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }
  function contrastRatio(a, b) {
    const la = relativeLuminance(a);
    const lb = relativeLuminance(b);
    const hi = Math.max(la, lb);
    const lo = Math.min(la, lb);
    return (hi + 0.05) / (lo + 0.05);
  }
  function textColorFor(background) {
    const dark = contrastRatio(background, DARK_TEXT_RGB);
    const light = contrastRatio(background, LIGHT_TEXT_RGB);
    return dark >= light ? '#05141e' : '#e8f6ff';
  }
  function rgb([r, g, b]) {
    return `rgb(${r} ${g} ${b})`;
  }
  function dim([r, g, b]) {
    return [Math.floor(r / 7), Math.floor(g / 7), Math.floor(b / 7)];
  }
  function brighten([r, g, b]) {
    return [Math.min(255, Math.floor(r * 1.4)), Math.min(255, Math.floor(g * 1.4)), Math.min(255, Math.floor(b * 1.4))];
  }

  function cellColor(def) {
    const { row, col } = def;
    if (uiMode === UI_PLAY) {
      if (row < 3) {
        const slot = slotForCell(row, col, state.splitEnabled);
        const info = noteForSlot(state, slot);
        if (!info) return [0, 0, 0];
        if (slot === middleRootSlot(state.scaleIdx, state.splitEnabled)) return COLORS.baseRoot;
        return info.isRoot ? COLORS.root : COLORS.note;
      }
      return [0, 0, 0];
    }
    if (uiMode === UI_PITCH) {
      if (row === 0) return col === state.rootPc ? COLORS.selected : COLORS.cat.root;
      if (row === 1) return col === state.scaleIdx ? COLORS.selected : COLORS.cat.scale;
      if (row === 2) {
        if (col <= 9) return col - 1 === state.baseOctave ? COLORS.selected : COLORS.cat.octave;
      }
      return [0, 0, 0];
    }
    // UI_MIDI
    const edit = editChannel(state);
    if (row === 0) return col === edit ? COLORS.selected : COLORS.cat.channel;
    if (row === 1) {
      if (col <= 3) return 12 + col === edit ? COLORS.selected : COLORS.cat.channel;
      return [0, 0, 0];
    }
    if (row === 2 && col < BASE_VELOCITY_OPTIONS.length) {
      return BASE_VELOCITY_OPTIONS[col] === state.baseVelocity ? COLORS.selected : COLORS.cat.velocity;
    }
    return [0, 0, 0];
  }

  function bottomColor(def) {
    if (def.kind === 'mode') return COLORS.mode;
    if (def.kind === 'vel') {
      if (modifierVelocity(state.baseVelocity, def.modifier) === null) return [0, 0, 0]; // off
      const base = COLORS.vel[def.modifier];
      return velocityHeld(def.modifier) ? brighten(base) : base;
    }
    if (def.kind === 'sost') return controllers.sost ? brighten(COLORS.sost) : COLORS.sost;
    if (def.kind === 'sus') return controllers.sus ? brighten(COLORS.sus) : COLORS.sus;
    if (def.kind === 'mod') return controllers.mod ? brighten(COLORS.mod) : COLORS.mod;
    if (def.kind === 'soft') return controllers.soft ? brighten(COLORS.soft) : COLORS.soft;
    if (def.kind === 'pbdown') return controllers.pbDown ? brighten(COLORS.pbMinus) : COLORS.pbMinus;
    if (def.kind === 'pbup') return controllers.pbUp ? brighten(COLORS.pbPlus) : COLORS.pbPlus;
    return [0, 0, 0];
  }

  function labelFor(def) {
    if (def.kind === 'mode') return 'MODE';
    if (def.kind === 'vel') return def.label;
    if (def.kind === 'sost') return 'SOST';
    if (def.kind === 'sus') return 'SUS';
    if (def.kind === 'mod') return 'MOD';
    if (def.kind === 'pbdown') return 'PB-';
    if (def.kind === 'pbup') return 'PB+';
    if (def.kind === 'soft') return 'SOFT';
    const { row, col } = def;
    if (uiMode === UI_PLAY) {
      const info = noteForSlot(state, slotForCell(row, col, state.splitEnabled));
      return info ? midiNoteName(info.note) : '';
    }
    if (uiMode === UI_PITCH) {
      if (row === 0) return NOTE_NAMES[col];
      if (row === 1) return SCALE_SHORT[col];
      if (row === 2) {
        if (col <= 9) return String(col - 1);
      }
      return '';
    }
    if (row === 0) return String(col + 1);
    if (row === 1) {
      if (col <= 3) return String(13 + col);
      return '';
    }
    if (row === 2 && col < BASE_VELOCITY_OPTIONS.length) return String(BASE_VELOCITY_OPTIONS[col]);
    return '';
  }

  function buildBoard() {
    board.innerHTML = '';
    for (const def of keyDefs) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `sim-key sim-${def.kind}`;
      if (def.span === 2) el.style.gridColumn = 'span 2';
      el.dataset.id = def.id;
      const main = document.createElement('span');
      main.className = 'sim-key-label';
      const sub = document.createElement('span');
      sub.className = 'sim-key-sub';
      el.append(main, sub);
      el.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        el.setPointerCapture?.(event.pointerId);
        el.classList.add('pressed');
        press(def, def.id);
      });
      const end = (event) => {
        event.preventDefault();
        el.classList.remove('pressed');
        release(def, def.id);
      };
      el.addEventListener('pointerup', end);
      el.addEventListener('pointercancel', end);
      el.addEventListener('lostpointercapture', () => el.classList.remove('pressed'));
      el.addEventListener('contextmenu', (e) => e.preventDefault());
      elements.set(def.id, { el, main, sub, def });
      board.appendChild(el);
    }
  }

  function update() {
    for (const { el, main, sub, def } of elements.values()) {
      let color;
      let label = labelFor(def);
      let sublabel = '';
      let offVelocityKey = false;

      if (def.kind === 'cell') {
        color = cellColor(def);
        if (uiMode === UI_PLAY) {
          const slot = slotForCell(def.row, def.col, state.splitEnabled);
          const info = noteForSlot(state, slot);
          if (info) sublabel = slot === middleRootSlot(state.scaleIdx, state.splitEnabled) ? 'base' : info.isRoot ? 'root' : `s${info.idx}`;
        }
      } else if (uiMode !== UI_PLAY) {
        // Config screens: MODE stays on the spacebar; RST and PANIC are always bottom-right.
        if (def.kind === 'mode') {
          color = COLORS.mode;
          label = 'MODE';
        } else if (uiMode === UI_MIDI && def.row === 3 && def.col === 0) {
          color = state.splitEnabled ? COLORS.selected : COLORS.split;
          label = 'SPLIT';
          sublabel = state.splitEnabled ? 'on' : 'off';
        } else if (uiMode === UI_MIDI && def.row === 3 && def.col === 1) {
          color = state.splitHalf ? COLORS.halfSecond : COLORS.halfFirst;
          label = 'HALF';
          sublabel = state.splitHalf ? 'second' : 'first';
        } else if (def.row === 3 && def.col === 10) {
          color = COLORS.rst;
          label = 'RST';
        } else if (def.row === 3 && def.col === 11) {
          color = COLORS.panic;
          label = 'PANIC';
        } else {
          color = [0, 0, 0];
          label = '';
        }
      } else {
        color = bottomColor(def);
        if (def.kind === 'vel') {
          const velocity = modifierVelocity(state.baseVelocity, def.modifier);
          if (velocity === null) {
            offVelocityKey = true;
            sublabel = 'off';
          } else {
            sublabel = String(velocity);
          }
        }
      }

      if (el.classList.contains('pressed')) color = brighten(color);
      el.style.backgroundColor = rgb(color);
      el.style.color = offVelocityKey ? '#6b8294' : textColorFor(color);
      main.textContent = label;
      sub.textContent = sublabel;
      el.classList.toggle('selected', def.kind === 'vel' && uiMode === UI_PLAY && velocityHeld(def.modifier));
    }
    if (statusEl) {
      const activeNotes = Array.from(heldNotes.values())
        .map((h) => `${midiNoteName(h.note)}@ch${h.channel + 1}`)
        .join(' ');
      const splitText = state.splitEnabled
        ? `split ch${state.channel + 1}/${state.splitSecondChannel + 1} (HALF ${state.splitHalf ? 'second' : 'first'})`
        : `split off (HALF ${state.splitHalf ? 'second' : 'first'})`;
      statusEl.textContent = `${MODE_LABELS[uiMode]} | root ${NOTE_NAMES[state.rootPc]} | scale ${SCALE_NAMES[state.scaleIdx]} (${scaleAt(state.scaleIdx).notes}) | base oct ${state.baseOctave} (middle root) | base ch ${state.channel + 1} | ${splitText} | base vel ${state.baseVelocity} (now ${currentVelocity()}) | held: ${activeNotes || '-'}`;
    }
    document.body.dataset.simMode = uiMode;
  }

  if (panicBtn) {
    panicBtn.addEventListener('click', () => panicAll());
  }
  const resetBtn = document.getElementById('sim-reset');
  if (resetBtn) resetBtn.addEventListener('click', resetState);

  // ---------- Computer-keyboard input ----------
  const heldKeyCodes = new Set();
  function simulatorActive() {
    const panel = document.getElementById('tab-simulator');
    return !!panel && panel.classList.contains('active');
  }
  function isTypingTarget(target) {
    if (!target || typeof target !== 'object') return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable === true;
  }
  function defForCode(code) {
    const pos = KEYBOARD_MAP[code];
    if (!pos) return null;
    return keyDefByRowCol.get(`${pos.row},${pos.col}`) || null;
  }
  function releaseHeldKeyCodes() {
    for (const code of Array.from(heldKeyCodes)) {
      heldKeyCodes.delete(code);
      const def = defForCode(code);
      if (def) release(def, `key:${code}`);
    }
  }
  function onKeyDown(event) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const def = defForCode(event.code);
    if (!def) return;
    if (!simulatorActive() || isTypingTarget(event.target)) return;
    event.preventDefault();
    if (event.repeat || heldKeyCodes.has(event.code)) return;
    heldKeyCodes.add(event.code);
    press(def, `key:${event.code}`);
  }
  function onKeyUp(event) {
    if (!heldKeyCodes.has(event.code)) return;
    event.preventDefault();
    heldKeyCodes.delete(event.code);
    const def = defForCode(event.code);
    if (def) release(def, `key:${event.code}`);
  }
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', releaseHeldKeyCodes);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) releaseHeldKeyCodes();
  });

  buildBoard();
  refreshOutputs();
  update();
  logLine('Simulator ready. Enable Web MIDI to send messages to an output; otherwise messages are only logged.');
  return { enableMidi };
}
