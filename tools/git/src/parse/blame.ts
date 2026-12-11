export interface BlameLine {
  hash: string;
  line: number;
  author: string;
  time: number;
  summary: string;
  content: string;
}

const HEADER = /^([0-9a-f]{40}) \d+ (\d+)/;

export function parseBlame(output: string): Array<BlameLine> {
  const lines: Array<BlameLine> = [];
  const meta = new Map<
    string,
    { author: string; time: number; summary: string }
  >();
  let current: { hash: string; line: number } | undefined;
  for (const raw of output.split('\n')) {
    const header = HEADER.exec(raw);
    if (header !== null) {
      current = { hash: header[1] ?? '', line: Number(header[2]) };
      continue;
    }
    if (current === undefined) {
      continue;
    }
    if (raw.startsWith('\t')) {
      const info = meta.get(current.hash) ?? {
        author: '',
        time: 0,
        summary: '',
      };
      lines.push({ ...current, ...info, content: raw.slice(1) });
      continue;
    }
    const space = raw.indexOf(' ');
    const key = space === -1 ? raw : raw.slice(0, space);
    const value = space === -1 ? '' : raw.slice(space + 1);
    const info = meta.get(current.hash) ?? { author: '', time: 0, summary: '' };
    if (key === 'author') {
      info.author = value;
    } else if (key === 'author-time') {
      info.time = Number(value);
    } else if (key === 'summary') {
      info.summary = value;
    }
    meta.set(current.hash, info);
  }
  return lines;
}
