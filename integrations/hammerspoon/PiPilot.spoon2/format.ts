export function basename(path: string): string {
  return path.replace(/\/+$/, '').split('/').pop() ?? path;
}

export function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function truncate(value: string, length: number): string {
  const single = value.replaceAll(/\s+/g, ' ').trim();
  return single.length > length ? `${single.slice(0, length)}…` : single;
}

export function firstLine(value: string): string {
  return (
    value
      .split('\n')
      .find((line) => line.trim() !== '')
      ?.trim() ?? ''
  );
}

export function wrapLine(line: string, columns: number): Array<string> {
  const rows: Array<string> = [];
  for (let start = 0; start < line.length; start += columns) {
    rows.push(line.slice(start, start + columns));
  }
  return rows.length === 0 ? [''] : rows;
}
