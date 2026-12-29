#!/usr/bin/env python3
"""
HOMEBOUND (1995) — Master Asset Slicer & Alpha Extraction Pipeline
==================================================================
Batch-processes all 50 generated Homebound sprite, enemy, UI, tileset, and icon
sheets (.jpg) into clean, transparent, crisp-pixel PNG assets + an auto-generated
`asset_manifest.json` ready for Google Antigravity (Vite + TypeScript + Canvas 2D).

Usage:
    pip install pillow numpy
    python3 slice_assets.py --input ./raw_drive_sprites --output ./public/assets

Features:
    - Edge-floodfill alpha keying (removes outer pitch-black/white background
      WITHOUT punching holes through interior black pixel outlines).
    - Exact canonical filenames for all 50 enemies/bosses, 25 party battle poses,
      5 combat VFX, 48 weapon/item/Lost Tape icons, 8+ zone tilesets, and UI kits.
    - Nearest-neighbor resizing (`Image.NEAREST`) for zero pixel blur.
    - Generates `public/assets/asset_manifest.json` for instant Vite preloading.
"""

from __future__ import annotations

import argparse
import json
from collections import deque
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image


# ==============================================================================
# 1. CANONICAL SHEET LAYOUTS & OUTPUT FILENAMES
# ==============================================================================

# (rows, cols, target_size_px, output_subdir, cell_names)
GRID_SHEETS: Dict[str, Tuple[int, int, Optional[int], str, List[str]]] = {
    # --- Main Bosses + Floor 50 Superboss (Sheets 06-07) ---
    "06_Bosses_Act1_Act2_Sprites": (
        2, 2, 128, "sprites/enemies/bosses",
        ["culvert_leviathan", "stray_alpha", "high_score_phantom", "feedback_crusher"],
    ),
    "07_Bosses_Act3_Act4_Superboss_Sprites": (
        2, 2, 128, "sprites/enemies/bosses",
        ["empty_frame", "houses_shadow", "danny_static_king", "the_first_drifter"],
    ),

    # --- Common Enemies & Mid-Bosses (Sheets 16-21) ---
    "16_Enemies_Act1_Outskirts_Overpass": (
        2, 3, 96, "sprites/enemies/common",
        [
            "puddle_mimic", "static_moth", "drowned_mailbox",
            "wire_hound", "headlight_wraith", "guardrail_mimic",
        ],
    ),
    "17_Enemies_Act2_Coast_Wastes": (
        2, 3, 96, "sprites/enemies/common",
        [
            "quarter_ghoul", "crt_poltergeist", "subwoofer_crab",
            "regret_cabinet", "spark_vulture", "amp_beetle",
        ],
    ),
    "18_Enemies_Act2_TV_Suburbs": (
        2, 3, 96, "sprites/enemies/common",
        [
            "tv_stalker", "scrap_welder", "lawn_sprinkler_drone",
            "box_mimic", "book_moth", "answering_machine_wraith",
        ],
    ),
    "19_Enemies_Act3_Tower_Basement_Citadel": (
        2, 3, 96, "sprites/enemies/common",
        [
            "signal_lancer", "feedback_wraith", "dead_air_drone",
            "slammed_door_phantom", "shattered_plate_swarm", "marshall_knight",
        ],
    ),
    "20_Enemies_Endgame_and_MidBosses": (
        2, 3, 96, "sprites/enemies/common",
        [
            "furnace_duct_stalker", "step_four_mimic", "reverb_seraph",
            "static_warden", "midboss_gutter_king", "midboss_hydraulic_press",
        ],
    ),
    "21_MidBosses_Lost_Tapes_and_Hound": (
        2, 2, 112, "sprites/enemies/midbosses",
        [
            "feedback_hound", "lost_tape_01_broken_string",
            "lost_tape_02_muffler_shift", "lost_tape_03_unsent_note",
        ],
    ),

    # --- Vault Guardians & EX / Phase 3 Variations (Sheets 22-23) ---
    "22_Bosses_Vault_Guardians": (
        2, 2, 128, "sprites/enemies/vault",
        [
            "vault_f10_vhs_devourer", "vault_f20_dam_gatekeeper",
            "vault_f30_first_broadcaster", "vault_f40_architect_of_static",
        ],
    ),
    "23_Bosses_EX_and_Superboss_Variations": (
        2, 2, 128, "sprites/enemies/ex",
        [
            "culvert_leviathan_ex", "high_score_phantom_ex",
            "danny_phase3_broken_signal", "first_drifter_phase3_harmony",
        ],
    ),

    # --- Party Battle Poses & Combat VFX (Sheets 24-25) ---
    "24_Battle_Sprites_Sam_Danny_Maya": (
        3, 5, 64, "sprites/party/battle",
        [
            "sam_idle", "sam_attack", "sam_act", "sam_hurt", "sam_victory",
            "danny_idle", "danny_attack", "danny_act", "danny_hurt", "danny_victory",
            "maya_idle", "maya_attack", "maya_act", "maya_hurt", "maya_victory",
        ],
    ),
    "25_Battle_Sprites_Vesper_Rivet_and_VFX": (
        3, 5, 64, "sprites/party/battle",
        [
            "vesper_idle", "vesper_attack", "vesper_act", "vesper_hurt", "vesper_victory",
            "rivet_idle", "rivet_attack", "rivet_act", "rivet_hurt", "rivet_victory",
            "vfx_slash_arc", "vfx_sonic_wave", "vfx_camera_flash", "vfx_static_bolt", "vfx_cassette_soul",
        ],
    ),

    # --- Weapons, Armor & Accessories Icons (Sheet 49) ---
    "49_Icons_Weapons_Armor_and_Accessories": (
        4, 6, 32, "sprites/icons/equipment",
        [
            "wooden_bat", "aluminum_bat", "d_cell_flashlight",
            "cracked_acoustic_guitar", "electric_guitar", "amber_brass_pick",
            "camera_35mm", "polaroid_camera", "heavy_pipe_wrench",
            "copper_antenna_baton", "frayed_bandana", "studded_dog_collar",
            "worn_zip_hoodie", "plaid_flannel", "patched_denim_jacket",
            "leather_biker_jacket", "insulated_lineman_coat", "static_weave_vest",
            "cassette_walkman", "silver_harmonica", "crt_shard_charm",
            "copper_tuning_fork", "vintage_wristwatch", "cyan_transistor_pendant",
        ],
    ),

    # --- Consumables, Key Items & Lost Tapes Icons (Sheet 50) ---
    "50_Icons_Consumables_KeyItems_and_LostTapes": (
        4, 6, 32, "sprites/icons/items",
        [
            "diner_coffee", "steel_thermos", "burger_and_fries",
            "soda_can", "foil_sandwich", "slice_of_pie",
            "bandage_roll", "first_aid_kit", "battery_9v",
            "duct_tape", "strike_matches", "pocket_transistor_radio",
            "payphone_quarters", "rusted_house_key", "brass_sluice_key",
            "unsent_note", "snapped_guitar_string", "vhs_videotape",
            "blank_cassette_tape", "lost_tape_amber", "lost_tape_cyan",
            "ex_boss_tape_crimson", "reel_to_reel_spool", "vault_f50_starlight_keycard",
        ],
    ),
}

