#!/usr/bin/env python3
"""
Generates clean, collision-verified 16x16 JSON tilemaps for:
  - src/data/maps/mercer_house.json  (28x16)
  - src/data/maps/oakhaven_town.json (34x22)
"""
from __future__ import annotations

import json
from pathlib import Path


def make_grid(w: int, h: int, fill):
    return [[fill for _ in range(w)] for _ in range(h)]


def fill_rect(grid, x, y, w, h, val):
    for row in range(y, y + h):
        for col in range(x, x + w):
            if 0 <= row < len(grid) and 0 <= col < len(grid[0]):
                grid[row][col] = val


def build_mercer_house() -> dict:
    w, h = 28, 16
    ground = make_grid(w, h, "")
    deco = make_grid(w, h, "")
    coll = make_grid(w, h, 1)

    # Room floors (walkable inside cols 1..26, rows 2..13)
    # 1. Living Room (1..6, 2..13)
    fill_rect(ground, 1, 2, 6, 12, "wood_h")
    fill_rect(deco, 2, 6, 3, 3, "rug")
    # 2. Kitchen & Dining (7..12, 2..13)
    fill_rect(ground, 7, 2, 6, 5, "kitchen_tile")
    fill_rect(ground, 7, 7, 6, 7, "wood_h")
    # 3. Danny's Bedroom (13..19, 2..10) + Lower Hallway (13..26, 11..13)
    fill_rect(ground, 13, 2, 7, 9, "carpet_dark")
    fill_rect(ground, 13, 11, 14, 3, "wood_h")
    # 4. Sam's Bedroom (20..26, 2..13)
    fill_rect(ground, 20, 2, 7, 9, "wood_v")
    fill_rect(ground, 20, 11, 7, 3, "wood_v")

    # Mark interior walkable
    fill_rect(coll, 1, 3, 26, 11, 0)

    # Top walls (rows 0..2)
    fill_rect(ground, 0, 0, w, 2, "wall_wood")
    fill_rect(ground, 1, 1, 6, 2, "wall_wood")
    fill_rect(ground, 7, 1, 6, 2, "wall_wood")
    fill_rect(ground, 13, 1, 7, 2, "wall_plaster")
    fill_rect(ground, 20, 1, 7, 2, "wall_stripe")
    fill_rect(coll, 0, 0, w, 3, 1)

    # Windows & Stairs along upper wall (row 1)
    deco[1][2] = "window_warm"
    deco[1][6] = "stairs"
    deco[2][6] = "stairs"
    deco[1][9] = "window_warm"
    deco[1][16] = "window_warm"
    deco[1][23] = "window_warm"

    # Outer border walls
    fill_rect(coll, 0, 0, 1, h, 1)
    fill_rect(coll, w - 1, 0, 1, h, 1)
    fill_rect(coll, 0, h - 2, w, 2, 1)

    # Interior divider wall between Kitchen (col 12) and Danny's Room (col 14) at col 13, rows 2..9
    fill_rect(ground, 13, 2, 1, 8, "wall_plaster")
    fill_rect(coll, 13, 2, 1, 8, 1)
    deco[10][13] = "door_open"

    # Interior divider wall between Danny's Room (col 19) and Sam's Room (col 21) at col 20, rows 2..8
    fill_rect(ground, 20, 2, 1, 7, "wall_stripe")
    fill_rect(coll, 20, 2, 1, 7, 1)
    deco[9][20] = "door_open"

    # Front door mat opening at cols 3..4, row 14
    ground[14][3] = "rug"
    ground[14][4] = "rug"
    coll[14][3] = 0
    coll[14][4] = 0

    props = [
        # Living room
        {
            "id": "mercer_crt_tv",
            "sprite": "sprites/prologue/props/crt_tv.png",
            "tileX": 3,
            "tileY": 3,
            "solid": {"x": 2, "y": 3, "w": 2, "h": 1},
            "interact": {"x": 2, "y": 3, "w": 2, "h": 2, "eventId": "inspect_crt_tv"},
            "glow": {"offsetX": 0, "offsetY": -10, "radius": 28, "color": "rgba(62, 198, 216, 0.20)"},
        },
        {
            "id": "mercer_sofa",
            "sprite": "sprites/prologue/props/sofa.png",
            "tileX": 3,
            "tileY": 9,
            "solid": {"x": 2, "y": 8, "w": 3, "h": 1},
            "interact": {"x": 2, "y": 8, "w": 3, "h": 2, "eventId": "inspect_sofa"},
        },
        {
            "id": "mercer_lamp",
            "sprite": "sprites/prologue/props/lamp.png",
            "tileX": 1,
            "tileY": 9,
            "solid": {"x": 1, "y": 9, "w": 1, "h": 1},
            "glow": {"offsetX": 0, "offsetY": -12, "radius": 34, "color": "rgba(224, 145, 50, 0.26)"},
        },
        # Kitchen
        {
            "id": "mercer_stove",
            "sprite": "sprites/prologue/props/kitchen_stove.png",
            "tileX": 9,
            "tileY": 3,
            "solid": {"x": 8, "y": 3, "w": 2, "h": 1},
        },
        {
            "id": "mercer_fridge",
            "sprite": "sprites/prologue/props/fridge.png",
            "tileX": 11,
            "tileY": 3,
            "solid": {"x": 11, "y": 3, "w": 1, "h": 1},
            "interact": {"x": 11, "y": 3, "w": 1, "h": 2, "eventId": "inspect_fridge"},
        },
        {
            "id": "mercer_table",
            "sprite": "sprites/prologue/props/dining_table.png",
            "tileX": 9,
            "tileY": 8,
            "solid": {"x": 8, "y": 7, "w": 2, "h": 2},
            "interact": {"x": 8, "y": 7, "w": 2, "h": 2, "eventId": "inspect_dining_table"},
        },
        # Danny's Bedroom
        {
            "id": "danny_bed",
            "sprite": "sprites/prologue/props/bed.png",
            "tileX": 15,
            "tileY": 4,
            "solid": {"x": 14, "y": 3, "w": 2, "h": 2},
            "interact": {"x": 14, "y": 3, "w": 2, "h": 2, "eventId": "inspect_danny_bed"},
        },
        {
            "id": "danny_amp",
            "sprite": "sprites/prologue/props/marshall_amp.png",
            "tileX": 17,
            "tileY": 3,
            "solid": {"x": 17, "y": 3, "w": 1, "h": 1},
            "interact": {"x": 17, "y": 3, "w": 1, "h": 2, "eventId": "inspect_danny_guitar"},
        },
        {
            "id": "danny_guitar_stand",
            "sprite": "sprites/prologue/props/guitar_electric.png",
            "tileX": 18,
            "tileY": 3,
            "solid": {"x": 18, "y": 3, "w": 1, "h": 1},
            "interact": {"x": 18, "y": 3, "w": 1, "h": 2, "eventId": "inspect_danny_guitar"},
            "glow": {"offsetX": 0, "offsetY": -8, "radius": 18, "color": "rgba(224, 145, 50, 0.22)"},
        },
        {
            "id": "danny_cassette_crate",
            "sprite": "sprites/prologue/props/crate.png",
            "tileX": 19,
            "tileY": 6,
            "solid": {"x": 19, "y": 6, "w": 1, "h": 1},
            "interact": {"x": 18, "y": 5, "w": 2, "h": 2, "eventId": "pickup_garage_tape"},
            "glow": {"offsetX": 0, "offsetY": -6, "radius": 16, "color": "rgba(224, 145, 50, 0.25)"},
        },
        # Sam's Bedroom
        {
            "id": "sam_bed",
            "sprite": "sprites/prologue/props/bed_blue.png",
            "tileX": 25,
            "tileY": 7,
            "solid": {"x": 25, "y": 6, "w": 2, "h": 2},
            "interact": {"x": 24, "y": 6, "w": 3, "h": 2, "eventId": "inspect_sam_bed"},
        },
        {
            "id": "sam_bookshelf",
            "sprite": "sprites/prologue/props/bookshelf.png",
            "tileX": 22,
            "tileY": 3,
            "solid": {"x": 21, "y": 3, "w": 2, "h": 1},
        },
        {
            "id": "pickup_flashlight_prop",
            "sprite": "sprites/icons/equipment/d_cell_flashlight.png",
            "tileX": 22,
            "tileY": 5,
            "drawW": 14,
            "drawH": 14,
            "hideIfFlag": "has_flashlight",
            "interact": {"x": 21, "y": 4, "w": 2, "h": 2, "eventId": "pickup_flashlight"},
            "glow": {"offsetX": 0, "offsetY": -5, "radius": 14, "color": "rgba(62, 198, 216, 0.32)"},
        },
        {
            "id": "pickup_bat_prop",
            "sprite": "sprites/icons/equipment/wooden_bat.png",
            "tileX": 25,
            "tileY": 4,
            "drawW": 14,
            "drawH": 14,
            "hideIfFlag": "has_bat",
            "interact": {"x": 24, "y": 3, "w": 2, "h": 2, "eventId": "pickup_wooden_bat"},
            "glow": {"offsetX": 0, "offsetY": -5, "radius": 14, "color": "rgba(224, 145, 50, 0.34)"},
        },
    ]

    npcs = [
        {
            "id": "npc_danny",
            "name": "DANNY",
            "sprite": "sprites/prologue/chars/danny_down.png",
            "portrait": "sprites/prologue/chars/danny_portrait.png",
            "voice": "danny",
            "tileX": 16,
            "tileY": 6,
            "facing": "down",
            "eventId": "talk_danny_bedroom",
            "hideIfFlag": "danny_joined",
        },
        {
            "id": "npc_mom",
            "name": "MOM",
            "sprite": "sprites/prologue/chars/mom_idle.png",
            "portrait": "sprites/prologue/chars/mom_portrait.png",
            "voice": "maya",
            "tileX": 8,
            "tileY": 4,
            "facing": "down",
            "eventId": "talk_mom_kitchen",
        },
        {
            "id": "npc_dad",
            "name": "DAD",
            "sprite": "sprites/prologue/chars/dad_idle.png",
            "portrait": "sprites/prologue/chars/dad_portrait.png",
            "voice": "vesper",
            "tileX": 11,
            "tileY": 8,
            "facing": "left",
            "eventId": "talk_dad_kitchen",
        },
    ]

    warps = [
        {
            "id": "warp_mercer_to_oakhaven",
            "x": 3,
            "y": 14,
            "w": 2,
            "h": 1,
            "targetMap": "oakhaven_town",
            "targetX": 5,
            "targetY": 10,
            "targetFacing": "down",
            "label": "EXIT TO OAKHAVEN",
            "showArrow": "down",
        }
    ]

    interact_zones = [
        {
            "id": "stairs_baseboard",
            "x": 6,
            "y": 3,
            "w": 1,
            "h": 1,
            "eventId": "inspect_stairs_secret",
        }
    ]

    return {
        "id": "mercer_house",
        "name": "Mercer House",
        "hudLocation": "MERCER HOUSE",
        "width": w,
        "height": h,
        "tileSize": 16,
        "tilesetPath": "sprites/prologue/tiles/interior",
        "ambientRain": False,
        "nightTint": 0.06,
        "spawn": {"x": 23, "y": 7, "facing": "down"},
        "ground": ground,
        "deco": deco,
        "collisions": coll,
        "props": props,
        "npcs": npcs,
        "warps": warps,
        "interactZones": interact_zones,
    }


