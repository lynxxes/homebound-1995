#!/usr/bin/env python3
"""
Prepare Homebound (1995) 1-Bit Visual Novel & Signal Map assets from
./drive_assets/VN_1Bit_Assets/ into ./public/assets/vn/:

1. Optimize scene_*.jpg and map_*.jpg to crisp web-ready progressive JPEGs (960x540).
2. Flood-fill remove ONLY the outer pure-black background outside each character's
   crisp white rim outline on portrait_*.jpg, saving transparent PNGs:
   portrait_sam.png, portrait_danny.png, portrait_mom.png, portrait_maya.png.
"""

from collections import deque
import os
from PIL import Image
import numpy as np

SRC_DIR = "drive_assets/VN_1Bit_Assets"
OUT_DIR = "public/assets/vn"


def optimize_scene_or_map(src_path: str, out_path: str) -> None:
    with Image.open(src_path) as im:
        rgb = im.convert("RGB")
        # Resize cleanly to crisp 960x540 (16:9) if larger
        if rgb.width > 960:
            target_h = round(rgb.height * (960 / rgb.width))
            rgb = rgb.resize((960, target_h), Image.Resampling.LANCZOS)
        rgb.save(out_path, format="JPEG", quality=84, optimize=True, progressive=True)


def flood_fill_cutout_to_png(src_path: str, out_path: str, trim_bottom: bool = False) -> None:
    with Image.open(src_path) as im:
        rgb = im.convert("RGB")
        arr = np.array(rgb, dtype=np.uint8)
        h, w, _ = arr.shape
        max_ch = arr.max(axis=2)

        # Build a watertight barrier by dilating bright pixels (white rim outline >= 140) by 2px
        # so tiny 1-2px JPEG pinholes in thin outlines can NEVER leak into interior ink!
        bright = max_ch >= 140
        barrier = bright.copy()
        for _ in range(2):
            p = np.pad(barrier, 1, mode="constant", constant_values=False)
            barrier = (
                p[:-2, 1:-1]
                | p[2:, 1:-1]
                | p[1:-1, :-2]
                | p[1:-1, 2:]
                | p[:-2, :-2]
                | p[:-2, 2:]
                | p[2:, :-2]
                | p[2:, 2:]
                | barrier
            )

        passable = (~barrier) & (max_ch <= 28)

        bg_mask = np.zeros((h, w), dtype=bool)
        visited = np.zeros((h, w), dtype=bool)
        q: deque[tuple[int, int]] = deque()

        def try_seed(y: int, x: int) -> None:
            if 0 <= y < h and 0 <= x < w and not visited[y, x] and passable[y, x]:
                visited[y, x] = True
                q.append((y, x))

        # Seed strictly from outer corners (plus border edges for centered floating enemies)
        for corner_x in (0, 1, 2, w - 3, w - 2, w - 1):
            for corner_y in (0, 1, 2):
                try_seed(corner_y, corner_x)
        for corner_x in (0, w - 1):
            for corner_y in (h - 1, h - 2):
                try_seed(corner_y, corner_x)
        if trim_bottom:
            for x in range(0, w, 4):
                try_seed(0, x)
                try_seed(h - 1, x)
            for y in range(0, h, 4):
                try_seed(y, 0)
                try_seed(y, w - 1)

        while q:
            cy, cx = q.popleft()
            bg_mask[cy, cx] = True
            if cy > 0 and not visited[cy - 1, cx] and passable[cy - 1, cx]:
                visited[cy - 1, cx] = True
                q.append((cy - 1, cx))
            if cy + 1 < h and not visited[cy + 1, cx] and passable[cy + 1, cx]:
                visited[cy + 1, cx] = True
                q.append((cy + 1, cx))
            if cx > 0 and not visited[cy, cx - 1] and passable[cy, cx - 1]:
                visited[cy, cx - 1] = True
                q.append((cy, cx - 1))
            if cx + 1 < w and not visited[cy, cx + 1] and passable[cy, cx + 1]:
                visited[cy, cx + 1] = True
                q.append((cy, cx + 1))

        # Expand exterior background 2px back to the exact crisp white outer rim (only dark pixels)
        for _ in range(2):
            p = np.pad(bg_mask, 1, mode="constant", constant_values=False)
            touches = p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
            bg_mask = bg_mask | (touches & (max_ch < 72))

        rgba = np.zeros((h, w, 4), dtype=np.uint8)
        rgba[:, :, :3] = arr
        rgba[:, :, 3] = np.where(bg_mask, 0, 255).astype(np.uint8)

        ys, xs = np.where(rgba[:, :, 3] > 0)
        if len(xs) > 0 and len(ys) > 0:
            x0 = max(0, int(xs.min()) - 2)
            x1 = min(w, int(xs.max()) + 3)
            y0 = max(0, int(ys.min()) - 2)
            y1 = min(h, int(ys.max()) + 3) if trim_bottom else h
            rgba = rgba[y0:y1, x0:x1]

        out_img = Image.fromarray(rgba, mode="RGBA")
        max_dim = 520 if trim_bottom else 560
        if max(out_img.width, out_img.height) > max_dim:
            scale = max_dim / max(out_img.width, out_img.height)
            out_img = out_img.resize(
                (round(out_img.width * scale), round(out_img.height * scale)),
                Image.Resampling.LANCZOS,
            )
        out_img.save(out_path, format="PNG", optimize=True)


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    for name in sorted(os.listdir(SRC_DIR)):
        if name.startswith("00_REF_"):
            continue
        src_path = os.path.join(SRC_DIR, name)
        if name.startswith("portrait_") and name.lower().endswith(".jpg"):
            out_name = os.path.splitext(name)[0] + ".png"
            out_path = os.path.join(OUT_DIR, out_name)
            flood_fill_cutout_to_png(src_path, out_path, trim_bottom=False)
            sz_kb = os.path.getsize(out_path) / 1024
            print(f"  [PNG Portrait] {out_name} ({sz_kb:.1f} KB)")
        elif (name.startswith("enemy_") or name.startswith("boss_")) and name.lower().endswith(".jpg"):
            out_name = os.path.splitext(name)[0] + ".png"
            out_path = os.path.join(OUT_DIR, out_name)
            flood_fill_cutout_to_png(src_path, out_path, trim_bottom=True)
            sz_kb = os.path.getsize(out_path) / 1024
            print(f"  [PNG Monster]  {out_name} ({sz_kb:.1f} KB)")
        elif (name.startswith("scene_") or name.startswith("map_")) and name.lower().endswith(".jpg"):
            out_path = os.path.join(OUT_DIR, name)
            optimize_scene_or_map(src_path, out_path)
            sz_kb = os.path.getsize(out_path) / 1024
            print(f"  [JPG Scene]    {name} ({sz_kb:.1f} KB)")


if __name__ == "__main__":
    main()
