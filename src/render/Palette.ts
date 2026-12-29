/**
 * HOMEBOUND (1995) — Global Art Lock Palette, Per-Zone Themes & 1-Bit Analog UI Primitives
 *
 * Strictly enforces VISUAL_STYLE_GUIDE.md:
 *   Void / Outlines / Wall Caps : #060608
 *   Quiet Floors & Ground       : #14171D, #1B1E25, #22262E
 *   Architecture & Mid-Tones    : #2C323D, #485060, #7A8292
 *   Highlights / Text / Borders : #F2F0E6
 *   Warm Accent                 : #DF8A2E
 *   Cool Accent                 : #36B5CC
 *   Danger Accent               : #D63333
 */

export const VIRTUAL_WIDTH = 480;
export const VIRTUAL_HEIGHT = 270;

export const HOMEBOUND_PALETTE = {
  // Void, Outlines & Wall Caps
  VOID: '#060608',

  // Quiet Floors & Ground (strictly low-contrast so characters pop)
  FLOOR_DEEP: '#14171D',
  FLOOR_MID: '#1B1E25',
  FLOOR_LIGHT: '#22262E',

  // Architecture & Mid-Tones
  ARCH_DARK: '#2C323D',
  ARCH_MID: '#485060',
  ARCH_LIGHT: '#7A8292',

  // Highlights, Text & Borders
  HIGHLIGHT: '#F2F0E6',

  // Pinpoint Accents
  ACCENT_WARM: '#DF8A2E',
  ACCENT_WARM_DARK: '#6E4114',
  ACCENT_COOL: '#36B5CC',
  ACCENT_COOL_DARK: '#154D59',
  ACCENT_DANGER: '#D63333',
  ACCENT_DANGER_DARK: '#631616',
} as const;

export interface ZoneTheme {
  id: string;
  label: string;
  /** Ambient darkness veil alpha (0.30 - 0.45 per VISUAL_STYLE_GUIDE.md) */
  ambientAlpha: number;
  ambientRgb: [number, number, number];
  /** Optional per-zone accent overrides; void & quiet floor contrast remain locked globally */
  warmAccent: string;
  coolAccent: string;
  dangerAccent: string;
  weather: 'none' | 'rain' | 'drift_rain' | 'drift_static';
  showTowerBeacon?: boolean;
}

export const ZONE_THEMES: Record<string, ZoneTheme> = {
  mercer_house: {
    id: 'mercer_house',
    label: 'MERCER HOUSE',
    ambientAlpha: 0.3,
    ambientRgb: [6, 8, 14],
    warmAccent: HOMEBOUND_PALETTE.ACCENT_WARM,
    coolAccent: HOMEBOUND_PALETTE.ACCENT_COOL,
    dangerAccent: HOMEBOUND_PALETTE.ACCENT_DANGER,
    weather: 'none',
    showTowerBeacon: false,
  },
  oakhaven_town: {
    id: 'oakhaven_town',
    label: 'OAKHAVEN TOWN',
    ambientAlpha: 0.36,
    ambientRgb: [6, 8, 14],
    warmAccent: HOMEBOUND_PALETTE.ACCENT_WARM,
    coolAccent: HOMEBOUND_PALETTE.ACCENT_COOL,
    dangerAccent: HOMEBOUND_PALETTE.ACCENT_DANGER,
    weather: 'rain',
    showTowerBeacon: true,
  },
  outskirts_culvert: {
    id: 'outskirts_culvert',
    label: 'OUTSKIRTS & CULVERT',
    ambientAlpha: 0.42,
    ambientRgb: [6, 8, 14],
    warmAccent: HOMEBOUND_PALETTE.ACCENT_WARM,
    coolAccent: HOMEBOUND_PALETTE.ACCENT_COOL,
    dangerAccent: HOMEBOUND_PALETTE.ACCENT_DANGER,
    weather: 'drift_rain',
    showTowerBeacon: true,
  },
  // Future zone accent overrides (preserving locked #060608 void/outlines & quiet floors)
  neon_coast: {
    id: 'neon_coast',
    label: 'NEON COAST',
    ambientAlpha: 0.4,
    ambientRgb: [8, 6, 14],
    warmAccent: '#DF8A2E',
    coolAccent: '#C842A8',
    dangerAccent: '#D63333',
    weather: 'drift_static',
    showTowerBeacon: true,
  },
  quiet_suburbs: {
    id: 'quiet_suburbs',
    label: 'QUIET SUBURBS',
    ambientAlpha: 0.35,
    ambientRgb: [8, 8, 12],
    warmAccent: '#E2A23B',
    coolAccent: '#36B5CC',
    dangerAccent: '#D63333',
    weather: 'rain',
    showTowerBeacon: false,
  },
};

export function getZoneTheme(mapId: string): ZoneTheme {
  return ZONE_THEMES[mapId] ?? ZONE_THEMES.oakhaven_town!;
}

/**
 * Legacy-compatible PALETTE export mapped directly to the locked VISUAL_STYLE_GUIDE.md hexes
 * so all existing UI, Battle, Pause, Shop, SaveDeck, and Title modules share one exact palette.
 */
