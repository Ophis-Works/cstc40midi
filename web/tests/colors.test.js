// Color rules test:
// - WCAG 2.1 text contrast >= 4.5:1
// - non-root notes have the lowest brightness; root/base-root use distinct colors
// - adjacent function keys are well separated in LED output space
// - config selected options are white; unselected options are lowest brightness
// Run with: gjs -m web/tests/colors.test.js
import { COLORS } from '../js/simulator.js';

const DARK_TEXT = [5, 20, 30];
const LIGHT_TEXT = [232, 246, 255];
const MIN_CONTRAST = 4.5;
const MIN_ROOT_DELTA_E = 30; // LED-output CIEDE2000 between note, root, base root
const MIN_ADJACENT_DELTA_E = 40; // LED-output CIEDE2000 between adjacent function keys
const MAX_UNSELECTED_LED_LUMINANCE = 0.18;

function linear(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function screenLuminance(rgb) {
  return 0.2126 * linear(rgb[0]) + 0.7152 * linear(rgb[1]) + 0.0722 * linear(rgb[2]);
}
function contrast(a, b) {
  const la = screenLuminance(a);
  const lb = screenLuminance(b);
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}
function bestContrast(rgb) {
  return Math.max(contrast(rgb, DARK_TEXT), contrast(rgb, LIGHT_TEXT));
}
// LED output is linear PWM, not sRGB display gamma.
function ledXyz(rgb) {
  const r = rgb[0] / 255;
  const g = rgb[1] / 255;
  const b = rgb[2] / 255;
  return [
    r * 0.4124564 + g * 0.3575761 + b * 0.1804375,
    r * 0.2126729 + g * 0.7151522 + b * 0.072175,
    r * 0.0193339 + g * 0.119192 + b * 0.9503041,
  ];
}
function ledLuminance(rgb) {
  return ledXyz(rgb)[1];
}
function rgbToLedLab(rgb) {
  const [X, Y, Z] = ledXyz(rgb);
  const x = X / 0.95047;
  const y = Y;
  const z = Z / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}
function deltaE2000Lab(lab1, lab2) {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;
  const rad = (deg) => (deg * Math.PI) / 180;
  const deg = (radians) => (radians * 180) / Math.PI;
  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) / 2;
  const G = 0.5 * (1 - Math.sqrt(Cbar ** 7 / (Cbar ** 7 + 25 ** 7)));
  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);
  const h1p = C1p === 0 ? 0 : (deg(Math.atan2(b1, a1p)) + 360) % 360;
  const h2p = C2p === 0 ? 0 : (deg(Math.atan2(b2, a2p)) + 360) % 360;
  const dLp = L2 - L1;
  const dCp = C2p - C1p;
  let dhp;
  if (C1p * C2p === 0) dhp = 0;
  else if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
  else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
  else dhp = h2p - h1p + 360;
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp / 2));
  const Lbp = (L1 + L2) / 2;
  const Cbp = (C1p + C2p) / 2;
  let hbp;
  if (C1p * C2p === 0) hbp = h1p + h2p;
  else if (Math.abs(h1p - h2p) <= 180) hbp = (h1p + h2p) / 2;
  else if (h1p + h2p < 360) hbp = (h1p + h2p + 360) / 2;
  else hbp = (h1p + h2p - 360) / 2;
  const T =
    1 -
    0.17 * Math.cos(rad(hbp - 30)) +
    0.24 * Math.cos(rad(2 * hbp)) +
    0.32 * Math.cos(rad(3 * hbp + 6)) -
    0.2 * Math.cos(rad(4 * hbp - 63));
  const dTheta = 30 * Math.exp(-(((hbp - 275) / 25) ** 2));
  const Rc = 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
  const Sl = 1 + (0.015 * (Lbp - 50) ** 2) / Math.sqrt(20 + (Lbp - 50) ** 2);
  const Sc = 1 + 0.045 * Cbp;
  const Sh = 1 + 0.015 * Cbp * T;
  const Rt = -Math.sin(rad(2 * dTheta)) * Rc;
  return Math.sqrt((dLp / Sl) ** 2 + (dCp / Sc) ** 2 + (dHp / Sh) ** 2 + Rt * (dCp / Sc) * (dHp / Sh));
}
function deltaE2000(rgb1, rgb2) {
  return deltaE2000Lab(rgbToLedLab(rgb1), rgbToLedLab(rgb2));
}

const failures = [];
function assert(cond, msg) {
  if (!cond) failures.push(msg);
}

