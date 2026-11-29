import { delimiter, dirname, isAbsolute, join } from 'node:path';

import { BASE_ENV, nameArgs, onlyFailedArgs } from './command.ts';
import type { Selection } from './command.ts';
import type { Override } from './config.ts';
import type { Detected } from './detect.ts';

/** Finds the binary without spawning: `pi.exec` reports a missing binary only as a bare exit code. */
export function resolveBinary(
  bin: string,
  cwd: string,
  path: string | undefined,
  isExecutable: (path: string) => boolean,
): string | undefined {
  // `env` reads a leading word containing `=` as an assignment, not as the command.
  function usable(full: string): boolean {
    return !full.includes('=') && isExecutable(full);
  }
  if (bin.includes('/')) {
    const full = isAbsolute(bin) ? bin : join(cwd, bin);
    return usable(full) ? full : undefined;
  }
  return (path ?? '')
    .split(delimiter)
    .filter((dir) => dir !== '')
    .map((dir) => join(dir, bin))
    .find((full) => usable(full));
}

export type Launcher = {
  /** What is spawned, before the runner's arguments. */
  readonly prefix: readonly string[];
  /** What the user is shown: the package manager form. */
  readonly display: readonly string[];
};

export type Resolved =
  | { readonly kind: 'ok'; readonly launcher: Launcher }
  | { readonly kind: 'missing'; readonly what: string };

export type BinaryEnv = {
  readonly isExecutable: (path: string) => boolean;
  readonly path: string | undefined;
  /** True for a directory that holds `.git`; the upward search stops there. */
  readonly isRepoRoot?: (dir: string) => boolean;
};

/** The first executable `<dir>/<relative>` from `start` up to the git root, or `/` without one. */
function findUp(start: string, relative: string, env: BinaryEnv): string | undefined {
  for (let dir = start; ; dir = dirname(dir)) {
    const candidate = join(dir, relative);
    if (!candidate.includes('=') && env.isExecutable(candidate)) {
      return candidate;
    }
    if (env.isRepoRoot?.(dir) === true || dirname(dir) === dir) {
      return undefined;
    }
  }
}

function missing(what: string): Resolved {
  return { kind: 'missing', what };
}

function viaPath(bin: string, root: string, env: BinaryEnv): { found: string } | { what: string } {
  const found = resolveBinary(bin, root, env.path, env.isExecutable);
  return found === undefined ? { what: bin } : { found };
}

function jsLauncher(detected: Detected, env: BinaryEnv): Resolved {
  const { runner, root, pm } = detected;
  const forms = {
    pnpm: ['pnpm', 'exec', runner],
    yarn: ['yarn', runner],
    bun: ['bunx', runner],
    npm: ['npx', '--no-install', runner],
  } as const;
  const display = forms[pm];
  // The real binary, so that an abort reaches the test process and not a package manager wrapper.
  const local = findUp(root, join('node_modules', '.bin', runner), env);
  if (local !== undefined) {
    return { kind: 'ok', launcher: { prefix: [local], display } };
  }
  const [bin = ''] = display;
  const found = viaPath(bin, root, env);
  return 'found' in found
    ? { kind: 'ok', launcher: { prefix: [found.found, ...display.slice(1)], display } }
    : missing(`${found.what} (and no node_modules/.bin/${runner})`);
}

function pythonLauncher(detected: Detected, env: BinaryEnv): Resolved {
  const { root, uv } = detected;
  const python = ['python', 'python3'].find((name) => 'found' in viaPath(name, root, env));
  const display = uv ? ['uv', 'run', 'pytest'] : [python ?? 'python', '-m', 'pytest'];
  const local = findUp(root, join('.venv', 'bin', 'pytest'), env);
  if (local !== undefined) {
    return { kind: 'ok', launcher: { prefix: [local], display } };
  }
  const bin = uv ? 'uv' : (python ?? 'python');
  const found = viaPath(bin, root, env);
  return 'found' in found
    ? { kind: 'ok', launcher: { prefix: [found.found, ...display.slice(1)], display } }
    : missing(`${found.what} (and no .venv/bin/pytest)`);
}

/** Resolves what to spawn for a detected runner. */
export function resolveLauncher(detected: Detected, env: BinaryEnv): Resolved {
  if (detected.runner === 'node') {
    const found = viaPath('node', detected.root, env);
    return 'found' in found
      ? { kind: 'ok', launcher: { prefix: [found.found], display: ['node'] } }
      : missing(found.what);
  }
  return detected.runner === 'pytest' ? pythonLauncher(detected, env) : jsLauncher(detected, env);
}

export type Invocation = {
  /** Always `env`: `pi.exec` has no environment option, and `env` replaces itself with the runner. */
  readonly command: string;
  readonly args: string[];
  readonly display: string;
};

function quote(word: string): string {
  return /^[\w@%+=:,./-]+$/u.test(word) ? word : `'${word.replaceAll("'", String.raw`'\''`)}'`;
}

export function invocation(
  launcher: Launcher,
  args: readonly string[],
  extraEnv: Readonly<Record<string, string>>,
): Invocation {
  const assignments = Object.entries(extraEnv).map(([key, value]) => `${key}=${value}`);
  return {
    command: 'env',
    args: [...BASE_ENV, ...assignments, ...launcher.prefix, ...args],
    display: [...launcher.display, ...args].map((word) => quote(word)).join(' '),
  };
}

/** Replaces `{report}` and `{targets}` in the override's words. A word that is `{targets}` becomes one word per target. */
export function expandOverride(
  words: readonly string[],
  report: string,
  targets: readonly string[],
): string[] {
  return words.flatMap((word) => {
    if (word === '{targets}') {
      return [...targets];
    }
    return [word.replaceAll('{report}', report).replaceAll('{targets}', targets.join(' '))];
  });
}

export type OverrideInput = {
  readonly override: Override;
  readonly cwd: string;
  readonly report: string;
  readonly selection: Selection;
};

export type OverrideResolved =
  | { readonly kind: 'ok'; readonly invocation: Invocation }
  | { readonly kind: 'missing'; readonly what: string };

/** The override's command with the runner's name flag appended when a name was asked for. */
export function overrideInvocation(input: OverrideInput, env: BinaryEnv): OverrideResolved {
  const { override, cwd, report, selection } = input;
  const words = [
    ...expandOverride(override.command, report, selection.targets),
    ...onlyFailedArgs(override.runner, selection.onlyFailed),
    ...nameArgs(override.runner, selection.namePattern),
  ];
  const [bin = '', ...rest] = words;
  const found = resolveBinary(bin, cwd, env.path, env.isExecutable);
  if (found === undefined) {
    return { kind: 'missing', what: bin };
  }
  return {
    kind: 'ok',
    invocation: invocation({ prefix: [found], display: [bin] }, rest, override.env),
  };
}
