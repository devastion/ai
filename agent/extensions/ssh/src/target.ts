export type Target = {
  /** As given, e.g. `me@devbox` or `[::1]`. */
  readonly host: string;
  /** Remote directory as typed (may start with `~`); undefined means the login directory. */
  readonly path: string | undefined;
};

// oxlint-disable-next-line no-control-regex -- the point is to reject control characters
const BAD_CHARS = /[\s\u0000-\u001F\u007F]/u;
const BRACKETED = /^(?<host>(?:[^@[\]]+@)?\[[^\]]+\])(?::(?<path>.*))?$/u;
const BRACKET_SUFFIX = /\[(?<address>[^\]]+)\]$/u;

function checkHost(host: string): void {
  if (host === '') {
    throw new Error('ssh: empty host');
  }
  if (host.startsWith('-')) {
    throw new Error(`ssh: host "${host}" starts with "-" and would be read as an ssh option`);
  }
  if (host.endsWith('@') || host.startsWith('@')) {
    throw new Error(`ssh: host "${host}" has an empty user or host part`);
  }
}

function split(input: string): { host: string; path: string | undefined } {
  const bracketed = BRACKETED.exec(input)?.groups;
  if (bracketed?.['host'] !== undefined) {
    return { host: bracketed['host'], path: bracketed['path'] };
  }
  const colon = input.indexOf(':');
  return colon === -1
    ? { host: input, path: undefined }
    : { host: input.slice(0, colon), path: input.slice(colon + 1) };
}

/** Parses `[user@]host[:path]`. Throws an `Error` that names the problem. */
export function parseTarget(input: string): Target {
  if (BAD_CHARS.test(input)) {
    throw new Error('ssh: target contains whitespace or control characters');
  }
  const { host, path } = split(input);
  checkHost(host);
  return { host, path: path === '' ? undefined : path };
}

/** The destination argument for `ssh`: IPv6 brackets are a display form only. */
export function sshDestination(host: string): string {
  return host.replace(BRACKET_SUFFIX, '$<address>');
}
