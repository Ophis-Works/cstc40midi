// Minimal STM32 DfuSe downloader over WebUSB.
// Protocol logic adapted from devanlai/webdfu (dfu.js / dfuse.js, MIT).
// Works for the STM32F402 internal-flash bootloader used by CSTC40 rev1/rev2.

const DFU_DNLOAD = 0x01;
const DFU_GETSTATUS = 0x03;
const DFU_CLRSTATUS = 0x04;
const DFU_GETSTATE = 0x05;
const DFU_ABORT = 0x06;

const DFU_STATUS_OK = 0x00;
const DFU_STATE_DFU_IDLE = 2;
const DFU_STATE_DNLOAD_SYNC = 3;
const DFU_STATE_DNBUSY = 4;
const DFU_STATE_DNLOAD_IDLE = 5;
const DFU_STATE_MANIFEST = 7;
const DFU_STATE_MANIFEST_WAIT_RESET = 8;
const DFU_STATE_ERROR = 10;

const DFLSE_GET_COMMANDS = 0x00;
const DFLSE_SET_ADDRESS = 0x21;
const DFLSE_ERASE_SECTOR = 0x41;

const STM32_DFU_VID = 0x0483;
const STM32_DFU_PID = 0xdf11;
const STM32_FLASH_START = 0x08000000;
const STM32F402_FLASH_SIZE = 0x40000; // 256 KB
const DFU_TRANSFER_SIZE = 2048;

