#!/usr/bin/env python3
"""
Slices Volume 1 Prologue characters, 1-bit portraits, 16x16 tiles, and props
from the Homebound Drive sheets with corner-sampled alpha floodfill so
light-grey character sheets and pitch-black prop/tile sheets key cleanly.
"""
from __future__ import annotations

from collections import deque
from pathlib import Path
from typing import Dict, Tuple

import numpy as np
from PIL import Image


def floodfill_corner_bg(img: Image.Image, tolerance: int = 30) -> Image.Image:
    """Remove exterior background matching the cell's own corner RGB."""
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    h, w, _ = arr.shape
    rgb = arr[:, :, :3].astype(np.int16)

    corners = np.array([
        rgb[1, 1],
        rgb[1, w - 2],
        rgb[h - 2, 1],
        rgb[h - 2, w - 2],
    ])
    bg = np.median(corners, axis=0)
    dist = np.max(np.abs(rgb - bg), axis=2)
    cand = dist <= tolerance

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


def floodfill_black(img: Image.Image, tolerance: int = 24) -> Image.Image:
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


def slice_grid_2x4(
    sheet_path: Path,
    out_dir: Path,
    names: list[Tuple[str, bool]],  # (name, is_portrait)
    sprite_h: int = 24,
    portrait_size: int = 44,
) -> None:
    im = Image.open(sheet_path).convert("RGB")
    cell_w = im.width / 4
    cell_h = im.height / 2
    out_dir.mkdir(parents=True, exist_ok=True)
    for idx, (name, is_portrait) in enumerate(names):
        r, c = divmod(idx, 4)
        box = (
            int(round(c * cell_w)),
            int(round(r * cell_h)),
            int(round((c + 1) * cell_w)),
            int(round((r + 1) * cell_h)),
        )
        cell = im.crop(box)
        keyed = floodfill_corner_bg(cell, tolerance=30)
        bbox = keyed.getbbox()
        if not bbox:
            continue
        cropped = keyed.crop(bbox)
        if is_portrait:
            out = cropped.resize((portrait_size, portrait_size), Image.Resampling.NEAREST)
        else:
            out = trim_and_scale(cropped, sprite_h)
        out.save(out_dir / f"{name}.png", format="PNG")


