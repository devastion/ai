import { fit, joinFitting } from './layout.ts';
import type { Segment } from './layout.ts';
import { glyphs } from './tokens.ts';

export function statusRow(
  width: number,
  segments: ReadonlyArray<Segment>,
): ReadonlyArray<string> {
  if (width <= 0) {
    return [];
  }
  const line = joinFitting(segments, width, ` ${glyphs().dot} `);
  return line ? [fit(line, width)] : [];
}
