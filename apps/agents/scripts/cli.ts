import { spawnSync } from 'node:child_process';
import type { StdioOptions } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs as nodeParseArgs } from 'node:util';
import type { ParseArgsConfig } from 'node:util';
import { ConfigError, isJsonObject, parseJson } from '@devastion/config';
import type { JsonObject } from '@devastion/config';

export { isJsonObject, parseJson } from '@devastion/config';
export type { JsonObject, JsonValue, ResolvedAgent } from '@devastion/config';

export const ROOT = resolve(import.meta.dirname, '../../..');

export class ScriptError extends Error {
  readonly code: number;

  constructor(message: string, code = 1) {
    super(message);
    this.code = code;
  }
}

export function parseArgs<T extends ParseArgsConfig>(
  usage: string,
  config: T,
): ReturnType<typeof nodeParseArgs<T>> {
  const args = process.argv.slice(2).filter((arg) => arg !== '--');
  if (args.includes('-h') || args.includes('--help')) {
    console.error(usage);
    process.exit(0);
  }
  try {
    return nodeParseArgs<T>({ ...config, args });
  } catch (error) {
    throw new ScriptError(
      `${error instanceof Error ? error.message : String(error)}\n${usage}`,
      2,
    );
  }
}

export function runMain(main: () => Promise<void> | void): void {
  Promise.resolve()
    .then(main)
    .catch((error: unknown) => {
      if (error instanceof ScriptError) {
        console.error(`error: ${error.message}`);
        process.exit(error.code);
      }
      if (error instanceof ConfigError) {
        console.error(`error: agent.config.ts: ${error.message}`);
        process.exit(1);
      }
      throw error;
    });
}

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  stdio?: StdioOptions;
}

export function run(
  command: string,
  args: ReadonlyArray<string>,
  options: RunOptions = {},
): string {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? ROOT,
    env: { ...process.env, ...options.env },
    encoding: 'utf8',
    stdio: options.stdio ?? 'inherit',
  });
  if (result.error) {
    throw new ScriptError(`${command}: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new ScriptError(
      `${[command, ...args].join(' ')} exited with ${result.status ?? result.signal}`,
      result.status ?? 1,
    );
  }
  return (result.stdout ?? '').replace(/\n+$/, '');
}

export function output(
  command: string,
  args: ReadonlyArray<string>,
  options: Omit<RunOptions, 'stdio'> = {},
): string {
  return run(command, args, {
    ...options,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
}

export function readJsonObject(file: string): JsonObject {
  const value = parseJson(readFileSync(file, 'utf8'));
  return isJsonObject(value) ? value : {};
}

export function jsonText(value: unknown, indent: string | number = 2): string {
  return `${JSON.stringify(value, null, indent)}\n`;
}
