import { posix } from 'node:path';

export interface Target {
  host: string;
  path?: string | undefined;
}

export function parseTarget(argument: string): Target | undefined {
  const match = /^([^:\s]+)(?::(\/\S*))?$/.exec(argument.trim());
  if (!match?.[1]) {
    return undefined;
  }
  return { host: match[1], path: match[2] };
}

export function shellQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

export function remotePath(
  localCwd: string,
  remoteCwd: string,
  path: string,
): string {
  if (path === localCwd || path.startsWith(`${localCwd}/`)) {
    return posix.join(remoteCwd, path.slice(localCwd.length));
  }
  return posix.resolve(remoteCwd, path);
}
