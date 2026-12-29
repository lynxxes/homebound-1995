#!/usr/bin/env python3
"""
Slices Sheet 34 (34_Env_Act1_Outskirts_and_Culvert.jpg) into crisp 16x16
modular tiles and alpha-keyed props for the Outskirts & Storm Culvert map.
"""
from __future__ import annotations

from collections import deque
from pathlib import Path
from typing import Dict, Tuple

import numpy as np
from PIL import Image, ImageDraw


def floodfill_black(img: Image.Image, tolerance: int = 22) -> Image.Image:
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    h, w, _ = arr.shape
    rgb = arr[:, :, :3].astype(np.int16)
    cand = np.max(rgb, axis=2) <= tolerance

    vis = np.zeros((h, w), dtype=bool)
    q: deque[Tuple[int, int]] = deque()
    for x in range(w):
        if cand[0, x]:
            vis[0, x] = True
            q.append((0, x))
        if cand[h - 1, x] and not vis[h - 1, x]:
            vis[h - 1, x] = True
            q.append((h - 1, x))
    for y in range(h):
        if cand[y, 0] and not vis[y, 0]:
            vis[y, 0] = True
            q.append((y, 0))
        if cand[y, w - 1] and not vis[y, w - 1]:
            vis[y, w - 1] = True
            q.append((y, w - 1))

    while q:
        cy, cx = q.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not vis[ny, nx] and cand[ny, nx]:
                vis[ny, nx] = True
                q.append((ny, nx))

    arr[vis, 3] = 0
    return Image.fromarray(arr, mode="RGBA")


def trim_and_scale(img: Image.Image, target_h: int) -> Image.Image:
    bbox = img.getbbox()
    if not bbox:
        return Image.new("RGBA", (target_h, target_h), (0, 0, 0, 0))
    cropped = img.crop(bbox)
    cw, ch = cropped.size
    target_w = max(8, int(round(cw * (target_h / ch))))
    return cropped.resize((target_w, target_h), Image.Resampling.NEAREST)


def make_cardboard_box_sprite() -> Image.Image:
    """Create a crisp 16x16 1-bit/2-bit taped 1995 cardboard loot box with amber tape stripe."""
    im = Image.new("RGBA", (16, 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Outer black outline
    d.rectangle([1, 3, 14, 14], fill=(0, 0, 0, 255))
    # Top flaps (light grey)
    d.rectangle([2, 4, 13, 6], fill=(176, 176, 184, 255))
    d.line([2, 7, 13, 7], fill=(0, 0, 0, 255))
    # Front face (mid grey cardboard)
    d.rectangle([2, 8, 13, 13], fill=(122, 122, 130, 255))
    # Vertical packing tape seam (Amber #E09132)
    d.rectangle([7, 4, 8, 11], fill=(224, 145, 50, 255))
    # Shadow line at bottom
    d.line([2, 13, 13, 13], fill=(64, 64, 72, 255))
    return im


def main() -> None:
    s34 = Image.open("drive_assets/Sprites/34_Env_Act1_Outskirts_and_Culvert.jpg").convert("RGB")
    out_tiles = Path("public/assets/sprites/prologue/tiles/outskirts")
    out_props = Path("public/assets/sprites/prologue/props")
    out_tiles.mkdir(parents=True, exist_ok=True)
    out_props.mkdir(parents=True, exist_ok=True)

    # 1. Modular 16x16 Outskirts Tiles
    tiles: Dict[str, Tuple[int, int, int, int]] = {
        "grass_plain": (1263, 30, 1313, 80),
        "grass_tuft0": (1133, 30, 1183, 80),
        "grass_tuft1": (1197, 30, 1247, 80),
        "dirt_mid": (995, 96, 1045, 146),
        "dirt_v": (995, 30, 1045, 80),
        "dirt_h": (929, 96, 979, 146),
        "water_mid": (995, 238, 1043, 286),
        "water_sparkle": (995, 302, 1043, 350),
        "water_bank_l": (929, 236, 979, 286),
        "water_bank_r": (1059, 236, 1109, 286),
        "puddle_0": (1133, 236, 1183, 286),
        "puddle_1": (1263, 236, 1313, 286),
        "cliff_0": (1133, 302, 1183, 352),
        "cliff_1": (1197, 302, 1247, 350),
        "bridge_h": (995, 380, 1045, 428),
        "bridge_v": (1197, 378, 1247, 428),
    }
    for name, box in tiles.items():
        t = s34.crop(box).resize((16, 16), Image.Resampling.NEAREST)
        t.save(out_tiles / f"{name}.png", format="PNG")

    # 2. Outskirts Props from right-hand black-key sheet
    props: Dict[str, Tuple[Tuple[int, int, int, int], int]] = {
        "outskirts_pine_a": ((924, 464, 1050, 602), 46),
        "outskirts_pine_b": ((1072, 460, 1198, 590), 44),
        "outskirts_stump": ((1232, 504, 1294, 550), 16),
        "outskirts_sign": ((1074, 608, 1122, 662), 22),
        "outskirts_barrel": ((1150, 604, 1192, 662), 22),
        "camp_lantern": ((1248, 616, 1278, 662), 20),
        "outskirts_rocks": ((1068, 680, 1124, 724), 15),
        "outskirts_puddle": ((1148, 682, 1230, 724), 16),
    }
    for name, (box, th) in props.items():
        cut = floodfill_black(s34.crop(box), tolerance=22)
        trim_and_scale(cut, th).save(out_props / f"{name}.png", format="PNG")

    # 3. Storm Culvert Concrete Headwall & Tunnel Mouth (from Sheet 34 left diorama)
    culvert_crop = s34.crop((164, 136, 318, 282)).resize((64, 60), Image.Resampling.NEAREST)
    culvert_crop.convert("RGBA").save(out_props / "storm_culvert_mouth.png", format="PNG")

    # 4. Crisp 1995 Cardboard Loot Box prop
    make_cardboard_box_sprite().save(out_props / "cardboard_box.png", format="PNG")

    print(f"[+] Sliced {len(tiles)} Outskirts tiles + {len(props) + 2} props from Sheet 34")


if __name__ == "__main__":
    main()
