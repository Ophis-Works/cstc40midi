#!/usr/bin/env python3
"""Audit a compiled CSTC40 MIDI firmware image for a MIDI-only USB device.

Accepts a raw .bin or a UF2 file. Scans for the USB configuration descriptor
and verifies that the device exposes only the USB Audio/MIDI function:
  - exactly one IAD, 2 interfaces (Audio Control + MIDI Streaming)
  - no HID interface (class 0x03), no HID descriptor (0x21), no HID report (0x22)
  - exactly one bulk IN and one bulk OUT endpoint; no interrupt endpoints
  - product string "CSTC40 MIDI"
"""

import sys
from pathlib import Path

UF2_MAGIC_START0 = 0x0A324655
UF2_MAGIC_START1 = 0x9E5D5157
UF2_MAGIC_END = 0x0AB16F30


def decode_uf2(data: bytes) -> bytes:
    if len(data) % 512 != 0:
        raise SystemExit("error: UF2 length is not a multiple of 512 bytes")
    blocks = {}
    total = None
    for off in range(0, len(data), 512):
        block = data[off : off + 512]
        m0, m1, _flags, addr, size, num, num_blocks, _family = (
            int.from_bytes(block[i : i + 4], "little") for i in range(0, 32, 4)
        )
        if m0 != UF2_MAGIC_START0 or m1 != UF2_MAGIC_START1:
            raise SystemExit(f"error: bad UF2 block magic at offset {off}")
        if int.from_bytes(block[508:512], "little") != UF2_MAGIC_END:
            raise SystemExit(f"error: bad UF2 end magic at offset {off}")
        if size > 476 or num >= num_blocks:
            raise SystemExit(f"error: invalid UF2 block header at offset {off}")
        if total is None:
            total = num_blocks
        elif total != num_blocks:
            raise SystemExit("error: inconsistent UF2 block count")
        blocks[num] = (addr, block[32 : 32 + size])
    if len(blocks) != total:
        raise SystemExit("error: missing UF2 blocks")
    out = bytearray()
    expected_addr = None
    for num in range(total):
        addr, payload = blocks[num]
        if expected_addr is not None and addr != expected_addr:
            raise SystemExit("error: non-contiguous UF2 payload")
        out.extend(payload)
        expected_addr = addr + len(payload)
    return bytes(out)


def parse_config_descriptor(data: bytes, start: int, total: int):
    """Parse a configuration descriptor set; return (interfaces, endpoints, classes) or None."""
    pos = start
    end = start + total
    if end > len(data):
        return None
    if data[start] != 9 or data[start + 1] != 0x02:
        return None
    descs = []
    while pos < end:
        if pos + 2 > end:
            return None
        blen = data[pos]
        btype = data[pos + 1]
        if blen < 2 or pos + blen > end:
            return None
        descs.append((btype, data[pos : pos + blen]))
        pos += blen
    if pos != end:
        return None
    return descs


def find_config_descriptor(data: bytes):
    """Find the single valid USB configuration descriptor set in the image."""
    candidates = []
    for i in range(len(data) - 9):
        if data[i] != 9 or data[i + 1] != 0x02:
            continue
        total = int.from_bytes(data[i + 2 : i + 4], "little")
        num_interfaces = data[i + 4]
        config_value = data[i + 5]
        if not (9 <= total <= 512) or not (1 <= num_interfaces <= 8) or config_value != 1:
            continue
        if (data[i + 7] & 0x80) == 0:  # reserved bit must be set
            continue
        parsed = parse_config_descriptor(data, i, total)
        if parsed is None:
            continue
        btypes = [t for t, _ in parsed]
        # Require an interface descriptor and end with endpoint/data descriptors.
        if 0x04 not in btypes:
            continue
        candidates.append((i, total, num_interfaces, parsed))
    # De-duplicate overlapping parses (same descriptor header matched at same offset only).
    seen = set()
    unique = []
    for cand in candidates:
        key = (cand[0], cand[1])
        if key not in seen:
            seen.add(key)
            unique.append(cand)
    return unique


