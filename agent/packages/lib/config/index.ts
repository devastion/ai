import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';

import { describeError } from '../guards/index.ts';

/** Path of an extension's global config file, e.g. `agentConfigPath('ssh.json')`. */
export function agentConfigPath(fileName: string): string {
  return join(getAgentDir(), fileName);
}

export function isMissingFile(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

export type JsonFile =
  | { readonly kind: 'ok'; readonly value: unknown }
  /** Normal: the user has not created the file. No warning is due. */
  | { readonly kind: 'missing' }
  | { readonly kind: 'unreadable'; readonly error: unknown }
  | { readonly kind: 'invalid'; readonly error: unknown };

/**
 * Reads and parses a JSON file without throwing. Each extension turns the result into its own
 * warning text, so messages stay specific while the read and parse steps are shared.
 */
export async function readJsonFile(path: string): Promise<JsonFile> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error: unknown) {
    return isMissingFile(error) ? { kind: 'missing' } : { kind: 'unreadable', error };
  }
  try {
    return { kind: 'ok', value: JSON.parse(text) };
  } catch (error: unknown) {
    return { kind: 'invalid', error };
  }
}

export type LoadedJson<C> = { readonly config: C; readonly warnings: readonly string[] };

export type ConfigLoaderSpec<C> = {
  /** Prefix of every warning, usually the extension name. */
  readonly name: string;
  /** Path used when the loader gets none. */
  readonly defaultPath: () => string;
  /** Turns the parsed JSON into the config and its warnings. */
  readonly parse: (value: unknown, path: string) => LoadedJson<C>;
  /** The config when nothing usable was read. */
  readonly defaults: () => C;
};

/**
 * Builds a loader that reads a config file and never throws. A missing file gives the defaults
 * without a warning; an unreadable or invalid file gives them with one.
 */
export function createConfigLoader<C>(
  spec: ConfigLoaderSpec<C>,
): (path?: string) => Promise<LoadedJson<C>> {
  const { name, parse, defaults } = spec;
  return async (path = spec.defaultPath()) => {
    const file = await readJsonFile(path);
    switch (file.kind) {
      case 'ok': {
        return parse(file.value, path);
      }
      case 'missing': {
        return { config: defaults(), warnings: [] };
      }
      case 'unreadable': {
        return {
          config: defaults(),
          warnings: [`${name}: cannot read ${path} (${describeError(file.error)}); using defaults`],
        };
      }
      case 'invalid': {
        return {
          config: defaults(),
          warnings: [
            `${name}: ${path} is not valid JSON (${describeError(file.error)}); using defaults`,
          ],
        };
      }
      default: {
        return file satisfies never;
      }
    }
  };
}

export type LayerPaths = {
  readonly globalPath: string;
  /** Pass it only for a trusted project: the project file can declare commands to run. */
  readonly projectPath: string | undefined;
};

export type LayeredConfigSpec<C, P> = {
  /** Prefix of every warning, usually the extension name. */
  readonly name: string;
  readonly base: C;
  /** Validates one file into a partial config; invalid pieces are dropped with a warning. */
  readonly parse: (
    value: unknown,
    path: string,
  ) => { readonly partial: P; readonly warnings: readonly string[] };
  readonly merge: (config: C, partial: P) => C;
};

/**
 * Builds a loader that reads the global file, then the project file, which overrides it. A missing
 * file is normal; an unreadable or invalid one adds a warning and leaves the config as it was.
 */
export function createLayeredConfigLoader<C, P>(
  spec: LayeredConfigSpec<C, P>,
): (paths: LayerPaths) => Promise<LoadedJson<C>> {
  return async (paths) => {
    let config = spec.base;
    const warnings: string[] = [];
    for (const path of [paths.globalPath, paths.projectPath]) {
      if (path !== undefined) {
        // oxlint-disable-next-line eslint/no-await-in-loop -- the project file must override the global one
        const file = await readJsonFile(path);
        if (file.kind === 'ok') {
          const parsed = spec.parse(file.value, path);
          config = spec.merge(config, parsed.partial);
          warnings.push(...parsed.warnings);
        } else if (file.kind !== 'missing') {
          warnings.push(`${spec.name}: cannot read ${path}: ${describeError(file.error)}`);
        }
      }
    }
    return { config, warnings };
  };
}
