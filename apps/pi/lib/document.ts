import {
  closeSync,
  constants,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { isPathWithin, privateComponent } from './path.ts';

export function readDocument(cwd: string, name: string) {
  const root = realpathSync(cwd);
  const path = resolve(root, name);
  const parts = relative(root, path).split('/');
  if (
    !isPathWithin(root, path) ||
    parts.some((part) => privateComponent(part) || /^\.git$/iu.test(part))
  ) {
    throw new Error('Expected a local project document.');
  }
  let current = root;
  for (const part of parts) {
    current = join(current, part);
    if (realpathSync(current) !== current) {
      throw new Error('Redirected path');
    }
  }
  const fd = openSync(
    path,
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > 1024 * 1024) {
      throw new Error('Invalid document');
    }
    const data = Buffer.alloc(stat.size + 1);
    let offset = 0;
    while (offset < data.length) {
      const n = readSync(fd, data, offset, data.length - offset, null);
      if (!n) {
        break;
      }
      offset += n;
    }
    const bytes = data.subarray(0, offset);
    if (offset !== stat.size || bytes.includes(0)) {
      throw new Error('Binary or changed document');
    }
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } finally {
    closeSync(fd);
  }
}

export function documentArgs(args: string) {
  const words: Array<string> = [];
  for (const token of args.matchAll(/"([^"]*)"|'([^']*)'|([^\s"']+)|(["'])/g)) {
    if (token[4]) {
      return [];
    }
    words.push(token[1] ?? token[2] ?? token[3] ?? '');
  }
  return words;
}