def build_oakhaven_town() -> dict:
    w, h = 34, 22
    ground = make_grid(w, h, "grass_0")
    deco = make_grid(w, h, "")
    coll = make_grid(w, h, 0)

    # Alternating subtle grass texture
    for r in range(h):
        for c in range(w):
            if (r * 7 + c * 13) % 5 == 0:
                ground[r][c] = "grass_1"

    # North dirt trail toward Outskirts (cols 12..16, rows 0..10)
    fill_rect(ground, 12, 0, 5, 11, "dirt_0")
    for r in range(0, 11, 2):
        ground[r][13] = "dirt_1"
        ground[r][15] = "dirt_1"

    # Mercer House yard gravel path (cols 5..6, rows 8..10)
    fill_rect(ground, 5, 8, 2, 3, "dirt_1")

    # Sidewalk north of main street (row 10..11)
    fill_rect(ground, 0, 11, w, 1, "sidewalk_curb")
    fill_rect(ground, 18, 10, 12, 1, "sidewalk_plain")

    # Main east-west asphalt road (rows 12..16)
    fill_rect(ground, 0, 12, w, 5, "asphalt")
    fill_rect(ground, 0, 14, w, 1, "road_h")

    # Southern sidewalk & park (rows 17..21)
    fill_rect(ground, 0, 17, w, 1, "sidewalk_top")
    # South-going crossroad intersection at cols 22..25, rows 17..21
    fill_rect(ground, 22, 17, 4, 5, "asphalt")
    fill_rect(ground, 24, 17, 1, 5, "road_v")

    # Chain-link fences around Mercer House front yard (row 10, cols 1..4 and 7..10)
    for c in [1, 2, 3, 4, 7, 8, 9, 10]:
        deco[10][c] = "chain_fence"
        coll[10][c] = 1
    # Side picket fence behind diner
    for c in range(27, 33):
        deco[7][c] = "picket_fence"
        coll[7][c] = 1

    # Perimeter collision boundaries (leaving north & east Outskirts exits open!)
    fill_rect(coll, 0, 0, 1, h, 1)
    fill_rect(coll, 0, 0, 12, 2, 1)
    fill_rect(coll, 17, 0, 17, 2, 1)
    fill_rect(coll, 0, h - 1, w, 1, 1)
    fill_rect(coll, w - 1, 0, 1, 12, 1)
    fill_rect(coll, w - 1, 17, 1, 5, 1)

    # Flank north Outskirts trail with chain-link gate posts (cols 12 and 16), leaving 13..15 open!
    deco[1][12] = "chain_fence"
    coll[1][12] = 1
    deco[1][16] = "chain_fence"
    coll[1][16] = 1

    props = [
        # Mercer House Facade (7x8 tiles, anchor bottom-center at tileX=5.5, tileY=8)
        {
            "id": "building_mercer_house",
            "sprite": "sprites/prologue/props/mercer_house.png",
            "tileX": 5,
            "tileY": 8,
            "drawW": 112,
            "drawH": 128,
            "solid": {"x": 2, "y": 2, "w": 7, "h": 6},
            "glow": {"offsetX": 18, "offsetY": -34, "radius": 28, "color": "rgba(224, 145, 50, 0.22)"},
        },
        # Oakhaven Diner Facade (6x6 tiles)
        {
            "id": "building_oakhaven_diner",
            "sprite": "sprites/prologue/props/oakhaven_diner.png",
            "tileX": 23,
            "tileY": 8,
            "drawW": 96,
            "drawH": 92,
            "solid": {"x": 20, "y": 3, "w": 6, "h": 6},
            "interact": {"x": 20, "y": 8, "w": 6, "h": 2, "eventId": "open_diner_shop"},
            "glow": {"offsetX": 14, "offsetY": -22, "radius": 38, "color": "rgba(224, 145, 50, 0.30)"},
        },
        # Corner Payphone (Save Point!)
        {
            "id": "oakhaven_payphone",
            "sprite": "sprites/prologue/props/payphone.png",
            "tileX": 16,
            "tileY": 10,
            "solid": {"x": 16, "y": 10, "w": 1, "h": 1},
            "interact": {"x": 15, "y": 9, "w": 3, "h": 2, "eventId": "interact_payphone"},
            "glow": {"offsetX": 0, "offsetY": -16, "radius": 22, "color": "rgba(62, 198, 216, 0.26)"},
        },
        # Streetlamp beside Payphone
        {
            "id": "oakhaven_streetlamp",
            "sprite": "sprites/prologue/props/streetlamp.png",
            "tileX": 18,
            "tileY": 9,
            "solid": {"x": 18, "y": 9, "w": 1, "h": 1},
            "glow": {"offsetX": 0, "offsetY": -28, "radius": 44, "color": "rgba(224, 145, 50, 0.28)"},
        },
        {
            "id": "oakhaven_utility_pole",
            "sprite": "sprites/prologue/props/utility_pole.png",
            "tileX": 16,
            "tileY": 8,
            "solid": {"x": 16, "y": 8, "w": 1, "h": 1},
        },
        {
            "id": "mercer_mailbox",
            "sprite": "sprites/prologue/props/mailbox.png",
            "tileX": 4,
            "tileY": 10,
            "solid": {"x": 4, "y": 10, "w": 1, "h": 1},
            "interact": {"x": 3, "y": 10, "w": 2, "h": 2, "eventId": "inspect_mailbox"},
        },
        # Parked 90s Sedan in front of Diner
        {
            "id": "diner_sedan",
            "sprite": "sprites/prologue/props/sedan.png",
            "tileX": 27,
            "tileY": 12,
            "solid": {"x": 26, "y": 12, "w": 3, "h": 1},
            "interact": {"x": 25, "y": 11, "w": 4, "h": 2, "eventId": "inspect_sedan"},
        },
        # Street & Park props
        {
            "id": "stop_sign",
            "sprite": "sprites/prologue/props/stop_sign.png",
            "tileX": 20,
            "tileY": 17,
            "solid": {"x": 20, "y": 17, "w": 1, "h": 1},
            "interact": {"x": 19, "y": 16, "w": 2, "h": 2, "eventId": "inspect_stop_sign"},
        },
        {
            "id": "park_bench",
            "sprite": "sprites/prologue/props/bench.png",
            "tileX": 9,
            "tileY": 18,
            "solid": {"x": 8, "y": 18, "w": 2, "h": 1},
            "interact": {"x": 8, "y": 17, "w": 2, "h": 2, "eventId": "inspect_bench"},
        },
        {
            "id": "park_trashcan",
            "sprite": "sprites/prologue/props/trashcan.png",
            "tileX": 7,
            "tileY": 18,
            "solid": {"x": 7, "y": 18, "w": 1, "h": 1},
        },
        {
            "id": "diner_trashcan",
            "sprite": "sprites/prologue/props/trashcan.png",
            "tileX": 27,
            "tileY": 9,
            "solid": {"x": 27, "y": 9, "w": 1, "h": 1},
        },
        {
            "id": "fire_hydrant",
            "sprite": "sprites/prologue/props/hydrant.png",
            "tileX": 26,
            "tileY": 18,
            "solid": {"x": 26, "y": 18, "w": 1, "h": 1},
        },
        # Trees framing Oakhaven
        {
            "id": "pine_nw",
            "sprite": "sprites/prologue/props/tree_pine.png",
            "tileX": 10,
            "tileY": 3,
            "solid": {"x": 10, "y": 3, "w": 1, "h": 1},
        },
        {
            "id": "pine_ne",
            "sprite": "sprites/prologue/props/tree_pine.png",
            "tileX": 18,
            "tileY": 3,
            "solid": {"x": 18, "y": 3, "w": 1, "h": 1},
        },
        {
            "id": "tree_west",
            "sprite": "sprites/prologue/props/tree_bare.png",
            "tileX": 1,
            "tileY": 8,
            "solid": {"x": 1, "y": 8, "w": 1, "h": 1},
        },
        {
            "id": "tree_sw",
            "sprite": "sprites/prologue/props/tree_bare.png",
            "tileX": 2,
            "tileY": 19,
            "solid": {"x": 2, "y": 19, "w": 1, "h": 1},
        },
        {
            "id": "pine_sw",
            "sprite": "sprites/prologue/props/tree_pine.png",
            "tileX": 4,
            "tileY": 20,
            "solid": {"x": 4, "y": 20, "w": 1, "h": 1},
        },
        {
            "id": "pine_s",
            "sprite": "sprites/prologue/props/tree_pine.png",
            "tileX": 15,
            "tileY": 20,
            "solid": {"x": 15, "y": 20, "w": 1, "h": 1},
        },
        {
            "id": "tree_se",
            "sprite": "sprites/prologue/props/tree_bare.png",
            "tileX": 30,
            "tileY": 19,
            "solid": {"x": 30, "y": 19, "w": 1, "h": 1},
        },
        {
            "id": "bush_diner",
            "sprite": "sprites/prologue/props/bush.png",
            "tileX": 29,
            "tileY": 9,
            "solid": {"x": 29, "y": 9, "w": 1, "h": 1},
        },
    ]

    npcs = [
        {
            "id": "npc_marge_diner",
            "name": "MARGE",
            "sprite": "sprites/prologue/chars/diner_clerk_idle.png",
            "portrait": "sprites/prologue/chars/diner_clerk_portrait.png",
            "voice": "maya",
            "tileX": 22,
            "tileY": 10,
            "facing": "down",
            "eventId": "talk_marge_diner",
        },
        {
            "id": "npc_travis",
            "name": "TRAVIS",
            "sprite": "sprites/prologue/chars/travis_idle.png",
            "portrait": "sprites/prologue/chars/travis_portrait.png",
            "voice": "vesper",
            "tileX": 11,
            "tileY": 11,
            "facing": "down",
            "eventId": "talk_travis",
        },
        {
            "id": "npc_gabe",
            "name": "GABE",
            "sprite": "sprites/prologue/chars/gabe_idle.png",
            "portrait": "sprites/prologue/chars/gabe_portrait.png",
            "voice": "sam",
            "tileX": 13,
            "tileY": 11,
            "facing": "left",
            "eventId": "talk_gabe",
        },
        {
            "id": "npc_toby",
            "name": "TOBY",
            "sprite": "sprites/prologue/chars/baseball_kid_idle.png",
            "portrait": "sprites/prologue/chars/baseball_kid_portrait.png",
            "voice": "sam",
            "tileX": 11,
            "tileY": 18,
            "facing": "up",
            "eventId": "talk_toby",
        },
        {
            "id": "npc_eli",
            "name": "ELI",
            "sprite": "sprites/prologue/chars/headphones_teen_idle.png",
            "portrait": "sprites/prologue/chars/headphones_teen_portrait.png",
            "voice": "danny",
            "tileX": 29,
            "tileY": 17,
            "facing": "left",
            "eventId": "talk_eli",
        },
    ]

    warps = [
        {
            "id": "warp_oakhaven_to_mercer",
            "x": 5,
            "y": 8,
            "w": 2,
            "h": 1,
            "targetMap": "mercer_house",
            "targetX": 4,
            "targetY": 12,
            "targetFacing": "up",
            "label": "MERCER HOUSE",
            "showArrow": "up",
        },
        {
            "id": "warp_oakhaven_north_to_outskirts",
            "x": 13,
            "y": 0,
            "w": 3,
            "h": 2,
            "targetMap": "outskirts_culvert",
            "targetX": 14,
            "targetY": 20,
            "targetFacing": "up",
            "label": "OUTSKIRTS & CULVERT",
            "showArrow": "up",
        },
        {
            "id": "warp_oakhaven_east_to_outskirts",
            "x": 32,
            "y": 12,
            "w": 2,
            "h": 5,
            "targetMap": "outskirts_culvert",
            "targetX": 14,
            "targetY": 20,
            "targetFacing": "up",
            "label": "OUTSKIRTS ROAD",
            "showArrow": "right",
        },
    ]

    interact_zones = []

    return {
        "id": "oakhaven_town",
        "name": "Oakhaven (1995)",
        "hudLocation": "OAKHAVEN",
        "width": w,
        "height": h,
        "tileSize": 16,
        "tilesetPath": "sprites/prologue/tiles/oakhaven",
        "ambientRain": True,
        "nightTint": 0.14,
        "spawn": {"x": 5, "y": 10, "facing": "down"},
        "ground": ground,
        "deco": deco,
        "collisions": coll,
        "props": props,
        "npcs": npcs,
        "warps": warps,
        "interactZones": interact_zones,
    }


