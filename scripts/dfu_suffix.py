#!/usr/bin/env python3
"""Portable subset of dfu-util's dfu-suffix for CSTC40 builds.

QMK appends a 16-byte USB DFU 1.0 suffix to STM32 DFU firmware .bin images by
calling `dfu-suffix -v <vid> -p <pid> -a <file>`. Depending on the host system
the dfu-util package may not be installed, so scripts/lib.sh exports
DFU_SUFFIX=<this script>; it implements the needed CLI with only the Python 3
standard library.

Suffix layout (little-endian fields):
    bcdDevice(2) idProduct(2) idVendor(2) bcdDFU(2) "UFD" bLength(1) dwCRC(4)
dwCRC is the CRC-32 (reflected polynomial 0xEDB88320, initial value 0xFFFFFFFF,
no final XOR) over the whole image followed by the first 12 suffix bytes.
"""

import argparse
import os
import struct
import sys
import zlib

SUFFIX_LEN = 16
SIGNATURE = b"UFD"
DEFAULT_BCD_DFU = 0x0100


def crc32_dfu(data: bytes) -> int:
    return (~zlib.crc32(data)) & 0xFFFFFFFF


def parse_hex16(value: str) -> int:
    text = value.strip().lower()
    if text.startswith("0x"):
        text = text[2:]
    try:
        number = int(text, 16)
    except ValueError:
        raise argparse.ArgumentTypeError(f"invalid hexadecimal value: {value!r}")
    if not 0 <= number <= 0xFFFF:
        raise argparse.ArgumentTypeError(f"value out of 16-bit range: {value!r}")
    return number


def has_suffix(data: bytes) -> bool:
    return len(data) >= SUFFIX_LEN and data[-8:-5] == SIGNATURE and data[-5] == SUFFIX_LEN


def format_fields(vid: int, pid: int, did: int, spec: int) -> bytes:
    return struct.pack("<HHHH", did, pid, vid, spec) + SIGNATURE + bytes([SUFFIX_LEN])


def cmd_add(path: str, vid: int, pid: int, did: int, spec: int) -> int:
    with open(path, "rb") as f:
        data = f.read()
    if has_suffix(data):
        print(f"dfu-suffix: {path} already has a DFU suffix", file=sys.stderr)
        return 1
    if not data:
        print(f"dfu-suffix: {path} is empty", file=sys.stderr)
        return 1
    prefix = format_fields(vid, pid, did, spec)
    crc = crc32_dfu(data + prefix)
    suffix = prefix + struct.pack("<I", crc)
    with open(path, "r+b") as f:
        f.seek(0, os.SEEK_END)
        f.write(suffix)
        f.truncate()
    return 0


def cmd_check(path: str) -> int:
    with open(path, "rb") as f:
        data = f.read()
    if not has_suffix(data):
        print(f"dfu-suffix: {path} has no valid DFU suffix", file=sys.stderr)
        return 1
    suffix = data[-SUFFIX_LEN:]
    did, pid, vid, spec = struct.unpack("<HHHH", suffix[:8])
    expected = struct.unpack("<I", suffix[12:16])[0]
    actual = crc32_dfu(data[:-4])
    if expected != actual:
        print(f"dfu-suffix: CRC mismatch in {path} (expected {expected:08X}, got {actual:08X})", file=sys.stderr)
        return 1
    print(f"The file {path} contains a DFU suffix with the following properties:")
    print(f"BCD device:\t0x{did:04X}")
    print(f"Product ID:\t0x{pid:04X}")
    print(f"Vendor ID:\t0x{vid:04X}")
    print(f"BCD DFU:\t0x{spec:04X}")
    print(f"Length:\t\t{SUFFIX_LEN}")
    print(f"CRC:\t\t0x{expected:08X}")
    return 0


def cmd_delete(path: str) -> int:
    with open(path, "rb") as f:
        data = f.read()
    if not has_suffix(data):
        print(f"dfu-suffix: {path} has no DFU suffix", file=sys.stderr)
        return 1
    with open(path, "r+b") as f:
        f.truncate(len(data) - SUFFIX_LEN)
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(prog="dfu-suffix", add_help=True)
    parser.add_argument("-V", "--version", action="store_true", help="print version and exit")
    parser.add_argument("-a", "--add", metavar="FILE", help="add a DFU suffix to FILE")
    parser.add_argument("-D", "--delete", metavar="FILE", help="delete the DFU suffix from FILE")
    parser.add_argument("-c", "--check", metavar="FILE", help="check FILE's DFU suffix and CRC")
    parser.add_argument("-p", "--pid", type=parse_hex16, default=0xFFFF, help="USB product ID (hex)")
    parser.add_argument("-v", "--vid", type=parse_hex16, default=0xFFFF, help="USB vendor ID (hex)")
    parser.add_argument("-d", "--did", type=parse_hex16, default=0xFFFF, help="USB device ID / bcdDevice (hex)")
    parser.add_argument("-S", "--spec", type=parse_hex16, default=DEFAULT_BCD_DFU, help="DFU specification version (hex)")
    args = parser.parse_args()

    if args.version:
        print("dfu-suffix (cstc40midi bundled Python implementation) 1.0")
        return 0
    actions = [a for a in (args.add, args.delete, args.check) if a is not None]
    if len(actions) != 1:
        parser.print_usage(sys.stderr)
        print("dfu-suffix: specify exactly one of --add, --delete or --check", file=sys.stderr)
        return 2
    try:
        if args.add is not None:
            return cmd_add(args.add, args.vid, args.pid, args.did, args.spec)
        if args.delete is not None:
            return cmd_delete(args.delete)
        return cmd_check(args.check)
    except OSError as exc:
        print(f"dfu-suffix: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
