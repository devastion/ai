import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import type { AttachedFile } from 'agent-skills-eval';

// oxlint-disable-next-line strict-void-return -- promisify's overloads are typed with void-returning callbacks
const exec = promisify(execFile);

// Neutralise the user's git config: signing, hooks and templates would make
// the base commit fail or differ between machines.
const GIT_FLAGS = [
  '-c',
  'user.name=eval',
  '-c',
  'user.email=eval@local',
  '-c',
  'commit.gpgsign=false',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'init.templateDir=',
  // Diff prefixes (c/ i/ or none) would change the diff the judge sees.
  '-c',
  'diff.mnemonicPrefix=false',
  '-c',
  'diff.noprefix=false',
];

const BYTES_PER_KIB = 1024;
const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;
const MAX_GIT_OUTPUT_MIB = 256;
const MAX_GIT_OUTPUT_BYTES = MAX_GIT_OUTPUT_MIB * BYTES_PER_MIB;

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await exec('git', [...GIT_FLAGS, ...args], {
    cwd,
    maxBuffer: MAX_GIT_OUTPUT_BYTES,
  });
  return stdout;
}

// Workspaces still in use when the process exits (Ctrl+C) are removed
// synchronously; async cleanup in `finally` never runs after process.exit().
const liveWorkspaces = new Set<string>();
let exitHookInstalled = false;

export async function createWorkspace(prefix = 'pi-eval-'): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), prefix));
  liveWorkspaces.add(dir);
  if (!exitHookInstalled) {
    exitHookInstalled = true;
    process.once('exit', () => {
      for (const workspace of liveWorkspaces) {
        rmSync(workspace, { recursive: true, force: true });
      }
    });
  }
  return dir;
}

export async function removeWorkspace(dir: string): Promise<void> {
  liveWorkspaces.delete(dir);
  await rm(dir, { recursive: true, force: true });
}

/** Keeps the directory: it is no longer removed on exit. */
export function releaseWorkspace(dir: string): void {
  liveWorkspaces.delete(dir);
}

/** Validates every attachment before writing any, so a bad one leaves nothing behind. */
export async function writeAttachments(
  workspace: string,
  attachments: readonly AttachedFile[],
): Promise<void> {
  const root = path.resolve(workspace);
  const targets = attachments.map((file) => {
    if (file.kind !== 'text') {
      throw new Error(
        `PiProvider: attachment ${file.path} has kind "${file.kind}"; only text files are supported`,
      );
    }
    const target = path.resolve(root, file.path);
    const relative = path.relative(root, target);
    if (
      path.isAbsolute(file.path) ||
      relative === '' ||
      relative.startsWith('..') ||
      path.isAbsolute(relative)
    ) {
      throw new Error(`PiProvider: attachment path escapes the workspace: ${file.path}`);
    }
    return { target, content: file.content };
  });
  for (const { target, content } of targets) {
    // oxlint-disable-next-line no-await-in-loop -- writes stay sequential so a later file can't race an earlier mkdir
    await mkdir(path.dirname(target), { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- same sequence as the mkdir above
    await writeFile(target, content, 'utf8');
  }
}

/** Creates the base commit and returns its sha; the diff is taken against it. */
export async function initBaseCommit(workspace: string): Promise<string> {
  await git(workspace, ['init', '-q']);
  await git(workspace, ['add', '-A']);
  await git(workspace, ['commit', '-q', '--allow-empty', '--no-verify', '-m', 'base']);
  const head = await git(workspace, ['rev-parse', 'HEAD']);
  return head.trim();
}

export function truncate(text: string, maxBytes: number): string {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.length <= maxBytes) {
    return text;
  }
  // Decoding a cut mid-character yields U+FFFD for the partial sequence.
  const kept = bytes.subarray(0, maxBytes).toString('utf8');
  return `${kept}\n[diff truncated: ${bytes.length - maxBytes} bytes omitted]`;
}

/**
 * Stat + full diff of everything the agent changed, committed or not.
 * Compared against the base sha so commits made by the agent are included.
 */
export async function collectDiff(
  workspace: string,
  base: string,
  maxBytes: number,
): Promise<string> {
  await git(workspace, ['add', '-A']);
  const statOutput = await git(workspace, ['diff', '--cached', '--stat', base]);
  const stat = statOutput.trimEnd();
  if (stat === '') {
    return '(no changes)';
  }
  const diff = await git(workspace, ['diff', '--cached', base]);
  return truncate(`${stat}\n\n${diff.trimEnd()}`, maxBytes);
}