# Split Environment Sheets: left fraction = map blueprint, right fraction = modular tileset
ENV_SPLIT_SHEETS: Dict[str, Tuple[float, str]] = {
    "33_Env_Prologue_Oakhaven_Town": (0.655, "zone_00_oakhaven"),
    "34_Env_Act1_Outskirts_and_Culvert": (0.668, "zone_01_outskirts_culvert"),
    "35_Env_Act1_Highway_Overpass": (0.562, "zone_02_route95_overpass"),
    "36_Env_Act2_Arcade_Coast_and_Wastes": (0.500, "zone_03_coast_wastes"),
    "37_Env_Act2_TV_Suburbs_and_Bowling": (0.562, "zone_04_tv_suburbs_bowling"),
    "38_Env_Act3_Radio_Tower_and_Basement": (0.562, "zone_05_radio_tower_basement"),
    "39_Env_Act4_Static_Citadel_and_Throne": (0.655, "zone_06_static_citadel"),
    "40_Env_PostGame_Sunken_Memory_Vault": (0.562, "zone_07_sunken_memory_vault"),
    "41_Tileset_Interiors_Mercer_House_Diner_Pawn": (0.562, "interior_01_mercer_diner_pawn"),
    "42_Tileset_Interiors_Library_VHS_Store": (0.562, "interior_02_library_vhs_store"),
    "45_Env_MidGame_Dead_Mall_and_High_School": (0.562, "zone_08_dead_mall_school"),
    "46_Env_MidGame_RailYard_and_DriveIn": (0.655, "zone_09_railyard_drivein"),
    "47_Env_LateGame_Quarry_and_PowerPlant": (0.562, "zone_10_quarry_powerplant"),
}

