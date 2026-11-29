/** POSIX single-quote escaping: `'` becomes `'\''`. */
export function quote(value: string): string {
  return `'${value.replaceAll("'", String.raw`'\''`)}'`;
}

const HOME_PREFIX = '~/';

/** Quotes a path but leaves a leading `~` or `~/` for the remote shell to expand. */
export function quotePath(path: string): string {
  if (path === '~') {
    return '~';
  }
  if (path.startsWith(HOME_PREFIX)) {
    return `~/${quote(path.slice(HOME_PREFIX.length))}`;
  }
  return quote(path);
}
