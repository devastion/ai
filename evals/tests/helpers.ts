/* oxlint-disable no-dynamic-delete -- test support: sync fs/ps calls, env restore must delete dynamic keys */
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const TESTS_DIR = import.meta.dirname;
export const FAKE_PI = path.join(TESTS_DIR, 'fake-pi.ts');
chmodSync(FAKE_PI, 0o755);

export function fixture(name: string): string {
  return path.join(TESTS_DIR, 'fixtures', `${name}.jsonl`);
}

export function tempDir(prefix = 'skill-evals-test-'): string {
  return mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** A skills root containing the named skills, each with a minimal valid SKILL.md. */
export function makeSkillsRoot(names: string[]): string {
  const root = tempDir('skills-');
  for (const name of names) {
    const dir = path.join(root, name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      path.join(dir, 'SKILL.md'),
      `---\nname: ${name}\ndescription: Test skill ${name}. Use when testing.\n---\n\n# ${name}\n\nAlways say hello.\n`,
    );
  }
  return root;
}

export type Recording = {
  argv: string[];
  stdin: string;
  cwd: string;
  files: Record<string, string>;
  env: { PI_CODING_AGENT_DIR?: string };
};

export function readRecording(file: string): Recording {
  return JSON.parse(readFileSync(file, 'utf8')) as Recording;
}

/** Sets env vars for the duration of `fn`, then restores them. */
export async function withEnv<T>(vars: Record<string, string | undefined>, fn: () => Promise<T>): Promise<T> {
  const saved: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(vars)) {
    saved[key] = process.env[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
  }
}

/** True when the process no longer exists or is a zombie awaiting reaping. */
export function isGone(pid: number): boolean {
  const result = spawnSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8' });
  const state = result.stdout.trim();
  return state === '' || state.startsWith('Z');
}

export async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
