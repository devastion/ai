export interface SessionFile {
  path: string;
  name: string;
  modified: number;
}

export function sessionFiles(directory: string): Array<SessionFile> {
  const names = hs.fs.list(directory) ?? [];
  return names
    .filter((name) => name.endsWith('.jsonl'))
    .flatMap((name) => {
      const path = `${directory}/${name}`;
      const modified = hs.fs.attributes(path)?.modificationDate;
      return modified === undefined ? [] : [{ path, name, modified }];
    })
    .toSorted((a, b) => b.modified - a.modified);
}

export function newestSession(directory: string): string | undefined {
  return sessionFiles(directory).at(0)?.path;
}
