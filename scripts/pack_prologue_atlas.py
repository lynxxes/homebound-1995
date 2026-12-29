#!/usr/bin/env python3
"""
Packs all Milestone 2 Prologue sprites (characters, 1-bit portraits, 16x16 tiles,
props, building facades, and item/equipment icons) into a single lossless RGBA
texture atlas (`public/assets/sprites/prologue/prologue_atlas.png`) plus
`src/data/prologue_atlas.json` so the entire Prologue renders from ONE HTTP
request with zero burst throttling or pop-in.
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

from PIL import Image


def main() -> None:
    assets_root = Path("public/assets")
    sources: List[Tuple[str, Path]] = []

    search_dirs = [
        assets_root / "sprites/prologue/chars",
        assets_root / "sprites/prologue/tiles/interior",
        assets_root / "sprites/prologue/tiles/oakhaven",
        assets_root / "sprites/prologue/tiles/outskirts",
        assets_root / "sprites/prologue/props",
        assets_root / "sprites/icons/equipment",
        assets_root / "sprites/icons/items",
    ]

    for d in search_dirs:
        if not d.exists():
            continue
        for p in sorted(d.glob("*.png")):
            rel = str(p.relative_to(assets_root)).replace("\\", "/")
            sources.append((rel, p))

    # Load images and sort tallest-first for compact shelf packing
    entries = []
    for rel, path in sources:
        im = Image.open(path).convert("RGBA")
        entries.append((rel, im, im.width, im.height))
    entries.sort(key=lambda e: (-e[3], -e[2], e[0]))

    atlas_w = 1024
    pad = 2
    x = pad
    y = pad
    row_h = 0
    placements: List[Tuple[str, Image.Image, int, int, int, int]] = []

    for rel, im, w, h in entries:
        if x + w + pad > atlas_w:
            x = pad
            y += row_h + pad
            row_h = 0
        placements.append((rel, im, x, y, w, h))
        x += w + pad
        if h > row_h:
            row_h = h

    atlas_h = y + row_h + pad
    atlas = Image.new("RGBA", (atlas_w, atlas_h), (0, 0, 0, 0))
    frames: Dict[str, Dict[str, int]] = {}

    for rel, im, px, py, w, h in placements:
        atlas.paste(im, (px, py))
        frames[rel] = {"x": px, "y": py, "w": w, "h": h}

    out_png = assets_root / "sprites/prologue/prologue_atlas.png"
    out_json = Path("src/data/prologue_atlas.json")
    out_png.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)

    atlas.save(out_png, format="PNG", optimize=True)
    import hashlib
    ver = hashlib.sha256(out_png.read_bytes()).hexdigest()[:10]
    out_json.write_text(
        json.dumps(
            {
                "image": "sprites/prologue/prologue_atlas.png",
                "version": ver,
                "width": atlas_w,
                "height": atlas_h,
                "frames": frames,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"[+] Packed {len(frames)} sprites into {out_png} ({atlas_w}x{atlas_h}, v={ver}) + {out_json}")


if __name__ == "__main__":
    main()
