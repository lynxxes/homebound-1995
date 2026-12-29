# HOMEBOUND (1995) — Global Visual Style Guide

This guide locks the visual direction for every map, character, prop, battle screen, and UI overlay across **Homebound (1995)** so the entire game shares one cohesive, handmade 16-bit monochrome-plus-pinpoint-accent aesthetic matching our stark Title Screen.

---

## 1. Locked Global Palette (`src/render/Palette.ts`)

Every pixel drawn on screen must belong to the core high-contrast palette (or an approved per-zone accent override that strictly obeys the contrast hierarchy below).

| Role | Token | Hex | Usage Rules |
| :--- | :--- | :--- | :--- |
| **Void / Outlines / Wall Caps** | `VOID` | `#060608` | Canvas void, pure battle backdrop, 1px outlines around all characters/props, 2.5D wall top caps |
| **Quiet Floor Deep** | `FLOOR_DEEP` | `#14171D` | Base dark wood planks, bedroom carpet, wet asphalt, deep night grass |
| **Quiet Floor Mid** | `FLOOR_MID` | `#1B1E25` | Alternating plank grain, linoleum base, curb shadow, dirt path body |
| **Quiet Floor Light** | `FLOOR_LIGHT` | `#22262E` | Subtle 1px tile seams, sidewalk slabs, low-contrast grass tufts |
| **Architecture Dark** | `ARCH_DARK` | `#2C323D` | Interior front wall lower panels, dark roofing, wooden trim, deep shadows |
| **Architecture Mid** | `ARCH_MID` | `#485060` | Wall plaster mid-tone, furniture body tones, road dashes, metallic frames |
| **Architecture Light** | `ARCH_LIGHT` | `#7A8292` | Wall moldings, window frames, highlight bevels, muted UI text |
| **Highlights / Text / Borders** | `HIGHLIGHT` | `#F2F0E6` | Warm off-white phosphor text, cassette bezels, character highlights, crisp UI borders |
| **Warm Accent** | `ACCENT_WARM` | `#DF8A2E` | Lamps, Safe-Zone Lanterns, active menu cursors, resonance sweet spots, Lost Tapes |
| **Cool Accent** | `ACCENT_COOL` | `#36B5CC` | CRT TVs, Walkie-Talkie signal, Oscilloscope waveform, HZ bars, The Drift anomalies |
| **Danger Accent** | `ACCENT_DANGER` | `#D63333` | Radio tower beacons, critical alerts, low HP warnings, static hazards |

### Contrast Hierarchy Rule (Non-Negotiable)
1. **Floors stay quiet.** Ground/floor tiles are strictly limited to `#14171D`, `#1B1E25`, and `#22262E` (with rare `#060608` 1px mortar/seam accents). Never put bright `#F2F0E6` noise or high-contrast checkerboard textures on walkable ground so characters always read instantaneously.
2. **Every actor & prop has a 1px `#060608` outline and a grounded shadow.** No floating sprites, no un-outlined cutouts, and no blurry JPEG scaling.
3. **Pinpoint accents only.** `#DF8A2E`, `#36B5CC`, and `#D63333` are reserved for light sources, interactive cues, HUD indicators, and storytelling focal points — never flood fills.

### Per-Zone Accent Overrides
Future acts/zones may override `warm`, `cool`, `danger`, and `ambientTint` via `ZONE_THEMES` in `src/render/Palette.ts` (for example: **Neon Coast** cool magenta `#C842A8`, **Quiet Suburbs** autumn gold `#E2A23B`), while **strictly preserving** `#060608` outlines/void and quiet `#14171D`/`#1B1E25`/`#22262E` floor contrast globally.

---

## 2. Pixel Integrity & Cozy RPG Camera (`src/render/Camera.ts`)

- **Internal Canvas Resolution:** `480×270` (`16:9`), integer-scaled (`image-rendering: pixelated`) to desktop/itch.io viewports.
- **Overworld Camera Zoom:** Uniform `2×` integer world zoom (`240×135` world pixels = **`15 × ~8.5` (~15×9) visible `16×16` tiles**). Rooms, doorways, furniture, and characters feel intimate and grounded like *EarthBound* and *Undertale*.
- **HUD / Dialogue / Battle Resolution:** Rendered at crisp native `1×` (`480×270`) over the `2×` overworld camera so pixel fonts, cassette bezels, and portraits stay razor-sharp.
- **Zero Blur Guarantee:** `ctx.imageSmoothingEnabled = false` is enforced on every frame and resize. All camera offsets, tile coordinates, sprite anchors, and text positions are integer-snapped via `Math.round()`.
- **Room & Map Transitions:** Clean `250ms` fade-to-black transitions separate distinct interior rooms and map warps so adjacent rooms never awkwardly bleed onto the same zoomed-in screen.

---

## 3. Clean Flat Undertale-Style Tileset & Props (`src/render/TileAtlas.ts`)

All overworld tiles (`16×16`) and world props are hand-authored on a true 1:1 pixel grid and pre-baked to offscreen canvases at startup:

