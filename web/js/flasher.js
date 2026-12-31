// Browser-side firmware flashing helpers for CSTC40.
//
// Browser flashing transports:
//   rev1/rev2 (STM32 DFU, USB ID 0483:df11) -> WebUSB DfuSe downloader
//   rev3 (tinyuf2, UF2 mass-storage drive)  -> File System Access API

import { flashStm32Dfu, stripDfuSuffix } from './dfu.js';

export const REVISIONS = ['rev1', 'rev2', 'rev3'];

const UF2_MAGIC_START0 = 0x0a324655;

export function detectRevFromFilename(name) {
  const lower = String(name || '').toLowerCase();
  const m = lower.match(/rev(?:ision)?[_-]?([123])(?:\b|[_-]|$)/);
  if (m) return `rev${m[1]}`;
  if (lower.endsWith('.uf2')) return 'rev3';
  return '';
}

export function validateFirmwareForRevision(file, rev) {
  if (!REVISIONS.includes(rev)) throw new Error(`Unknown revision "${rev}"`);
  const name = file.name.toLowerCase();
  if (rev === 'rev3') {
    if (!name.endsWith('.uf2')) throw new Error('rev3 uses tinyuf2: upload the QMK .uf2 file, not a .bin.');
  } else if (!name.endsWith('.bin')) {
    throw new Error(`${rev} uses stm32-dfu: upload the QMK .bin file, not a .uf2.`);
  }
  if (file.size === 0) throw new Error('Firmware file is empty');
}

async function fileBytes(file) {
  return new Uint8Array(await file.arrayBuffer());
}

function validateUf2(bytes) {
  if (bytes.length < 512 || bytes.length % 512 !== 0) {
    throw new Error('Not a valid .uf2 file (size must be a non-zero multiple of 512 bytes).');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== UF2_MAGIC_START0) {
    throw new Error('Not a valid .uf2 file (bad magic number).');
  }
}

async function flashUf2(file, hooks = {}) {
  const log = hooks.log || (() => {});
  if (typeof window.showDirectoryPicker !== 'function') {
    throw new Error(
      'This browser has no File System Access API. Use Chrome/Edge, or manually copy the .uf2 to the UF2 drive that appears when rev3 is in bootloader mode.',
    );
  }
  const bytes = await fileBytes(file);
  validateUf2(bytes);
  if (hooks.progress) hooks.progress('write', 0);

  log('Choose the UF2 bootloader drive (it must contain INFO_UF2.TXT)...');
  const directory = await window.showDirectoryPicker({ id: 'cstc40-uf2', mode: 'readwrite' });

  let looksLikeUf2 = false;
  try {
    await directory.getFileHandle('INFO_UF2.TXT');
    looksLikeUf2 = true;
  } catch {
    /* not a UF2 drive */
  }
  if (!looksLikeUf2) {
    throw new Error('Selected folder does not contain INFO_UF2.TXT. Select the UF2 drive that appears when the board is in tinyuf2 bootloader mode.');
  }

  log(`Writing ${file.name} (${bytes.length} bytes) to UF2 drive as firmware.uf2...`);
  const target = await directory.getFileHandle('firmware.uf2', { create: true });
  const writable = await target.createWritable();
  try {
    await writable.write(file);
    await writable.close();
  } catch (error) {
    try {
      await writable.abort();
    } catch {
      /* ignore */
    }
    throw error;
  }
  if (hooks.progress) hooks.progress('write', 1);
  log('UF2 written. The tinyuf2 bootloader should reboot the board into the new firmware.');
}

/**
 * Flash an uploaded firmware file to the selected revision.
 * @param {File} file uploaded .bin (rev1/rev2) or .uf2 (rev3)
 * @param {'rev1'|'rev2'|'rev3'} rev selected board revision
 * @param {{log?: (msg: string) => void, progress?: (phase: 'erase'|'write', fraction: number) => void}} hooks
 */
export async function flashFirmwareFile(file, rev, hooks = {}) {
  validateFirmwareForRevision(file, rev);
  const log = hooks.log || (() => {});
  const bytes = await fileBytes(file);

  if (rev === 'rev3') {
    log(`Flashing rev3 (tinyuf2) with ${file.name}`);
    await flashUf2(file, hooks);
    return;
  }

  log(`Flashing ${rev} (STM32 DFU) with ${file.name}`);
  const cleanLength = stripDfuSuffix(bytes).length;
  log(`Firmware payload: ${cleanLength} bytes${bytes.length !== cleanLength ? ' (stripped 16-byte DFU suffix)' : ''}`);
  if (!navigator.usb) {
    throw new Error('WebUSB is not available. Use Chrome or Edge over localhost/HTTPS.');
  }
  await flashStm32Dfu(bytes, hooks);
}

export function browserSupport() {
  return {
    webusb: typeof navigator !== 'undefined' && !!navigator.usb,
    directoryPicker: typeof window !== 'undefined' && typeof window.showDirectoryPicker === 'function',
    webMidi: typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function',
  };
}
