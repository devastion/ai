const BASE_KEYS = [
  'CI',
  'COLORTERM',
  'FORCE_COLOR',
  'HOME',
  'LANG',
  'LOGNAME',
  'NO_COLOR',
  'PATH',
  'SHELL',
  'TEMP',
  'TERM',
  'TMP',
  'TMPDIR',
  'USER',
];
const LOCALE_PREFIX = 'LC_';

export type Environment = Readonly<Record<string, string | undefined>>;

export function serverEnv(
  allowlist: ReadonlyArray<string>,
  source: Environment = process.env,
): Record<string, string> {
  const keys = new Set([
    ...BASE_KEYS,
    ...allowlist,
    ...Object.keys(source).filter((key) => key.startsWith(LOCALE_PREFIX)),
  ]);
  return Object.fromEntries(
    [...keys].flatMap((key) => {
      const value = source[key];
      return value === undefined ? [] : [[key, value]];
    }),
  );
}