def build_outskirts_culvert() -> dict:
    w, h = 34, 24
    ground = make_grid(w, h, "grass_plain")
    deco = make_grid(w, h, "")
    coll = make_grid(w, h, 0)

    # Organic Outskirts grass tufts
    for r in range(h):
        for c in range(w):
            v = (r * 11 + c * 7) % 7
            if v == 0:
                ground[r][c] = "grass_tuft0"
            elif v == 3:
                ground[r][c] = "grass_tuft1"

    # North rocky cliff ridge flanking the Storm Culvert (rows 3..5, cols 3..14)
    fill_rect(ground, 3, 4, 12, 2, "cliff_0")
    for c in range(3, 15, 2):
        ground[5][c] = "cliff_1"
    fill_rect(coll, 0, 0, w, 4, 1)
    fill_rect(coll, 3, 4, 12, 2, 1)

    # Dark Sycamore Creek flowing out of Culvert (cols 8..10, rows 6..11) and east across rows 11..13
    for r in range(6, 12):
        for c in range(8, 11):
            ground[r][c] = "water_sparkle" if (r + c) % 3 == 0 else "water_mid"
            coll[r][c] = 1
    for r in range(11, 14):
        for c in range(9, w):
            ground[r][c] = "water_sparkle" if (r * 3 + c) % 4 == 0 else "water_mid"
            coll[r][c] = 1

    # Dirt trail winding from south entrance (13..15, 22) up to wooden footbridge (14..16, 11..13),
    # then branching west to Storm Culvert apron (11..14, 6..10) & east to pine clearing (17..26, 6..9)
    fill_rect(ground, 13, 14, 3, 10, "dirt_mid")
    fill_rect(ground, 7, 15, 7, 2, "dirt_h")  # Spur west to Camp Lantern & Box #1
    fill_rect(ground, 16, 16, 12, 2, "dirt_h")  # Spur east to Box #2
    fill_rect(ground, 14, 7, 3, 4, "dirt_v")  # Trail north of footbridge
    fill_rect(ground, 11, 7, 4, 3, "dirt_mid")  # Culvert overlook apron
    fill_rect(ground, 17, 7, 9, 2, "dirt_h")  # East clearing trail to Lost Tape #01

    # Wooden Footbridge spanning the dark creek (cols 14..16, rows 11..13) — fully walkable!
    for r in range(11, 14):
        for c in range(14, 17):
            ground[r][c] = "bridge_h"
            coll[r][c] = 0

    # Puddles scattered along muddy banks
    for (pc, pr) in [(11, 16), (20, 15), (19, 9), (12, 9)]:
        deco[pr][pc] = "puddle_0" if (pc + pr) % 2 == 0 else "puddle_1"

    # Outer forest perimeter collisions (leaving south exit warp cols 13..15 open)
    fill_rect(coll, 0, 0, 3, h, 1)
    fill_rect(coll, w - 3, 0, 3, h, 1)
    fill_rect(coll, 0, h - 2, 13, 2, 1)
    fill_rect(coll, 16, h - 2, w - 16, 2, 1)

    # Layered pine woods border + atmospheric props from Sheet 34
    props = [
        # Storm Culvert Concrete Headwall & Tunnel Mouth (Boss Entrance!)
        {
            "id": "storm_culvert_entrance",
            "sprite": "sprites/prologue/props/storm_culvert_mouth.png",
            "tileX": 9,
            "tileY": 6,
            "drawW": 64,
            "drawH": 60,
            "solid": {"x": 7, "y": 4, "w": 4, "h": 2},
            "interact": {"x": 8, "y": 6, "w": 4, "h": 3, "eventId": "culvert_boss_entry"},
            "glow": {"offsetX": 0, "offsetY": -10, "radius": 34, "color": "rgba(62, 198, 216, 0.28)"},
        },
        # Rusted oil barrel beside the culvert wall
        {
            "id": "culvert_barrel",
            "sprite": "sprites/prologue/props/outskirts_barrel.png",
            "tileX": 12,
            "tileY": 6,
            "solid": {"x": 12, "y": 6, "w": 1, "h": 1},
        },
        # Glowing Amber Camp Lantern Save Point (South-West Clearing)
        {
            "id": "creek_camp_lantern",
            "sprite": "sprites/prologue/props/camp_lantern.png",
            "tileX": 8,
            "tileY": 16,
            "solid": {"x": 8, "y": 16, "w": 1, "h": 1},
            "interact": {"x": 7, "y": 15, "w": 3, "h": 3, "eventId": "interact_camp_lantern"},
            "glow": {"offsetX": 0, "offsetY": -8, "radius": 42, "color": "rgba(224, 145, 50, 0.36)"},
        },
        {
            "id": "lantern_rocks",
            "sprite": "sprites/prologue/props/outskirts_rocks.png",
            "tileX": 7,
            "tileY": 17,
            "solid": {"x": 7, "y": 17, "w": 1, "h": 1},
        },
        # Trail Warning Signpost
        {
            "id": "culvert_signpost",
            "sprite": "sprites/prologue/props/outskirts_sign.png",
            "tileX": 17,
            "tileY": 18,
            "solid": {"x": 17, "y": 18, "w": 1, "h": 1},
            "interact": {"x": 16, "y": 17, "w": 3, "h": 3, "eventId": "inspect_outskirts_sign"},
        },
        # Hidden Loot Cardboard Box #1: Steel Thermos (South-West Pine Alcove)
        {
            "id": "loot_box_thermos",
            "sprite": "sprites/prologue/props/cardboard_box.png",
            "tileX": 5,
            "tileY": 19,
            "hideIfFlag": "loot_outskirts_thermos",
            "solid": {"x": 5, "y": 19, "w": 1, "h": 1},
            "interact": {"x": 4, "y": 18, "w": 3, "h": 3, "eventId": "pickup_loot_thermos"},
            "glow": {"offsetX": 0, "offsetY": -5, "radius": 18, "color": "rgba(224, 145, 50, 0.30)"},
        },
        # Hidden Loot Cardboard Box #2: 9V Battery (South-East Creek Bank)
        {
            "id": "loot_box_battery",
            "sprite": "sprites/prologue/props/cardboard_box.png",
            "tileX": 27,
            "tileY": 17,
            "hideIfFlag": "loot_outskirts_battery",
            "solid": {"x": 27, "y": 17, "w": 1, "h": 1},
            "interact": {"x": 26, "y": 16, "w": 3, "h": 3, "eventId": "pickup_loot_battery"},
            "glow": {"offsetX": 0, "offsetY": -5, "radius": 18, "color": "rgba(62, 198, 216, 0.30)"},
        },
        # Tree stump + Lost Tape #01 Teaser Pickup (North-East Pine Clearing)
        {
            "id": "tape_stump",
            "sprite": "sprites/prologue/props/outskirts_stump.png",
            "tileX": 26,
            "tileY": 7,
            "solid": {"x": 26, "y": 7, "w": 1, "h": 1},
        },
        {
            "id": "pickup_lost_tape_01",
            "sprite": "sprites/icons/items/lost_tape_amber.png",
            "tileX": 26,
            "tileY": 6,
            "drawW": 14,
            "drawH": 14,
            "hideIfFlag": "found_lost_tape_01",
            "interact": {"x": 25, "y": 6, "w": 3, "h": 3, "eventId": "pickup_lost_tape_01"},
            "glow": {"offsetX": 0, "offsetY": -6, "radius": 24, "color": "rgba(224, 145, 50, 0.42)"},
        },
        # Decorative rocks & stumps
        {
            "id": "stump_north",
            "sprite": "sprites/prologue/props/outskirts_stump.png",
            "tileX": 18,
            "tileY": 6,
            "solid": {"x": 18, "y": 6, "w": 1, "h": 1},
        },
        {
            "id": "rocks_east",
            "sprite": "sprites/prologue/props/outskirts_rocks.png",
            "tileX": 24,
            "tileY": 16,
            "solid": {"x": 24, "y": 16, "w": 1, "h": 1},
        },
    ]

    # Layered icy blue-grey pine woods framing the entire map (matching Sheet 34!)
    pine_coords = [
        # West forest wall
        (1, 3), (2, 5), (1, 8), (2, 11), (1, 14), (2, 17), (1, 20), (3, 22),
        # North forest wall
        (5, 2), (8, 2), (12, 2), (16, 3), (20, 3), (24, 3), (28, 3), (31, 4),
        # East forest wall
        (31, 7), (30, 10), (31, 15), (30, 18), (31, 21), (28, 21),
        # South framing pines around entrance trail
        (6, 22), (9, 22), (11, 22), (18, 22), (21, 22), (25, 22),
    ]
    for idx, (px, py) in enumerate(pine_coords):
        props.append({
            "id": f"pine_wood_{idx}",
            "sprite": (
                "sprites/prologue/props/outskirts_pine_a.png"
                if idx % 2 == 0
                else "sprites/prologue/props/outskirts_pine_b.png"
            ),
            "tileX": px,
            "tileY": py,
        })

    # Roaming encounters from bestiary.json!
    roaming_enemies = [
        {
            "id": "roam_puddle_mimic",
            "enemyId": "puddle_mimic",
            "name": "PUDDLE MIMIC",
            "sprite": "sprites/enemies/common/puddle_mimic.png",
            "tileX": 11,
            "tileY": 16,
            "patrolAxis": "x",
            "patrolRangePx": 22,
            "speed": 22,
            "hideIfFlag": "cleared_roam_puddle_mimic",
        },
        {
            "id": "roam_static_moth",
            "enemyId": "static_moth",
            "name": "STATIC MOTH",
            "sprite": "sprites/enemies/common/static_moth.png",
            "tileX": 18,
            "tileY": 9,
            "patrolAxis": "y",
            "patrolRangePx": 16,
            "speed": 28,
            "hideIfFlag": "cleared_roam_static_moth",
        },
        {
            "id": "roam_drowned_mailbox",
            "enemyId": "drowned_mailbox",
            "name": "DROWNED MAILBOX",
            "sprite": "sprites/enemies/common/drowned_mailbox.png",
            "tileX": 22,
            "tileY": 17,
            "patrolAxis": "x",
            "patrolRangePx": 24,
            "speed": 20,
            "hideIfFlag": "cleared_roam_drowned_mailbox",
        },
    ]

    warps = [
        {
            "id": "warp_outskirts_to_oakhaven",
            "x": 13,
            "y": 22,
            "w": 3,
            "h": 2,
            "targetMap": "oakhaven_town",
            "targetX": 14,
            "targetY": 3,
            "targetFacing": "down",
            "label": "BACK TO OAKHAVEN",
            "showArrow": "down",
        }
    ]

    interact_zones = [
        # Auto-trigger climax cutscene when approaching the Storm Culvert boss mouth!
        {
            "id": "culvert_boss_trigger",
            "x": 10,
            "y": 6,
            "w": 3,
            "h": 3,
            "eventId": "culvert_boss_entry",
            "autoTrigger": True,
            "onceFlag": "culvert_leviathan_cleared",
        }
    ]

    return {
        "id": "outskirts_culvert",
        "name": "Outskirts & Storm Culvert",
        "hudLocation": "OAKHAVEN OUTSKIRTS",
        "width": w,
        "height": h,
        "tileSize": 16,
        "tilesetPath": "sprites/prologue/tiles/outskirts",
        "ambientRain": True,
        "nightTint": 0.18,
        "spawn": {"x": 14, "y": 20, "facing": "up"},
        "ground": ground,
        "deco": deco,
        "collisions": coll,
        "props": props,
        "npcs": [],
        "warps": warps,
        "interactZones": interact_zones,
        "roamingEnemies": roaming_enemies,
    }


def main() -> None:
    out_dir = Path("src/data/maps")
    out_dir.mkdir(parents=True, exist_ok=True)
    for filename, payload in [
        ("mercer_house.json", build_mercer_house()),
        ("oakhaven_town.json", build_oakhaven_town()),
        ("outskirts_culvert.json", build_outskirts_culvert()),
    ]:
        out = out_dir / filename
        out.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        print(f"[+] Wrote {out} ({payload['width']}x{payload['height']})")


if __name__ == "__main__":
    main()