// STM32F402RC: 4 x 16 KB + 1 x 64 KB + 1 x 128 KB.
const FALLBACK_SEGMENTS = [
  { start: 0x08000000, end: 0x08010000, sectorSize: 0x4000, erasable: true, writable: true, readable: true },
  { start: 0x08010000, end: 0x08020000, sectorSize: 0x10000, erasable: true, writable: true, readable: true },
  { start: 0x08020000, end: 0x08040000, sectorSize: 0x20000, erasable: true, writable: true, readable: true },
];

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Strip the 16-byte DFU suffix appended by dfu-suffix (QMK's normal .bin output). */
export function stripDfuSuffix(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const len = bytes.length;
  if (len >= 16) {
    const bLength = bytes[len - 5];
    const isUfd = bytes[len - 8] === 0x55 && bytes[len - 7] === 0x46 && bytes[len - 6] === 0x44;
    if (bLength === 16 && isUfd) {
      return bytes.subarray(0, len - 16);
    }
  }
  return bytes;
}

export function parseMemoryDescriptor(desc) {
  if (!desc || !desc.startsWith('@')) return null;
  const nameEndIndex = desc.indexOf('/');
  if (nameEndIndex === -1) return null;

  const name = desc.substring(1, nameEndIndex).trim();
  const segmentString = desc.substring(nameEndIndex);
  const segments = [];
  const sectorMultipliers = { ' ': 1, B: 1, K: 1024, M: 1048576 };

  const contiguousSegmentRegex = /\/\s*(0x[0-9a-fA-F]{1,8})\s*\/(\s*[0-9]+\s*\*\s*[0-9]+\s?[ BKM]\s*[abcdefg]\s*,?\s*)+/g;
  let contiguous;
  while ((contiguous = contiguousSegmentRegex.exec(segmentString))) {
    const segmentRegex = /([0-9]+)\s*\*\s*([0-9]+)\s?([ BKM])\s*([abcdefg])\s*,?\s*/g;
    let startAddress = parseInt(contiguous[1], 16);
    let match;
    while ((match = segmentRegex.exec(contiguous[0]))) {
      const sectorCount = parseInt(match[1], 10);
      const sectorSize = parseInt(match[2], 10) * sectorMultipliers[match[3]];
      const props = match[4].charCodeAt(0) - 'a'.charCodeAt(0) + 1;
      segments.push({
        start: startAddress,
        end: startAddress + sectorSize * sectorCount,
        sectorSize,
        readable: (props & 0x1) !== 0,
        erasable: (props & 0x2) !== 0,
        writable: (props & 0x4) !== 0,
      });
      startAddress += sectorSize * sectorCount;
    }
  }
  return segments.length ? { name, segments } : null;
}

function findDfuInterface(device) {
  for (const configuration of device.configurations) {
    for (const iface of configuration.interfaces) {
      for (const alternate of iface.alternates) {
        if (alternate.interfaceClass === 0xfe && alternate.interfaceSubclass === 0x01 && (alternate.interfaceProtocol === 0x01 || alternate.interfaceProtocol === 0x02)) {
          return { configuration, interface: iface, alternate };
        }
      }
    }
  }
  return null;
}

class DfuSeDevice {
  constructor(device, settings, segments) {
    this.device = device;
    this.settings = settings;
    this.intfNumber = settings.interface.interfaceNumber;
    this.segments = segments;
  }

  async open() {
    await this.device.open();
    const confValue = this.settings.configuration.configurationValue;
    if (!this.device.configuration || this.device.configuration.configurationValue !== confValue) {
      await this.device.selectConfiguration(confValue);
    }
    const intfNumber = this.intfNumber;
    if (!this.device.configuration.interfaces[intfNumber]?.claimed) {
      await this.device.claimInterface(intfNumber);
    }
    const altSetting = this.settings.alternate.alternateSetting;
    await this.device.selectAlternateInterface(intfNumber, altSetting);
  }

  async close() {
    try {
      await this.device.close();
    } catch {
      /* device may already have rebooted */
    }
  }

  async requestOut(request, data, value = 0) {
    const result = await this.device.controlTransferOut(
      { requestType: 'class', recipient: 'interface', request, value, index: this.intfNumber },
      data,
    );
    if (result.status !== 'ok') throw new Error(`DFU control transfer out failed: ${result.status}`);
    return result.bytesWritten;
  }

  async requestIn(request, length, value = 0) {
    const result = await this.device.controlTransferIn(
      { requestType: 'class', recipient: 'interface', request, value, index: this.intfNumber },
      length,
    );
    if (result.status !== 'ok' || !result.data) throw new Error(`DFU control transfer in failed: ${result.status}`);
    return result.data;
  }

  async getStatus() {
    const data = await this.requestIn(DFU_GETSTATUS, 6);
    return {
      status: data.getUint8(0),
      pollTimeout: data.getUint32(1, true) & 0xffffff,
      state: data.getUint8(4),
    };
  }

  async getState() {
    const data = await this.requestIn(DFU_GETSTATE, 1);
    return data.getUint8(0);
  }

  async clearStatus() {
    await this.requestOut(DFU_CLRSTATUS);
  }

  async abort() {
    await this.requestOut(DFU_ABORT);
  }

  async abortToIdle() {
    await this.abort();
    let state = await this.getState();
    if (state === DFU_STATE_ERROR) {
      await this.clearStatus();
      state = await this.getState();
    }
    if (state !== DFU_STATE_DFU_IDLE) {
      throw new Error(`Failed to return DFU device to idle (state ${state})`);
    }
  }

  download(data, blockNum) {
    return this.requestOut(DFU_DNLOAD, data, blockNum);
  }

  async pollUntil(predicate, timeoutMs = 15000) {
    const deadline = Date.now() + timeoutMs;
    let status = await this.getStatus();
    while (!predicate(status.state) && status.state !== DFU_STATE_ERROR) {
      if (Date.now() > deadline) throw new Error(`DFU poll timeout (state ${status.state})`);
      await delay(Math.max(1, Math.min(status.pollTimeout || 1, 50)));
      status = await this.getStatus();
    }
    return status;
  }

  async dfuseCommand(command, param, len) {
    const payload = new ArrayBuffer(len + 1);
    const view = new DataView(payload);
    view.setUint8(0, command);
    if (len === 1) view.setUint8(1, param);
    else if (len === 4) view.setUint32(1, param, true);
    else throw new Error(`Unsupported DfuSe command length ${len}`);

    await this.download(payload, 0);
    const status = await this.pollUntil((state) => state !== DFU_STATE_DNBUSY);
    if (status.status !== DFU_STATUS_OK) {
      throw new Error(`DfuSe command 0x${command.toString(16)} failed (state ${status.state}, status ${status.status})`);
    }
  }

  getSegment(addr) {
    return this.segments.find((s) => s.start <= addr && addr < s.end) || null;
  }

  async erase(startAddr, length) {
    const endAddr = startAddr + length;
    let addr = startAddr;
    let lastLog = 0;
    while (addr < endAddr) {
      const segment = this.getSegment(addr);
      if (!segment) throw new Error(`Address 0x${addr.toString(16)} outside flash memory map`);
      const sectorIndex = Math.floor((addr - segment.start) / segment.sectorSize);
      const sectorAddr = segment.start + sectorIndex * segment.sectorSize;
      if (segment.erasable) {
        await this.dfuseCommand(DFLSE_ERASE_SECTOR, sectorAddr, 4);
      }
      addr = sectorAddr + segment.sectorSize;
      if (this.onProgress && Date.now() - lastLog > 80) {
        lastLog = Date.now();
        this.onProgress('erase', Math.min(1, (addr - startAddr) / length));
      }
    }
    if (this.onProgress) this.onProgress('erase', 1);
  }

  async write(binary, hooks = {}) {
    const startAddress = STM32_FLASH_START;
    if (binary.length === 0) throw new Error('Empty firmware image');
    if (!this.getSegment(startAddress)) throw new Error('Start address not in flash memory map');
    if (binary.length > STM32F402_FLASH_SIZE) {
      throw new Error(`Firmware is ${binary.length} bytes; STM32F402 flash is ${STM32F402_FLASH_SIZE} bytes`);
    }

    const state = await this.getState();
    if (state !== DFU_STATE_DFU_IDLE) await this.abortToIdle();

    if (hooks.log) hooks.log(`Erasing ${Math.ceil(binary.length / 1024)} KB of flash...`);
    this.onProgress = (phase, fraction) => hooks.progress && hooks.progress(phase, fraction);
    await this.erase(startAddress, binary.length);

    let offset = 0;
    while (offset < binary.length) {
      const chunk = binary.slice(offset, Math.min(offset + DFU_TRANSFER_SIZE, binary.length));
      await this.dfuseCommand(DFLSE_SET_ADDRESS, startAddress + offset, 4);
      const written = await this.download(chunk, 2);
      const status = await this.pollUntil((s) => s === DFU_STATE_DNLOAD_IDLE);
      if (status.status !== DFU_STATUS_OK) {
        throw new Error(`DFU download failed at 0x${(startAddress + offset).toString(16)} (state ${status.state}, status ${status.status})`);
      }
      if (!written) throw new Error('DFU device accepted 0 bytes');
      offset += written;
      if (hooks.progress) hooks.progress('write', Math.min(1, offset / binary.length));
    }

    // DfuSe manifestation: set address pointer, then zero-length DNLOAD.
    try {
      await this.dfuseCommand(DFLSE_SET_ADDRESS, startAddress, 4);
      await this.download(new ArrayBuffer(0), 0);
      try {
        await this.pollUntil((s) => s === DFU_STATE_MANIFEST || s === DFU_STATE_MANIFEST_WAIT_RESET || s === DFU_STATE_DFU_IDLE, 3000);
      } catch {
        /* device may reboot before answering; treat as done below */
      }
    } catch (error) {
      if (hooks.log) hooks.log(`Note: final manifestation status not read (${error.message}); device usually reboots.`);
    }
  }
}

/**
 * Flash a QMK CSTC40 rev1/rev2 firmware .bin (with or without DFU suffix) to an
 * STM32 DFU device selected by the user.
 */
export async function flashStm32Dfu(inputBytes, hooks = {}) {
  if (!navigator.usb) throw new Error('WebUSB is not available in this browser. Use Chrome or Edge over localhost/HTTPS.');
  const log = hooks.log || (() => {});

  const binary = stripDfuSuffix(inputBytes).slice();
  if (binary.length < 256) throw new Error('Firmware file is too small to be a CSTC40 firmware .bin');
  if (binary.length > STM32F402_FLASH_SIZE) {
    throw new Error(`Firmware is ${binary.length} bytes but STM32F402 flash is ${STM32F402_FLASH_SIZE} bytes; wrong revision/file?`);
  }
  const header = new DataView(binary.buffer, binary.byteOffset, 8);
  const stackPtr = header.getUint32(0, true);
  const resetVector = header.getUint32(4, true);
  if (stackPtr < 0x20000000 || stackPtr > 0x20020000 || resetVector < STM32_FLASH_START || resetVector >= STM32_FLASH_START + STM32F402_FLASH_SIZE) {
    throw new Error('File does not look like a CSTC40 STM32 firmware (bad vector table). Use the QMK .bin for rev1/rev2, not .elf or a rev3 .uf2.');
  }

  log('Requesting STM32 DFU USB device (0483:df11)...');
  const device = await navigator.usb.requestDevice({ filters: [{ vendorId: STM32_DFU_VID, productId: STM32_DFU_PID }] });
  log(`Selected USB device: ${device.manufacturerName || ''} ${device.productName || ''}`.trim());

  const settings = findDfuInterface(device);
  if (!settings) {
    throw new Error('Selected USB device has no DFU interface. Is the board in STM32 DFU bootloader mode (lsusb -d 0483:df11)?');
  }

  let memory = parseMemoryDescriptor(settings.alternate.interfaceName);
  if (!memory) {
    log('DFU memory descriptor not exposed by browser; using STM32F402 256 KB flash map.');
    memory = { name: 'STM32F402 internal flash (fallback)', segments: FALLBACK_SEGMENTS };
  }
  log(`DFU target: ${memory.name}`);

  const dfu = new DfuSeDevice(device, settings, memory.segments);
  try {
    await dfu.open();
    log(`Transferring ${binary.length} bytes (${Math.ceil(binary.length / DFU_TRANSFER_SIZE)} blocks of ${DFU_TRANSFER_SIZE} B)...`);
    await dfu.write(binary, hooks);
    log('DFU download + manifestation sent. The board should reboot into the new firmware; if it stays in DFU, unplug/replug it.');
  } finally {
    await dfu.close();
  }
}

export { STM32_DFU_PID, STM32_DFU_VID, STM32F402_FLASH_SIZE };
