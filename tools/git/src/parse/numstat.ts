export interface FileStat {
  path: string;
  added: number | undefined;
  deleted: number | undefined;
}

function count(value: string): number | undefined {
  return value === '-' ? undefined : Number(value);
}

export function parseNumstat(output: string): Array<FileStat> {
  const stats: Array<FileStat> = [];
  const entries = output.split('\0');
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index] ?? '';
    const [added = '', deleted = '', ...rest] = entry.split('\t');
    if (added === '' && deleted === '' && rest.length === 0) {
      continue;
    }
    if (rest.join('\t') === '') {
      const to = entries[index + 2] ?? '';
      stats.push({ path: to, added: count(added), deleted: count(deleted) });
      index += 2;
    } else {
      stats.push({
        path: rest.join('\t'),
        added: count(added),
        deleted: count(deleted),
      });
    }
  }
  return stats;
}
