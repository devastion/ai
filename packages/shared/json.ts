import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';

export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function asRecord(value: unknown) {
  return isRecord(value) ? value : undefined;
}

export function readJsonObject(path: string, limit: number) {
  let fd: number | undefined;
  try {
    fd = openSync(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.size > limit) {
      return { state: 'unreadable' } as const;
    }
    const bytes = Buffer.allocUnsafe(stat.size + 1);
    let size = 0;
    while (size < bytes.length) {
      const count = readSync(fd, bytes, size, bytes.length - size, null);
      if (!count) {
        break;
      }
      size += count;
    }
    if (size > stat.size) {
      return { state: 'unreadable' } as const;
    }
    const value = asRecord(JSON.parse(bytes.toString('utf8', 0, size)));
    return value
      ? ({ state: 'read', value } as const)
      : ({ state: 'unreadable' } as const);
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT'
      ? ({ state: 'missing' } as const)
      : ({ state: 'unreadable' } as const);
  } finally {
    if (fd !== undefined) {
      closeSync(fd);
    }
  }
}