export const PALETTE = {
  BLACK: HOMEBOUND_PALETTE.VOID,
  VOID: HOMEBOUND_PALETTE.VOID,
  PANEL_BG: HOMEBOUND_PALETTE.FLOOR_DEEP,
  FLOOR_DEEP: HOMEBOUND_PALETTE.FLOOR_DEEP,
  FLOOR_MID: HOMEBOUND_PALETTE.FLOOR_MID,
  FLOOR_LIGHT: HOMEBOUND_PALETTE.FLOOR_LIGHT,
  SLATE: HOMEBOUND_PALETTE.FLOOR_LIGHT,
  DARK_GRAY: HOMEBOUND_PALETTE.ARCH_DARK,
  DIM_GRAY: HOMEBOUND_PALETTE.ARCH_MID,
  MID_GRAY: HOMEBOUND_PALETTE.ARCH_LIGHT,
  LIGHT_GRAY: '#B8B8C0',
  WHITE: HOMEBOUND_PALETTE.HIGHLIGHT,

  AMBER: HOMEBOUND_PALETTE.ACCENT_WARM,
  AMBER_DARK: HOMEBOUND_PALETTE.ACCENT_WARM_DARK,
  CYAN: HOMEBOUND_PALETTE.ACCENT_COOL,
  CYAN_DARK: HOMEBOUND_PALETTE.ACCENT_COOL_DARK,
  CRIMSON: HOMEBOUND_PALETTE.ACCENT_DANGER,
  CRIMSON_DARK: HOMEBOUND_PALETTE.ACCENT_DANGER_DARK,
  MAGENTA: '#C842A8',
} as const;

export const FONT_DISPLAY = "'Press Start 2P', monospace";
export const FONT_UI = "'Silkscreen', 'Press Start 2P', monospace";

/**
 * Draw crisp integer-aligned pixel text with optional 1px void drop shadow.
 */
