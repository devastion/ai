import type { Theme } from '@earendil-works/pi-coding-agent';
import { visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';

import { fit, pad } from './layout.ts';
import { styles } from './style.ts';

export interface KeyValue {
  key: string;
  value: string;
}

const stackBelow = 12;
const keyShare = 0.4;

export function keyValueRows(
  theme: Theme,
  width: number,
  rows: ReadonlyArray<KeyValue>,
): Array<string> {
  const size = Math.max(0, Math.floor(width));
  if (!size) {
    return [];
  }
  const s = styles(theme);
  if (size < stackBelow) {
    return rows.map(({ key, value }) =>
      fit(`${s.meta(`${key}:`)} ${value}`, size),
    );
  }
  const longest = Math.max(0, ...rows.map(({ key }) => visibleWidth(key)));
  const column = Math.min(longest + 2, Math.floor(size * keyShare));
  const room = Math.max(1, size - column);
  const indent = ' '.repeat(column);
  return rows.flatMap(({ key, value }) => {
    const lines = wrapTextWithAnsi(value, room);
    return (lines.length ? lines : ['']).map((line, index) =>
      fit(
        (index ? indent : s.meta(pad(fit(key, column - 2), column))) + line,
        size,
      ),
    );
  });
}