# Pure Full-Grid Tileset / World Map Sheets (exported lossless without horizontal split)
PURE_TILESET_SHEETS: Dict[str, str] = {
    "43_Tileset_Master_Outdoor_Autotiles_Terrain": "master_outdoor_autotiles",
    "44_Tileset_Master_Dungeons_Citadel_Vault_Props": "master_dungeons_citadel_vault_props",
    "48_Env_WorldMap_and_Epilogue_Sunrise": "world_map_and_epilogue_sunrise",
}


# ==============================================================================
# 2. IMAGE PROCESSING UTILITIES (EDGE FLOODFILL & CRISP PIXEL TRIM)
# ==============================================================================

def remove_bg_floodfill(
    img: Image.Image,
    bg_mode: str = "black",
    tolerance: int = 22,
) -> Image.Image:
    """
    Flood-fills exterior background pixels from all four borders into transparent
    alpha (0), strictly preserving interior black outlines and dark shading.
    """
    rgba = img.convert("RGBA")
    arr = np.array(rgba, dtype=np.uint8)
    h, w, _ = arr.shape

    rgb = arr[:, :, :3].astype(np.int16)
    if bg_mode == "black":
        target = np.array([0, 0, 0], dtype=np.int16)
    else:
        target = np.array([255, 255, 255], dtype=np.int16)

    dist = np.max(np.abs(rgb - target), axis=2)
    is_bg_candidate = dist <= tolerance

    visited = np.zeros((h, w), dtype=bool)
    queue: deque[Tuple[int, int]] = deque()

    # Seed floodfill from all 4 outer edges
    for x in range(w):
        if is_bg_candidate[0, x]:
            visited[0, x] = True
            queue.append((0, x))
        if is_bg_candidate[h - 1, x]:
            visited[h - 1, x] = True
            queue.append((h - 1, x))
    for y in range(h):
        if is_bg_candidate[y, 0] and not visited[y, 0]:
            visited[y, 0] = True
            queue.append((y, 0))
        if is_bg_candidate[y, w - 1] and not visited[y, w - 1]:
            visited[y, w - 1] = True
            queue.append((y, w - 1))

    while queue:
        cy, cx = queue.popleft()
        for ny, nx in ((cy - 1, cx), (cy + 1, cx), (cy, cx - 1), (cy, cx + 1)):
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx] and is_bg_candidate[ny, nx]:
                visited[ny, nx] = True
                queue.append((ny, nx))

    arr[visited, 3] = 0
    return Image.fromarray(arr, mode="RGBA")