// 1. Text contrast on every fill.
const allFills = [
  ['note', COLORS.note],
  ['root', COLORS.root],
  ['baseRoot', COLORS.baseRoot],
  ...COLORS.vel.map((rgb, i) => [`vel[${i}]`, rgb]),
  ['sost', COLORS.sost],
  ['sus', COLORS.sus],
  ['mod', COLORS.mod],
  ['soft', COLORS.soft],
  ['pbMinus', COLORS.pbMinus],
  ['pbPlus', COLORS.pbPlus],
  ['mode', COLORS.mode],
  ['panic', COLORS.panic],
  ['rst', COLORS.rst],
  ['selected', COLORS.selected],
  ['split', COLORS.split],
  ['halfFirst', COLORS.halfFirst],
  ['halfSecond', COLORS.halfSecond],
  ...Object.entries(COLORS.cat).map(([k, rgb]) => [`cat.${k}`, rgb]),
];
let minContrast = Infinity;
let minContrastName = '';
for (const [name, rgb] of allFills) {
  const c = bestContrast(rgb);
  if (c < minContrast) {
    minContrast = c;
    minContrastName = name;
  }
  assert(c >= MIN_CONTRAST, `${name}: contrast ${c.toFixed(2)}:1 < ${MIN_CONTRAST}:1`);
}

// 2. Notes: non-root lowest brightness, roots use distinct colors.
const noteLum = ledLuminance(COLORS.note);
const rootLum = ledLuminance(COLORS.root);
const baseLum = ledLuminance(COLORS.baseRoot);
assert(noteLum < rootLum && noteLum < baseLum, `non-root note LED luminance ${noteLum.toFixed(3)} must be lower than root ${rootLum.toFixed(3)} and base root ${baseLum.toFixed(3)}`);
const deNoteRoot = deltaE2000(COLORS.note, COLORS.root);
const deNoteBase = deltaE2000(COLORS.note, COLORS.baseRoot);
const deRootBase = deltaE2000(COLORS.root, COLORS.baseRoot);
assert(deNoteRoot >= MIN_ROOT_DELTA_E, `note/root LED deltaE ${deNoteRoot.toFixed(1)} < ${MIN_ROOT_DELTA_E}`);
assert(deNoteBase >= MIN_ROOT_DELTA_E, `note/base-root LED deltaE ${deNoteBase.toFixed(1)} < ${MIN_ROOT_DELTA_E}`);
assert(deRootBase >= MIN_ROOT_DELTA_E, `root/base-root LED deltaE ${deRootBase.toFixed(1)} < ${MIN_ROOT_DELTA_E}`);

// 3. Function keys: adjacent colors well separated, including MODE between SOST and SUS.
const functionOrder = [
  ['vA', COLORS.vel[0]],
  ['vB', COLORS.vel[1]],
  ['vC', COLORS.vel[2]],
  ['vD', COLORS.vel[3]],
  ['SOST', COLORS.sost],
  ['MODE', COLORS.mode],
  ['SUS', COLORS.sus],
  ['MOD', COLORS.mod],
  ['PB-', COLORS.pbMinus],
  ['PB+', COLORS.pbPlus],
  ['SOFT', COLORS.soft],
];
let minAdjacent = Infinity;
let minAdjacentPair = '';
for (let i = 0; i + 1 < functionOrder.length; i++) {
  const [an, ac] = functionOrder[i];
  const [bn, bc] = functionOrder[i + 1];
  const d = deltaE2000(ac, bc);
  if (d < minAdjacent) {
    minAdjacent = d;
    minAdjacentPair = `${an}/${bn}`;
  }
  assert(d >= MIN_ADJACENT_DELTA_E, `adjacent ${an}/${bn} LED deltaE ${d.toFixed(1)} < ${MIN_ADJACENT_DELTA_E}`);
}
// The 2u MODE key is also adjacent to SOST (left) and SUS (right); already checked above.

// 4. Config screens: selected is white, unselected options are lowest brightness.
assert(COLORS.selected[0] === 255 && COLORS.selected[1] === 255 && COLORS.selected[2] === 255, 'selected option color must be white');
let maxUnselected = 0;
let maxUnselectedName = '';
for (const [name, rgb] of [['split', COLORS.split], ...Object.entries(COLORS.cat)]) {
  const y = ledLuminance(rgb);
  if (y > maxUnselected) {
    maxUnselected = y;
    maxUnselectedName = name;
  }
  assert(y <= MAX_UNSELECTED_LED_LUMINANCE, `unselected ${name} LED luminance ${y.toFixed(3)} > ${MAX_UNSELECTED_LED_LUMINANCE}`);
}

if (failures.length) {
  for (const failure of failures) console.error('FAIL:', failure);
  throw new Error(`color tests failed (${failures.length})`);
}
console.log(
  `color tests passed: WCAG contrast min ${minContrast.toFixed(2)}:1 (${minContrastName}), ` +
  `note LED lum ${noteLum.toFixed(3)} / root ${rootLum.toFixed(3)} / base ${baseLum.toFixed(3)}, ` +
  `root deltaE min ${Math.min(deNoteRoot, deNoteBase, deRootBase).toFixed(1)}, ` +
  `adjacent function deltaE min ${minAdjacent.toFixed(1)} (${minAdjacentPair}), ` +
  `unselected max LED lum ${maxUnselected.toFixed(3)} (${maxUnselectedName}), selected white`
);
