#!/usr/bin/env python3
"""
Packs all Homebound battle sprites (all enemies/bosses + party battle poses +
cleaned VFX sprites) into a single lossless RGBA texture atlas:
  - public/assets/sprites/battle/battle_atlas.png
  - src/data/battle_atlas.json
"""
from __future__ import annotations

import json
from pathlib import Path
from typing import Dict, List, Tuple

import numpy as np
from PIL import Image


def clean_vfx_sprite(name: str, im: Image.Image) -> Image.Image:
    """Trim stray top-border label pixels from Sheet 25 VFX cells."""
    arr = np.array(im.convert("RGBA"))
    h, w, _ = arr.shape
    # Clear top 10px label strip where Sheet 25 headers bled into cell top
    arr[:10, :, 3] = 0
    if name == "vfx_cassette_soul":
        # Keep only the central amber cassette-heart icon (remove adjacent mini shield/note)
        arr[:, :13, 3] = 0
        arr[:, 48:, 3] = 0
        arr[:24, :, 3] = 0
    cleaned = Image.fromarray(arr, mode="RGBA")
    bbox = cleaned.getbbox()
    if bbox:
        return cleaned.crop(bbox)
    return cleaned


def main() -> None:
    assets_root = Path("public/assets")
    sources: List[Tuple[str, Path]] = []

    search_dirs = [
        assets_root / "sprites/party/battle",
        assets_root / "sprites/enemies/common",
        assets_root / "sprites/enemies/bosses",
        assets_root / "sprites/enemies/midbosses",
        assets_root / "sprites/enemies/vault",
        assets_root / "sprites/enemies/ex",
    ]

    for d in search_dirs:
        if not d.exists():
            continue
        for p in sorted(d.glob("*.png")):
            rel = str(p.relative_to(assets_root)).replace("\\", "/")
            sources.append((rel, p))

    entries = []
    for rel, path in sources:
        im = Image.open(path).convert("RGBA")
        if path.stem.startswith("vfx_"):
            im = clean_vfx_sprite(path.stem, im)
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

    out_png = assets_root / "sprites/battle/battle_atlas.png"
    out_json = Path("src/data/battle_atlas.json")
    out_png.parent.mkdir(parents=True, exist_ok=True)
    out_json.parent.mkdir(parents=True, exist_ok=True)

    atlas.save(out_png, format="PNG", optimize=True)
    import hashlib
    ver = hashlib.sha256(out_png.read_bytes()).hexdigest()[:10]
    out_json.write_text(
        json.dumps(
            {
                "image": "sprites/battle/battle_atlas.png",
                "version": ver,
                "width": atlas_w,
                "height": atlas_h,
                "frames": frames,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"[+] Packed {len(frames)} battle sprites into {out_png} ({atlas_w}x{atlas_h}, v={ver}) + {out_json}")


if __name__ == "__main__":
    main()