def trim_and_fit_square(
    cell: Image.Image,
    target_size: Optional[int] = None,
    padding: int = 2,
) -> Image.Image:
    """Trims transparent margin, centers sprite in a square canvas, and nearest-scales."""
    bbox = cell.getbbox()
    if not bbox:
        size = target_size or 32
        return Image.new("RGBA", (size, size), (0, 0, 0, 0))

    cropped = cell.crop(bbox)
    cw, ch = cropped.size
    side = max(cw, ch) + padding * 2
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.paste(cropped, ((side - cw) // 2, (side - ch) // 2))

    if target_size:
        square = square.resize((target_size, target_size), resample=Image.Resampling.NEAREST)
    return square


def detect_bg_mode(img: Image.Image) -> str:
    """Auto-detects whether a sheet has a pitch-black or white/light border."""
    arr = np.array(img.convert("RGB"))
    corners = np.array([arr[2, 2], arr[2, -3], arr[-3, 2], arr[-3, -3]])
    return "black" if corners.mean() < 128 else "white"


# ==============================================================================
# 3. MAIN BATCH PIPELINE
# ==============================================================================

def process_all_sheets(
    input_dir: Path,
    output_dir: Path,
    tolerance: int = 22,
    keep_native_res: bool = False,
) -> None:
    manifest: Dict[str, List[Dict[str, object]]] = {
        "party": [],
        "npcs": [],
        "enemies": [],
        "icons": [],
        "ui": [],
        "tilesets": [],
        "map_blueprints": [],
    }

    jpg_files = sorted(
        p for p in input_dir.iterdir()
        if p.is_file() and p.suffix.lower() in {".jpg", ".jpeg", ".png"}
    )
    if not jpg_files:
        print(f"[!] No image sheets found in: {input_dir}")
        return

    print(f"[*] Found {len(jpg_files)} sheets in {input_dir}. Starting Homebound asset pipeline...")

    for path in jpg_files:
        stem = path.stem
        img = Image.open(path)
        bg_mode = detect_bg_mode(img)

        # 1) Exact Grid-Sliced Sheets (Bosses, Enemies, Party Battle, Icons)
        if stem in GRID_SHEETS:
            rows, cols, target_px, subdir, names = GRID_SHEETS[stem]
            out_folder = output_dir / subdir
            out_folder.mkdir(parents=True, exist_ok=True)
            cell_w = img.width / cols
            cell_h = img.height / rows

            category = (
                "enemies" if "enemies" in subdir
                else "icons" if "icons" in subdir
                else "party"
            )

            for idx, name in enumerate(names):
                r, c = divmod(idx, cols)
                box = (
                    int(round(c * cell_w)),
                    int(round(r * cell_h)),
                    int(round((c + 1) * cell_w)),
                    int(round((r + 1) * cell_h)),
                )
                cell = img.crop(box)
                clean = remove_bg_floodfill(cell, bg_mode=bg_mode, tolerance=tolerance)
                final = trim_and_fit_square(
                    clean,
                    target_size=None if keep_native_res else target_px,
                )
                out_path = out_folder / f"{name}.png"
                final.save(out_path, format="PNG")
                manifest[category].append({
                    "id": name,
                    "path": str(out_path.relative_to(output_dir)),
                    "width": final.width,
                    "height": final.height,
                    "source_sheet": path.name,
                })
            print(f"  [+] Sliced {stem} -> {len(names)} PNGs in {subdir}/")
            continue

        # 2) Split Environment Sheets (Left Blueprint + Right Modular Tileset)
        if stem in ENV_SPLIT_SHEETS:
            split_ratio, zone_id = ENV_SPLIT_SHEETS[stem]
            split_x = int(round(img.width * split_ratio))

            bp_dir = output_dir / "sprites/map_blueprints"
            ts_dir = output_dir / "sprites/tilesets"
            bp_dir.mkdir(parents=True, exist_ok=True)
            ts_dir.mkdir(parents=True, exist_ok=True)

            blueprint = img.crop((0, 0, split_x, img.height)).convert("RGBA")
            tileset_raw = img.crop((split_x, 0, img.width, img.height))
            tileset = remove_bg_floodfill(tileset_raw, bg_mode="black", tolerance=tolerance)

            bp_path = bp_dir / f"{zone_id}_blueprint.png"
            ts_path = ts_dir / f"{zone_id}_tileset.png"
            blueprint.save(bp_path, format="PNG")
            tileset.save(ts_path, format="PNG")

            manifest["map_blueprints"].append({
                "id": f"{zone_id}_blueprint",
                "path": str(bp_path.relative_to(output_dir)),
                "width": blueprint.width,
                "height": blueprint.height,
                "source_sheet": path.name,
            })
            manifest["tilesets"].append({
                "id": f"{zone_id}_tileset",
                "path": str(ts_path.relative_to(output_dir)),
                "width": tileset.width,
                "height": tileset.height,
                "source_sheet": path.name,
            })
            print(f"  [+] Split environment {stem} -> blueprint + transparent tileset ({zone_id})")
            continue

        # 3) Pure Full-Grid Master Autotiles & World Map
        if stem in PURE_TILESET_SHEETS:
            tile_id = PURE_TILESET_SHEETS[stem]
            ts_dir = output_dir / "sprites/tilesets"
            ts_dir.mkdir(parents=True, exist_ok=True)
            out_img = (
                remove_bg_floodfill(img, bg_mode="black", tolerance=tolerance)
                if "Autotiles" in stem or "Dungeons" in stem
                else img.convert("RGBA")
            )
            out_path = ts_dir / f"{tile_id}.png"
            out_img.save(out_path, format="PNG")
            manifest["tilesets"].append({
                "id": tile_id,
                "path": str(out_path.relative_to(output_dir)),
                "width": out_img.width,
                "height": out_img.height,
                "source_sheet": path.name,
            })
            print(f"  [+] Exported master sheet {stem} -> sprites/tilesets/{tile_id}.png")
            continue

        # 4) Playable Party Overworld Sheets (01-05)
        if stem[:2] in {"01", "02", "03", "04", "05"}:
            out_dir = output_dir / "sprites/party/overworld"
            out_dir.mkdir(parents=True, exist_ok=True)
            clean = remove_bg_floodfill(img, bg_mode=bg_mode, tolerance=tolerance)
            out_path = out_dir / f"{stem.lower()}.png"
            clean.save(out_path, format="PNG")
            manifest["party"].append({
                "id": stem.lower(),
                "path": str(out_path.relative_to(output_dir)),
                "width": clean.width,
                "height": clean.height,
                "source_sheet": path.name,
            })
            print(f"  [+] Keyed party overworld sheet -> {out_path.name}")
            continue

        # 5) 32 Interactive NPC Sheets (08-15, 2x2 or 4-row character strips)
        if stem[:2] in {"08", "09", "10", "11", "12", "13", "14", "15"}:
            out_dir = output_dir / "sprites/npcs"
            out_dir.mkdir(parents=True, exist_ok=True)
            clean = remove_bg_floodfill(img, bg_mode=bg_mode, tolerance=tolerance)
            out_path = out_dir / f"{stem.lower()}.png"
            clean.save(out_path, format="PNG")
            manifest["npcs"].append({
                "id": stem.lower(),
                "path": str(out_path.relative_to(output_dir)),
                "width": clean.width,
                "height": clean.height,
                "source_sheet": path.name,
            })
            print(f"  [+] Keyed NPC sheet -> {out_path.name}")
            continue

        # 6) 1995 Analog UI Sheets (26-32)
        if stem[:2] in {"26", "27", "28", "29", "30", "31", "32"}:
            out_dir = output_dir / "sprites/ui"
            out_dir.mkdir(parents=True, exist_ok=True)
            # Keep Title Screen (31) and full-screen Mockups (27, 29) opaque black;
            # alpha-key modular UI kits (26, 28, 30, 32) for easy overlay slicing.
            if stem[:2] in {"26", "28", "30", "32"}:
                out_img = remove_bg_floodfill(img, bg_mode="black", tolerance=tolerance)
            else:
                out_img = img.convert("RGBA")
            out_path = out_dir / f"{stem.lower()}.png"
            out_img.save(out_path, format="PNG")
            manifest["ui"].append({
                "id": stem.lower(),
                "path": str(out_path.relative_to(output_dir)),
                "width": out_img.width,
                "height": out_img.height,
                "source_sheet": path.name,
            })
            print(f"  [+] Exported UI sheet -> sprites/ui/{out_path.name}")
            continue

        print(f"  [~] Skipped unrecognized file: {path.name}")

    # Write Master JSON Manifest for Vite / Google Antigravity
    manifest_path = output_dir / "asset_manifest.json"
    manifest_path.parent.mkdir(parents=True, exist_ok=True)
    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    total = sum(len(v) for v in manifest.values())
    print(f"\n[DONE] Exported {total} transparent PNG assets + {manifest_path}")


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Batch-slice all 50 Homebound (1995) RPG sprite, UI, tileset, and icon sheets."
    )
    parser.add_argument(
        "--input", "-i", type=Path, required=True,
        help="Folder containing downloaded Drive Sprites (.jpg files 01 through 50).",
    )
    parser.add_argument(
        "--output", "-o", type=Path, default=Path("./public/assets"),
        help="Target Antigravity public/assets directory (default: ./public/assets).",
    )
    parser.add_argument(
        "--tolerance", "-t", type=int, default=22,
        help="Edge floodfill background color tolerance 0-50 (default: 22).",
    )
    parser.add_argument(
        "--keep-native-res", action="store_true",
        help="Keep original high-res trimmed pixel dimensions instead of nearest-scaling.",
    )
    args = parser.parse_args()
    process_all_sheets(
        input_dir=args.input,
        output_dir=args.output,
        tolerance=args.tolerance,
        keep_native_res=args.keep_native_res,
    )


if __name__ == "__main__":
    main()
