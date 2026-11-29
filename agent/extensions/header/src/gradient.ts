import type { Rgb } from './palette.ts';

/** `columns` colours, linear in RGB from `from` (first) to `to` (last). One column gives `from`. */
export function gradient(from: Rgb, to: Rgb, columns: number): Rgb[] {
  const count = Math.max(0, Math.floor(columns));
  return Array.from({ length: count }, (_unused, column): Rgb => {
    if (count === 1) {
      return from;
    }
    const t = column / (count - 1);
    return [
      Math.round(from[0] + (to[0] - from[0]) * t),
      Math.round(from[1] + (to[1] - from[1]) * t),
      Math.round(from[2] + (to[2] - from[2]) * t),
    ];
  });
}