def main() -> int:
    if len(sys.argv) != 2:
        print(f"usage: {sys.argv[0]} <firmware.bin|firmware.uf2>", file=sys.stderr)
        return 2
    path = Path(sys.argv[1])
    raw = path.read_bytes()
    data = decode_uf2(raw) if raw[:4] == UF2_MAGIC_START0.to_bytes(4, "little") else raw

    matches = find_config_descriptor(data)
    if len(matches) != 1:
        print(f"error: expected exactly one USB configuration descriptor in {path}, found {len(matches)}", file=sys.stderr)
        return 1
    start, total, num_interfaces, descs = matches[0]

    errors = []
    interfaces = []
    endpoints = []
    iads = []
    hid_descriptors = []
    for btype, body in descs:
        if btype == 0x0B:
            iads.append(body)
        elif btype == 0x04:
            interfaces.append(body)
        elif btype == 0x05:
            endpoints.append(body)
        elif btype in (0x21, 0x22):
            hid_descriptors.append(btype)

    if num_interfaces != 2 or len(interfaces) != 2:
        errors.append(f"expected 2 interfaces, got bNumInterfaces={num_interfaces}, interface descriptors={len(interfaces)}")
    if len(iads) != 1:
        errors.append(f"expected 1 interface association (IAD), got {len(iads)}")
    else:
        iad = iads[0]
        if len(iad) < 8 or iad[2] != 0 or iad[3] != 2 or iad[4] != 0x01:
            errors.append("IAD is not an Audio function covering interfaces 0..1")
    for body in interfaces:
        iface = body[2]
        alt = body[3]
        cls, subcls, proto = body[5], body[6], body[7]
        if cls == 0x03:
            errors.append(f"interface {iface} is HID (keyboard/mouse) - not MIDI-only")
        elif not (cls == 0x01 and ((subcls == 0x01 and proto == 0) or (subcls == 0x03 and proto == 0))):
            errors.append(f"unexpected interface {iface} class/subclass/protocol {cls:#04x}/{subcls:#04x}/{proto:#04x}")
        if alt != 0:
            errors.append(f"unexpected alternate setting {alt} on interface {iface}")
    classes = sorted(body[6] for body in interfaces)
    if classes != [0x01, 0x03]:
        errors.append(f"interfaces are not Audio Control + MIDI Streaming (subclasses {classes})")
    if hid_descriptors:
        errors.append(f"found HID descriptors in configuration: {hid_descriptors}")
    for body in endpoints:
        addr = body[2]
        attrs = body[3] & 0x03
        if attrs != 0x02:
            errors.append(f"endpoint {addr:#04x} is not bulk (attributes {attrs}) - keyboard/control endpoint present")
        if int.from_bytes(body[4:6], "little") != 64:
            errors.append(f"endpoint {addr:#04x} packet size is not 64 bytes")
    in_eps = [body for body in endpoints if body[2] & 0x80]
    out_eps = [body for body in endpoints if not (body[2] & 0x80)]
    if len(endpoints) != 2 or len(in_eps) != 1 or len(out_eps) != 1:
        errors.append(
            f"expected exactly 1 bulk IN + 1 bulk OUT endpoint, got {[hex(body[2]) for body in endpoints]}"
        )

    product = "CSTC40 MIDI".encode("utf-16le")
    if product not in data:
        errors.append('product string "CSTC40 MIDI" not found in image')

    if errors:
        print(f"FAIL: {path} is not a MIDI-only USB device:", file=sys.stderr)
        for err in errors:
            print(f"  - {err}", file=sys.stderr)
        return 1
    print(f"  ok: {path.name}: MIDI-only USB device (2 interfaces: Audio Control + MIDI Streaming, bulk endpoints only, no HID keyboard)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
