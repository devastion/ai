/* oxlint-disable no-magic-numbers -- the file is the xterm palette: its numbers are the data */
/** An sRGB colour as `[r, g, b]`, each 0–255. */
export type Rgb = readonly [number, number, number];

/** The 16 base colours of the xterm default palette. */
const BASE16: readonly Rgb[] = [
  [0, 0, 0],
  [128, 0, 0],
  [0, 128, 0],
  [128, 128, 0],
  [0, 0, 128],
  [128, 0, 128],
  [0, 128, 128],
  [192, 192, 192],
  [128, 128, 128],
  [255, 0, 0],
  [0, 255, 0],
  [255, 255, 0],
  [0, 0, 255],
  [255, 0, 255],
  [0, 255, 255],
  [255, 255, 255],
];

const CUBE_LEVELS = [0, 95, 135, 175, 215, 255] as const;
const CUBE_START = 16;
const GRAY_START = 232;
const PALETTE_SIZE = 256;

function cubeColor(index: number): Rgb | undefined {
  const offset = index - CUBE_START;
  const red = CUBE_LEVELS[Math.floor(offset / 36)];
  const green = CUBE_LEVELS[Math.floor(offset / 6) % 6];
  const blue = CUBE_LEVELS[offset % 6];
  return red === undefined || green === undefined || blue === undefined
    ? undefined
    : [red, green, blue];
}

/** xterm 256-colour index to RGB. `undefined` for anything outside 0–255. */
export function paletteToRgb(index: number): Rgb | undefined {
  if (!Number.isInteger(index) || index < 0 || index >= PALETTE_SIZE) {
    return undefined;
  }
  if (index < CUBE_START) {
    return BASE16[index];
  }
  if (index < GRAY_START) {
    return cubeColor(index);
  }
  const gray = 8 + 10 * (index - GRAY_START);
  return [gray, gray, gray];
}

export function rgbToHex(rgb: Rgb): string {
  return `#${rgb.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
}

function distance(a: Rgb, b: Rgb): number {
  return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
}

/**
 * Nearest xterm colour for `rgb`. Indexes 0–15 are skipped: terminals let the user
 * redefine them, so only the cube and the grey ramp are reliable targets.
 */
export function nearestIndex(rgb: Rgb): number {
  let best = CUBE_START;
  let bestDistance = Infinity;
  for (let index = CUBE_START; index < PALETTE_SIZE; index += 1) {
    const candidate = paletteToRgb(index);
    if (candidate !== undefined) {
      const d = distance(rgb, candidate);
      if (d < bestDistance) {
        best = index;
        bestDistance = d;
      }
    }
  }
  return best;
}