- **Textureless Flat Interiors (Toriel's House / Snowdin discipline):**
  - Living room & wood floors: single flat dark charcoal (`#161920`) with zero busy plank grids (only rare subtle 1px accents or wall-drop shadows).
  - Kitchen floor: single flat slightly lighter slate (`#1D222B`) separated from the living room by a crisp `1px` threshold strip.
  - Walls: clean flat matte slate (`#282D37`) with solid `#060608` top caps on horizontal walls and vertical room dividers, a crisp `2px` `#101218` baseboard, and zero noisy stripes.
  - Rugs: neighbor-connected unified flat rectangular rugs (`#1C2029`) with clean amber (`#DF8A2E`) + void borders and fringed ends — never a repeating 3×3 grid of square tiles.
- **Outdoors & The Drift:**
  - Clean flat dark wet asphalt (`#161920`) with muted road dashes, quiet sidewalks with 1px `#060608` curb drops, calm night grass/dirt, solid layered pixel pine/bare trees, animated dark creek water & puddle ripples, streetlamps, utility poles, payphones, and the rusted Storm Culvert mouth.
- **Scale & Grounded Pickups:**
  - Furniture is scaled truthfully relative to `24×32` characters: beds are taller than Sam (`26×36px`), sofas are 2× wide (`46×22px`), refrigerators and bookshelves tower cleanly over head height.
  - Pickups (Wooden Bat, D-Cell Flashlight, Lost Tape) render as **grounded physical props** (bat leaning on the wall rack, flashlight on a bedside stand, amber cassette resting on a stump) accented by subtle pulsing `#DF8A2E` / `#36B5CC` 1px glints — never floating UI icons on the floor.

---

## 4. Character Sprites, 4-Direction Walk & Followers (`src/render/CharacterSprites.ts`)

- **Dimensions:** `24×32` EarthBound/Undertale-proportion sprites (`20×28` to `24×32` silhouettes) with distinct relative heights (12yo Sam shorter than 17yo Danny and adults), 1px `#060608` outline, expressive faces, and a soft dark oval ground shadow beneath the feet.
- **4 True Directions:** Distinct `down`, `up`, `left`, and `right` profiles (front, back, and true side profiles — never sliding a front-facing sprite sideways).
- **4-Frame Walk Cycle:** `idle → left-foot → idle → right-foot` with alternating legs, swinging arms, and a subtle `1px` vertical step bob (`7 fps` walking, `11 fps` sprinting on Shift/`B`).
- **Synced Footsteps:** Surface-aware footsteps (`SfxSynth`) trigger exclusively on the two foot-plant frames (`left-foot` and `right-foot`), never on arbitrary render ticks.
- **Idle Breathing & Blinking:** Subtle 2-frame torso breath plus occasional eye-blink while standing still.
- **Party Follower Trail:** EarthBound-style pixel ring buffer records Sam's position and facing so followers (Danny, Maya, Vesper, Rivet) walk behind Sam with synced 4-direction walk cycles and settle cleanly to idle when Sam stops.
- **Cutscene Emotes:** Crisp pixel emote bubbles (`!`, `?`, `...`, `♪`, walkie-static icon) pop with a `150ms` vertical bounce above speakers during dialogue and story beats.

---

## 5. Atmospheric Lighting & Micro-Animations (`src/render/LightingEngine.ts`)

- **Ambient Zone Tint:** Lightweight dark ambient veil (`rgba(6, 8, 14, 0.30–0.44)`) tailored per zone.
- **Additive Light Pools:** Soft radial light pools for lamps, windows, streetlamps, safe-zone lanterns (`#DF8A2E`), flickering CRT TVs & walkie signals (`#36B5CC`), and distant radio tower beacons (`#D63333`).
- **Low-FPS Retro Micro-Animations (`4–6 fps`):**
  - Flickering cyan CRT TV snow & scan bar.
  - Gently pulsing warm lamp/lantern halos.
  - Scrolling dark creek water highlights & animated puddle ripples.
  - Blinking crimson beacon on the distant radio tower.
- **Crisp 1px Weather:** Diagonal 1px rain streaks + tiny expanding puddle ripples outdoors; drifting 1px CRT static specks in The Drift.

---

## 6. Battle & HUD Unification

- **Battle Backdrop:** Pure `#060608` void with subtle monochrome perspective horizon grid, `#F2F0E6` borders, `#DF8A2E` active selections, and `#36B5CC` live oscilloscope waveform.
- **Quantized Enemy Sprites:** Battle enemies are quantized offscreen to our high-contrast 6-color + pinpoint-accent palette (`#060608`, `#1B1E25`, `#485060`, `#7A8292`, `#F2F0E6`, plus `#DF8A2E`/`#36B5CC`/`#D63333`) with crisp 1px `#060608` outlines — zero JPEG artifacts or muddy gradients.
- **Touch-Aware HUD:** When mobile touch controls are visible, keyboard prompt footers (`[Z] TALK/CHECK [C] MENU`) hide automatically, interaction prompts switch from `[Z]` to `[A]`, and the Quarters counter docks cleanly clear of the mobile `DECK` / `FULL` buttons with zero overlap.