export function drawPixelText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  options: {
    font?: string;
    size?: number;
    color?: string;
    align?: CanvasTextAlign;
    baseline?: CanvasTextBaseline;
    shadow?: boolean;
    shadowColor?: string;
  } = {}
): void {
  const {
    font = FONT_UI,
    size = 8,
    color = PALETTE.WHITE,
    align = 'left',
    baseline = 'top',
    shadow = false,
    shadowColor = PALETTE.VOID,
  } = options;

  const ix = Math.round(x);
  const iy = Math.round(y);
  ctx.font = `${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;

  if (shadow) {
    ctx.fillStyle = shadowColor;
    ctx.fillText(text, ix + 1, iy + 1);
  }
  ctx.fillStyle = color;
  ctx.fillText(text, ix, iy);
}

/**
 * Draw a 1995 analog metallic cassette-deck corner screw rivet (5x5 px).
 */
export function drawScrew(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
  const x = Math.round(cx);
  const y = Math.round(cy);
  ctx.fillStyle = PALETTE.DARK_GRAY;
  ctx.fillRect(x - 1, y - 2, 3, 5);
  ctx.fillRect(x - 2, y - 1, 5, 3);
  ctx.fillStyle = PALETTE.LIGHT_GRAY;
  ctx.fillRect(x - 1, y - 1, 3, 3);
  ctx.fillStyle = PALETTE.VOID;
  ctx.fillRect(x - 1, y, 3, 1);
}

/**
 * Draw the signature Homebound (1995) off-white beveled analog cassette frame
 * matching Sheets 30 & 31, with notched corners, 4 screw rivets, and recessed void screen.
 */
export function drawAnalogPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  options: {
    headerLabel?: string;
    sideNotches?: boolean;
    borderWidth?: number;
  } = {}
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const iw = Math.round(w);
  const ih = Math.round(h);
  const bw = options.borderWidth ?? 7;

  // Outer drop shadow
  ctx.fillStyle = PALETTE.VOID;
  ctx.fillRect(ix - 1, iy - 1, iw + 2, ih + 2);

  // Off-white beveled metallic outer shell (1px corner chamfer)
  ctx.fillStyle = PALETTE.WHITE;
  ctx.fillRect(ix + 1, iy, iw - 2, ih);
  ctx.fillRect(ix, iy + 1, iw, ih - 2);

  // Subtle metallic bevel on bottom/right
  ctx.fillStyle = PALETTE.MID_GRAY;
  ctx.fillRect(ix + 1, iy + ih - 1, iw - 2, 1);
  ctx.fillRect(ix + iw - 1, iy + 1, 1, ih - 2);

  // Thin dark seam around recessed screen
  const sx = ix + bw;
  const sy = iy + 4;
  const sw = iw - bw * 2;
  const sh = ih - 8;

  ctx.fillStyle = PALETTE.DARK_GRAY;
  ctx.fillRect(sx - 1, sy - 1, sw + 2, sh + 2);

  // Void inner screen
  ctx.fillStyle = PALETTE.VOID;
  ctx.fillRect(sx, sy, sw, sh);

  // Crisp inner hairline inside recessed well
  ctx.strokeStyle = PALETTE.WHITE;
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 1.5, sy + 1.5, sw - 3, sh - 3);

  // 4 corner screws
  drawScrew(ctx, ix + 3, iy + 3);
  drawScrew(ctx, ix + iw - 4, iy + 3);
  drawScrew(ctx, ix + 3, iy + ih - 4);
  drawScrew(ctx, ix + iw - 4, iy + ih - 4);

  // Optional side triangle notches
  if (options.sideNotches) {
    const midY = Math.floor(iy + ih / 2);
    ctx.fillStyle = PALETTE.VOID;
    ctx.fillRect(ix + 2, midY, 1, 1);
    ctx.fillRect(ix + 3, midY - 1, 1, 3);
    ctx.fillRect(ix + 4, midY - 2, 1, 5);

    ctx.fillRect(ix + iw - 3, midY, 1, 1);
    ctx.fillRect(ix + iw - 4, midY - 1, 1, 3);
    ctx.fillRect(ix + iw - 5, midY - 2, 1, 5);
  }

  // Optional notched top header tab
  if (options.headerLabel) {
    ctx.font = `8px ${FONT_UI}`;
    const textW = Math.ceil(ctx.measureText(options.headerLabel).width);
    const tabW = textW + 14;
    const tabH = 13;
    const tabX = ix + 10;
    const tabY = iy - 7;

    ctx.fillStyle = PALETTE.WHITE;
    ctx.fillRect(tabX + 1, tabY, tabW - 2, tabH);
    ctx.fillRect(tabX, tabY + 1, tabW, tabH - 2);

    ctx.fillStyle = PALETTE.VOID;
    ctx.fillRect(tabX + 2, tabY + 2, tabW - 4, tabH - 4);

    drawPixelText(ctx, options.headerLabel, tabX + 7, tabY + 3, {
      font: FONT_UI,
      size: 8,
      color: PALETTE.WHITE,
    });

    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = PALETTE.VOID;
      ctx.fillRect(ix + iw - 24 + i * 2, iy + 1, 1, 3);
    }
  }
}

/**
 * Draw a crisp 20x13 pixel cassette tape icon.
 */
export function drawCassetteIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  accentColor: string,
  empty = false
): void {
  const ix = Math.round(x);
  const iy = Math.round(y);
  const stroke = empty ? PALETTE.DIM_GRAY : accentColor;

  ctx.fillStyle = stroke;
  ctx.fillRect(ix, iy, 20, 13);
  ctx.fillStyle = PALETTE.VOID;
  ctx.fillRect(ix + 1, iy + 1, 18, 11);

  ctx.fillStyle = empty ? PALETTE.SLATE : stroke;
  ctx.fillRect(ix + 2, iy + 2, 16, 6);

  ctx.fillStyle = PALETTE.VOID;
  ctx.fillRect(ix + 4, iy + 3, 4, 4);
  ctx.fillRect(ix + 12, iy + 3, 4, 4);
  ctx.fillStyle = empty ? PALETTE.DIM_GRAY : PALETTE.WHITE;
  ctx.fillRect(ix + 5, iy + 4, 2, 2);
  ctx.fillRect(ix + 13, iy + 4, 2, 2);

  ctx.fillStyle = PALETTE.VOID;
  ctx.fillRect(ix + 9, iy + 4, 2, 2);

  ctx.fillStyle = stroke;
  ctx.fillRect(ix + 4, iy + 9, 12, 3);
  ctx.fillStyle = PALETTE.VOID;
  ctx.fillRect(ix + 6, iy + 10, 2, 1);
  ctx.fillRect(ix + 12, iy + 10, 2, 1);
}

/**
 * Draw a spinning reel-to-reel tape spool.
 */
export function drawReelSpool(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  radius: number,
  angleRad: number,
  active: boolean
): void {
  const x = Math.round(cx);
  const y = Math.round(cy);

  ctx.fillStyle = active ? PALETTE.WHITE : PALETTE.LIGHT_GRAY;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = PALETTE.VOID;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(x, y, radius - 1.5, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = PALETTE.VOID;
  for (let i = 0; i < 3; i++) {
    const a = angleRad + (i * Math.PI * 2) / 3;
    const rx = Math.round(x + Math.cos(a) * (radius * 0.54));
    const ry = Math.round(y + Math.sin(a) * (radius * 0.54));
    ctx.beginPath();
    ctx.arc(rx, ry, Math.max(2, Math.floor(radius * 0.25)), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = PALETTE.DARK_GRAY;
  ctx.beginPath();
  ctx.arc(x, y, Math.max(3, Math.floor(radius * 0.26)), 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = active ? PALETTE.CYAN : PALETTE.WHITE;
  ctx.fillRect(x - 1, y - 1, 2, 2);
}

/**
 * Draw subtle CRT scanlines across the 480x270 canvas.
 */
export function drawScanlines(ctx: CanvasRenderingContext2D, alpha = 0.08): void {
  ctx.fillStyle = `rgba(6, 6, 8, ${alpha})`;
  for (let y = 0; y < VIRTUAL_HEIGHT; y += 2) {
    ctx.fillRect(0, y, VIRTUAL_WIDTH, 1);
  }
}
