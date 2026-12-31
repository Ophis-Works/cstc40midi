// Module-load smoke test (run: gjs -m web/tests/modules.test.js)
import { flashStm32Dfu, stripDfuSuffix, parseMemoryDescriptor } from '../js/dfu.js';
import { flashFirmwareFile, browserSupport, detectRevFromFilename } from '../js/flasher.js';
import { initSimulator, KEYBOARD_MAP } from '../js/simulator.js';

const checks = [
  typeof flashStm32Dfu === 'function',
  typeof stripDfuSuffix === 'function',
  typeof parseMemoryDescriptor === 'function',
  typeof flashFirmwareFile === 'function',
  typeof browserSupport === 'function',
  typeof detectRevFromFilename === 'function',
  typeof initSimulator === 'function',
];
if (!checks.every(Boolean)) throw new Error('module export check failed');
if (detectRevFromFilename('kprepublic_cstc40_rev3_midi.uf2') !== 'rev3') throw new Error('rev3 detection failed');
if (detectRevFromFilename('kprepublic_cstc40_rev1_midi.bin') !== 'rev1') throw new Error('rev1 detection failed');
if (detectRevFromFilename('firmware.bin') !== '') throw new Error('unknown rev detection failed');
const suffixBytes = new Uint8Array(32);
suffixBytes.set([0x55, 0x46, 0x44, 16], 32 - 8);
if (stripDfuSuffix(suffixBytes).length !== 16) throw new Error('DFU suffix strip failed');
if (stripDfuSuffix(new Uint8Array(20)).length !== 20) throw new Error('non-suffix must be unchanged');
const seg = parseMemoryDescriptor('@Internal Flash  /0x08000000/04*016Kg,01*064Kg,01*128Kg');
if (!seg || seg.segments.length !== 3 || seg.segments[0].start !== 0x08000000) throw new Error('memory descriptor parse failed');
if (seg.segments[2].sectorSize !== 0x20000) throw new Error('128K sector parse failed');

// Simulator computer-keyboard mapping: all 47 physical keys covered, unique positions.
const kmPairs = [
  ['Digit1', 0, 0], ['Equal', 0, 11],
  ['KeyQ', 1, 0], ['BracketRight', 1, 11],
  ['KeyA', 2, 0], ['Backslash', 2, 11],
  ['KeyZ', 3, 0], ['KeyB', 3, 4], ['Space', 3, 5], ['KeyN', 3, 7], ['Slash', 3, 11],
];
for (const [code, row, col] of kmPairs) {
  const pos = KEYBOARD_MAP[code];
  if (!pos || pos.row !== row || pos.col !== col) throw new Error(`keyboard map ${code} -> row ${row} col ${col}`);
}
const mapCodes = Object.keys(KEYBOARD_MAP);
if (mapCodes.length !== 47) throw new Error(`expected 47 keyboard mappings, got ${mapCodes.length}`);
const mapCells = new Set(mapCodes.map((c) => `${KEYBOARD_MAP[c].row},${KEYBOARD_MAP[c].col}`));
if (mapCells.size !== 47) throw new Error('keyboard mapping contains duplicate cells');
console.log('web module smoke tests passed');