def main() -> None:
    sprites_in = Path("drive_assets/Sprites")
    out_root = Path("public/assets/sprites/prologue")

    # 1. Characters & 1-bit Portraits
    chars_dir = out_root / "chars"
    slice_grid_2x4(
        sprites_in / "01_Sam_Mercer_Sprites.jpg",
        chars_dir,
        [
            ("sam_down", False),
            ("sam_up", False),
            ("sam_left", False),
            ("sam_right", False),
            ("sam_bat", False),
            ("sam_walkie", False),
            ("sam_jacket", False),
            ("sam_portrait", True),
        ],
        sprite_h=24,
    )
    slice_grid_2x4(
        sprites_in / "02_Danny_Mercer_Sprites.jpg",
        chars_dir,
        [
            ("danny_down", False),
            ("danny_up", False),
            ("danny_left", False),
            ("danny_right", False),
            ("danny_guitar", False),
            ("danny_chain", False),
            ("danny_static", False),
            ("danny_portrait", True),
        ],
        sprite_h=27,
    )
    slice_grid_2x4(
        sprites_in / "08_NPCs_Oakhaven_Prologue.jpg",
        chars_dir,
        [
            ("mom_idle", False),
            ("dad_idle", False),
            ("travis_idle", False),
            ("gabe_idle", False),
            ("mom_portrait", True),
            ("dad_portrait", True),
            ("travis_portrait", True),
            ("gabe_portrait", True),
        ],
        sprite_h=26,
    )
    slice_grid_2x4(
        sprites_in / "11_NPCs_Townsfolk_and_Outskirts.jpg",
        chars_dir,
        [
            ("diner_clerk_idle", False),
            ("baseball_kid_idle", False),
            ("drift_ghost_idle", False),
            ("headphones_teen_idle", False),
            ("diner_clerk_portrait", True),
            ("baseball_kid_portrait", True),
            ("drift_ghost_portrait", True),
            ("headphones_teen_portrait", True),
        ],
        sprite_h=26,
    )
    print(f"[+] Sliced character & portrait sprites into {chars_dir}")

    # 2. Modular 16x16 Tiles from Sheet 33 (Oakhaven Town)
    s33 = Image.open(sprites_in / "33_Env_Prologue_Oakhaven_Town.jpg").convert("RGB")
    oak_tiles_dir = out_root / "tiles/oakhaven"
    oak_tiles_dir.mkdir(parents=True, exist_ok=True)
    oak_tiles: Dict[str, Tuple[int, int, int, int]] = {
        "grass_0": (908, 28, 978, 100),
        "grass_1": (992, 28, 1064, 100),
        "asphalt": (1078, 28, 1148, 98),
        "road_v": (1162, 28, 1232, 100),
        "road_h": (1162, 28, 1232, 100),  # rotated 90 deg below
        "sidewalk_top": (908, 116, 978, 186),
        "sidewalk_curb": (992, 116, 1064, 186),
        "sidewalk_plain": (1078, 116, 1148, 186),
        "dirt_0": (908, 202, 978, 272),
        "dirt_1": (992, 202, 1064, 272),
        "brick": (1162, 406, 1232, 464),
        "roof": (908, 306, 978, 376),
    }
    for name, box in oak_tiles.items():
        tile = s33.crop(box)
        if name == "road_h":
            tile = tile.rotate(90, expand=False)
        tile = tile.resize((16, 16), Image.Resampling.NEAREST)
        tile.save(oak_tiles_dir / f"{name}.png", format="PNG")

    # Transparent fence tiles from Sheet 33
    for name, box in [
        ("chain_fence", (1076, 214, 1152, 264)),
        ("picket_fence", (1242, 216, 1322, 262)),
    ]:
        t = floodfill_black(s33.crop(box), tolerance=26)
        t = t.resize((16, 16), Image.Resampling.NEAREST)
        t.save(oak_tiles_dir / f"{name}.png", format="PNG")

    # 3. Modular 16x16 Tiles from Sheet 41 (Mercer House & Diner Interiors)
    s41 = Image.open(sprites_in / "41_Tileset_Interiors_Mercer_House_Diner_Pawn.jpg").convert("RGB")
    int_tiles_dir = out_root / "tiles/interior"
    int_tiles_dir.mkdir(parents=True, exist_ok=True)
    int_tiles: Dict[str, Tuple[int, int, int, int]] = {
        "wood_h": (799, 44, 859, 104),
        "wood_v": (873, 44, 933, 104),
        "wood_worn": (1021, 44, 1083, 104),
        "checker": (799, 120, 859, 180),
        "kitchen_tile": (1097, 120, 1157, 180),
        "rug": (799, 198, 859, 258),
        "carpet_dark": (873, 198, 933, 258),
        "wall_wood": (799, 274, 859, 334),
        "wall_stripe": (873, 274, 933, 334),
        "wall_plaster": (1097, 274, 1157, 334),
        "door_open": (799, 352, 859, 412),
        "door_closed": (873, 352, 933, 412),
        "window_warm": (1097, 352, 1157, 412),
        "stairs": (1171, 352, 1231, 412),
    }
    for name, box in int_tiles.items():
        tile = s41.crop(box).resize((16, 16), Image.Resampling.NEAREST)
        tile.save(int_tiles_dir / f"{name}.png", format="PNG")

    # 4. Crisp Props & Building Facades from Sheets 33 & 41
    props_dir = out_root / "props"
    props_dir.mkdir(parents=True, exist_ok=True)

    # Sheet 33 outdoor props (bbox, target_h)
    oak_props: Dict[str, Tuple[Tuple[int, int, int, int], int]] = {
        "payphone": ((918, 510, 964, 604), 30),
        "mailbox": ((976, 542, 1002, 602), 18),
        "trashcan": ((1050, 556, 1088, 604), 16),
        "streetlamp": ((1090, 498, 1116, 602), 40),
        "bench": ((1118, 550, 1190, 604), 18),
        "stop_sign": ((1188, 518, 1228, 602), 28),
        "hydrant": ((1228, 554, 1260, 604), 16),
        "utility_pole": ((1262, 506, 1322, 676), 56),
        "tree_bare": ((904, 608, 988, 734), 44),
        "tree_pine": ((984, 612, 1066, 734), 44),
        "sedan": ((1072, 664, 1208, 732), 26),
        "crate": ((1218, 682, 1262, 732), 16),
        "bush": ((1266, 686, 1322, 734), 15),
    }
    for name, (box, th) in oak_props.items():
        cut = floodfill_black(s33.crop(box), tolerance=24)
        trim_and_scale(cut, th).save(props_dir / f"{name}.png", format="PNG")

    # Building facades cropped cleanly from Sheet 33 left diorama
    mercer_facade = s33.crop((106, 20, 384, 342))
    # Key out exterior grass/sky corners around roof gable cleanly by cropping solid facade + subtle mask
    # Actually keep top gable over transparent via background match on top corners
    mercer_scaled = mercer_facade.resize((112, 128), Image.Resampling.NEAREST)
    mercer_rgba = mercer_scaled.convert("RGBA")
    # Remove grey grass corners above roof slope cleanly
    m_arr = np.array(mercer_rgba)
    for y in range(44):
        slope_x = int(max(0, 36 - y * 0.9))
        m_arr[y, :slope_x, 3] = 0
        right_start = min(112, 76 + int(y * 0.9))
        if y < 34:
            m_arr[y, right_start:, 3] = 0
    Image.fromarray(m_arr, mode="RGBA").save(props_dir / "mercer_house.png", format="PNG")

    diner_facade = s33.crop((624, 134, 834, 342)).resize((96, 92), Image.Resampling.NEAREST)
    diner_facade.convert("RGBA").save(props_dir / "oakhaven_diner.png", format="PNG")

    # Sheet 41 interior furniture props (bbox, target_h)
    int_props: Dict[str, Tuple[Tuple[int, int, int, int], int]] = {
        "bed": ((798, 516, 848, 594), 30),
        "bed_blue": ((860, 514, 912, 594), 30),
        "sofa": ((926, 520, 1028, 578), 22),
        "armchair": ((1040, 520, 1094, 578), 22),
        "crt_tv": ((1112, 514, 1172, 580), 26),
        "marshall_amp": ((1194, 526, 1240, 580), 20),
        "dining_table": ((794, 604, 864, 664), 22),
        "chair": ((866, 604, 900, 662), 18),
        "kitchen_stove": ((914, 602, 1000, 660), 22),
        "fridge": ((1010, 586, 1048, 660), 28),
        "diner_booth": ((1060, 592, 1098, 658), 26),
        "coffee_maker": ((1190, 598, 1244, 656), 22),
        "jukebox": ((1258, 580, 1306, 658), 30),
        "guitar_acoustic": ((986, 670, 1038, 730), 24),
        "guitar_electric": ((1048, 670, 1108, 734), 24),
        "bookshelf": ((1120, 662, 1174, 734), 28),
        "lamp": ((1188, 674, 1218, 724), 18),
        "counter_case": ((794, 682, 868, 734), 20),
        "cash_register": ((880, 678, 926, 732), 18),
    }
    for name, (box, th) in int_props.items():
        cut = floodfill_black(s41.crop(box), tolerance=24)
        trim_and_scale(cut, th).save(props_dir / f"{name}.png", format="PNG")

    print(f"[+] Sliced tiles and props into {out_root}")


if __name__ == "__main__":
    main()
