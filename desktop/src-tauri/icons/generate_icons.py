#!/usr/bin/env python3
"""Regenerate the Tauri icon set from a single geometric mark.

Why a generator instead of committed-only binaries: the icons are ours, so they
must be reproducible and reviewable. A PNG blob in a PR cannot be reviewed; this
script can. It has **no third-party dependency** — Pillow is not installed on the
build machine, and asking a packaging step to install it just to draw a rounded
square would be absurd.

Outputs (all consumed by ``tauri.conf.json`` → ``bundle.icon``):

   32x32.png  128x128.png  128x128@2x.png  icon.png  icon.ico  icon.icns

Run from anywhere:

    python desktop/src-tauri/icons/generate_icons.py
"""

from __future__ import annotations

import math
import struct
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent

# Brand: deep indigo plate, warm accent spark. Kept in one place so a future
# rebrand is a one-line change rather than a re-export from a design tool.
BG_TOP = (32, 34, 58)
BG_BOTTOM = (18, 19, 34)
SPARK = (255, 176, 84)
SPARK_CORE = (255, 226, 186)

#: (filename, edge in pixels) — sizes Tauri's bundlers ask for.
PNG_SIZES = [
    ("32x32.png", 32),
    ("128x128.png", 128),
    ("128x128@2x.png", 256),
    ("icon.png", 512),
]


def _rounded_rect_coverage(x: float, y: float, size: int, radius: float) -> float:
    """Anti-aliased coverage of a rounded square at a sample point."""
    inset = size * 0.055
    left, top = inset, inset
    right, bottom = size - inset, size - inset
    if x < left or x > right or y < top or y > bottom:
        return 0.0
    # Distance to the rounded corner centres, measured only inside the corners.
    cx = min(max(x, left + radius), right - radius)
    cy = min(max(y, top + radius), bottom - radius)
    distance = math.hypot(x - cx, y - cy)
    if distance <= radius:
        return 1.0
    return max(0.0, 1.0 - (distance - radius))


def _spark_coverage(x: float, y: float, size: int) -> float:
    """The mark: a four-point star plus a smaller companion, as a soft mask."""
    cx = cy = size / 2.0
    # Normalised coordinates in [-1, 1].
    nx = (x - cx) / (size * 0.5)
    ny = (y - cy) / (size * 0.5)
    # Four-point star: |x|^p + |y|^p <= r, with a high exponent for sharp tips.
    # The radius is deliberately < 1 so the tips stay inside the plate instead of
    # being clipped by the rounded edge.
    big = (abs(nx) ** 0.62 + abs(ny) ** 0.62) <= 0.80
    # Companion spark, lower right.
    mx = (x - size * 0.68) / (size * 0.5)
    my = (y - size * 0.70) / (size * 0.5)
    small = (abs(mx) ** 0.62 + abs(my) ** 0.62) <= 0.22
    if big:
        # Brighter towards the centre so the mark reads at 32 px.
        depth = max(0.0, 1.0 - (abs(nx) + abs(ny)) / 2.0)
        return min(1.0, 0.72 + 0.28 * depth)
    if small:
        return 0.85
    return 0.0


def render(size: int, samples: int = 4) -> bytes:
    """Render one RGBA frame; ``samples`` × ``samples`` supersampling per pixel."""
    radius = size * 0.225
    rows = []
    for py in range(size):
        row = bytearray()
        for px in range(size):
            bg_acc = 0.0
            spark_acc = 0.0
            for sy in range(samples):
                for sx in range(samples):
                    x = px + (sx + 0.5) / samples
                    y = py + (sy + 0.5) / samples
                    plate = _rounded_rect_coverage(x, y, size, radius)
                    bg_acc += plate
                    spark_acc += plate * _spark_coverage(x, y, size)
            total = samples * samples
            plate_alpha = bg_acc / total
            spark_alpha = spark_acc / total
            # Vertical gradient across the plate.
            t = py / max(1, size - 1)
            base = tuple(
                int(round(BG_TOP[i] * (1 - t) + BG_BOTTOM[i] * t)) for i in range(3)
            )
            core = _spark_core_mix(spark_alpha / plate_alpha) if plate_alpha > 0 else 0.0
            colour = tuple(
                int(round(base[i] * (1 - core) + _mix(SPARK, SPARK_CORE, core)[i] * core))
                for i in range(3)
            )
            row.extend(
                (
                    colour[0],
                    colour[1],
                    colour[2],
                    int(round(plate_alpha * 255)),
                )
            )
        rows.append(bytes(row))
    return _encode_png(size, size, rows)


def _spark_core_mix(ratio: float) -> float:
    return max(0.0, min(1.0, ratio / 0.95))


def _mix(a: tuple[int, int, int], b: tuple[int, int, int], t: float) -> tuple[int, int, int]:
    return tuple(int(round(a[i] * (1 - t) + b[i] * t)) for i in range(3))  # type: ignore[return-value]


def _encode_png(width: int, height: int, rows: list[bytes]) -> bytes:
    raw = b"".join(b"\x00" + row for row in rows)  # filter type 0 per scanline

    def chunk(tag: bytes, data: bytes) -> bytes:
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        )

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def _ico(png: bytes, size: int) -> bytes:
    """A single-image ICO. Vista+ accepts a PNG payload directly."""
    header = struct.pack("<HHH", 0, 1, 1)
    # 0 in the width/height byte means 256.
    dimension = 0 if size >= 256 else size
    entry = struct.pack(
        "<BBBBHHII",
        dimension,
        dimension,
        0,
        0,
        1,
        32,
        len(png),
        6 + 16,
    )
    return header + entry + png


def _icns(entries: list[tuple[bytes, bytes]]) -> bytes:
    """An .icns container holding the given (type, png) entries."""
    body = b"".join(tag + struct.pack(">I", len(data) + 8) + data for tag, data in entries)
    return b"icns" + struct.pack(">I", len(body) + 8) + body


def main() -> int:
    rendered: dict[int, bytes] = {}
    for name, size in PNG_SIZES:
        png = render(size)
        (ROOT / name).write_bytes(png)
        rendered[size] = png
        print(f"wrote {name} ({len(png)} bytes)")

    # 256 px for the .ico (Windows prefers <=256 in one image).
    ico_source = rendered.get(256) or render(256)
    (ROOT / "icon.ico").write_bytes(_ico(ico_source, 256))
    print("wrote icon.ico")

    # .icns types: ic07=128, ic08=256, ic09=512, ic11=32(@2x), ic12=64, ic13=256(@2x)
    icns = _icns(
        [
            (b"ic07", rendered[128]),
            (b"ic08", rendered[256]),
            (b"ic09", render(512)),
            (b"ic11", render(32)),
        ]
    )
    (ROOT / "icon.icns").write_bytes(icns)
    print("wrote icon.icns")
    return 0


if __name__ == "__main__":
    sys.exit(main())
