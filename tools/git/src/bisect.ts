import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGit } from './run.ts';
import type { RunOptions } from './run.ts';

export interface Probe {
  command: string;
  args?: ReadonlyArray<string>;
  timeoutMs?: number;
}

export type Verdict = 'good' | 'bad' | 'skip';

export interface BisectStep {
  commit: string;
  verdict: Verdict;
}

export interface BisectReport {
  ok: true;
  good: string;
  bad: string;
  commits: number;
  first: string | undefined;
  remaining: Array<string>;
  steps: Array<BisectStep>;
}

export interface BisectRefusal {
  ok: false;
  reason: string;
  output: string;
  steps: Array<BisectStep>;
}

interface ProbeRun {
  code: number | undefined;
  output: string;
}

const OUTPUT_TAIL = 4000;
const FIRST_BAD = /^([0-9a-f]{40,64}) is the first '?bad'? commit$/m;
const ONLY_SKIPPED = /could be any of:\n((?:[0-9a-f]{40,64}\n)+)/;

function refuse(
  reason: string,
  output = '',
  steps: Array<BisectStep> = [],
): BisectRefusal {
  return { ok: false, reason, output, steps };
}

function short(commit: string): string {
  return commit.slice(0, 12);
}

function verdictOf(code: number | undefined): Verdict | undefined {
  if (code === 0) {
    return 'good';
  }
  if (code === 125) {
    return 'skip';
  }
  return code !== undefined && code > 0 && code < 128 ? 'bad' : undefined;
}

function exitText(code: number | undefined): string {
  return code === undefined
    ? 'did not exit normally'
    : `exited with ${String(code)}`;
}

function runProbe(
  cwd: string,
  probe: Probe,
  signal?: AbortSignal,
): Promise<ProbeRun> {
  return new Promise((resolve) => {
    let output = '';
    let settled = false;
    const settle = (code: number | undefined, extra = ''): void => {
      if (!settled) {
        settled = true;
        resolve({ code, output: (output + extra).slice(-OUTPUT_TAIL) });
      }
    };
    const keep = (chunk: Buffer): void => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_TAIL);
    };
    const child = spawn(probe.command, probe.args ?? [], {
      cwd,
      signal,
      timeout: probe.timeoutMs,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    child.on('error', (error) => settle(undefined, error.message));
    child.on('close', (code) => settle(code ?? undefined));
  });
}

async function commitOf(
  cwd: string,
  ref: string,
  options: RunOptions,
): Promise<string | undefined> {
  const run = await runGit(
    cwd,
    ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`],
    options,
  );
  return run.ok ? run.stdout.trim() : undefined;
}

async function probeAt(
  tree: string,
  commit: string,
  probe: Probe,
  options: RunOptions,
): Promise<ProbeRun> {
  const checkout = await runGit(
    tree,
    ['checkout', '--quiet', '--detach', commit],
    options,
  );
  if (!checkout.ok) {
    return { code: undefined, output: checkout.stderr };
  }
  return runProbe(tree, probe, options.signal);
}

function endOf(
  text: string,
): Pick<BisectReport, 'first' | 'remaining'> | undefined {
  const first = FIRST_BAD.exec(text);
  if (first !== null) {
    return { first: first[1], remaining: [] };
  }
  const skipped = ONLY_SKIPPED.exec(text);
  if (skipped !== null) {
    return { first: undefined, remaining: skipped[1].trim().split('\n') };
  }
  return undefined;
}

async function search(
  tree: string,
  good: string,
  bad: string,
  probe: Probe,
  options: RunOptions,
): Promise<
  Pick<BisectReport, 'first' | 'remaining' | 'steps'> | BisectRefusal
> {
  const atBad = await probeAt(tree, bad, probe, options);
  if (verdictOf(atBad.code) !== 'bad') {
    return refuse(
      `the probe ${exitText(atBad.code)} at ${short(bad)}: it does not reproduce the failure`,
      atBad.output,
    );
  }
  const atGood = await probeAt(tree, good, probe, options);
  if (verdictOf(atGood.code) !== 'good') {
    return refuse(
      `the probe ${exitText(atGood.code)} at ${short(good)}: pick an older good commit or fix the probe`,
      atGood.output,
    );
  }
  const steps: Array<BisectStep> = [];
  let run = await runGit(tree, ['bisect', 'start', bad, good], options);
  for (;;) {
    const end = endOf(`${run.stdout}\n${run.stderr}`);
    if (end !== undefined) {
      return { ...end, steps };
    }
    if (!run.ok) {
      return refuse(`git bisect failed: ${run.stderr}`, run.stdout, steps);
    }
    const head = await commitOf(tree, 'HEAD', options);
    if (head === undefined) {
      return refuse('git bisect left no commit checked out', '', steps);
    }
    if (steps.some((step) => step.commit === head)) {
      return refuse(
        `git bisect returned ${short(head)} twice: ${run.stdout}`,
        run.stderr,
        steps,
      );
    }
    const result = await runProbe(tree, probe, options.signal);
    const verdict = verdictOf(result.code);
    if (verdict === undefined) {
      return refuse(
        `the probe ${exitText(result.code)} at ${short(head)}: bisect stopped`,
        result.output,
        steps,
      );
    }
    steps.push({ commit: head, verdict });
    run = await runGit(tree, ['bisect', verdict], options);
  }
}

async function removeTree(cwd: string, tree: string): Promise<void> {
  const removed = await runGit(cwd, ['worktree', 'remove', '--force', tree]);
  if (!removed.ok) {
    await rm(tree, { recursive: true, force: true });
  }
  await runGit(cwd, ['worktree', 'prune']);
}

export async function bisect(
  cwd: string,
  goodRef: string,
  badRef: string,
  probe: Probe,
  options: RunOptions = {},
): Promise<BisectReport | BisectRefusal> {
  const good = await commitOf(cwd, goodRef, options);
  if (good === undefined) {
    return refuse(`${goodRef} is not a commit`);
  }
  const bad = await commitOf(cwd, badRef, options);
  if (bad === undefined) {
    return refuse(`${badRef} is not a commit`);
  }
  if (good === bad) {
    return refuse(`${goodRef} and ${badRef} are the same commit`);
  }
  const ancestry = await runGit(
    cwd,
    ['merge-base', '--is-ancestor', good, bad],
    options,
  );
  if (!ancestry.ok) {
    return refuse(`${goodRef} is not an ancestor of ${badRef}`);
  }
  const count = await runGit(
    cwd,
    ['rev-list', '--count', `${good}..${bad}`],
    options,
  );
  const tree = await mkdtemp(join(tmpdir(), 'bisect-'));
  try {
    const added = await runGit(
      cwd,
      ['worktree', 'add', '--quiet', '--detach', tree, bad],
      options,
    );
    if (!added.ok) {
      return refuse(`git worktree add failed: ${added.stderr}`);
    }
    const found = await search(tree, good, bad, probe, options);
    if ('ok' in found) {
      return found;
    }
    return {
      ok: true,
      good,
      bad,
      commits: Number(count.stdout.trim()),
      ...found,
    };
  } finally {
    await removeTree(cwd, tree);
  }
}
