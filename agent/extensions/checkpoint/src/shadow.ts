import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, realpath, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { GitError } from './errors.ts';
import { excludeFileText } from './excludes.ts';
import { tryReaddir, tryReadText, tryStat } from './fs-safe.ts';

export type GitRun = {
  readonly args: readonly string[];
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
  readonly input?: string;
  readonly timeoutMs: number;
};

export type GitResult = {
  /** `undefined` when git did not exit normally, e.g. after a timeout kill. */
  readonly code: number | undefined;
  readonly stdout: string;
  readonly stderr: string;
  readonly timedOut: boolean;
  /** Set when the process did not start, e.g. `ENOENT` when git is not installed. */
  readonly spawnError?: string;
};

/** Runs one git process. Injectable because `pi.exec` takes neither an environment nor stdin. */
export type GitRunner = (run: GitRun) => Promise<GitResult>;

function ignoreBrokenPipe(): void {
  // git can exit before reading its input; the exit code reports the failure.
}

export async function realGitRunner(run: GitRun): Promise<GitResult> {
  // oxlint-disable-next-line promise/avoid-new -- a child process reports through events, not promises
  const result = await new Promise<GitResult>((resolve) => {
    const child = spawn('git', [...run.args], {
      cwd: run.cwd,
      env: { ...process.env, ...run.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, run.timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      err.push(chunk);
    });
    child.stdin.on('error', ignoreBrokenPipe);
    child.on('error', (error: NodeJS.ErrnoException) => {
      clearTimeout(timer);
      resolve({
        code: undefined,
        stdout: '',
        stderr: error.message,
        timedOut: false,
        spawnError: error.code ?? error.message,
      });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        code: code ?? undefined,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        timedOut,
      });
    });
    child.stdin.end(run.input ?? '');
  });
  return result;
}

const HASH_LENGTH = 16;

/** `<root>/<sha256(realpath(cwd)) first 16 hex>`: one shadow repo per project. */
export async function shadowDirFor(root: string, cwd: string): Promise<string> {
  const real = await realpath(cwd);
  return join(root, createHash('sha256').update(real).digest('hex').slice(0, HASH_LENGTH));
}

export function refName(sessionId: string): string {
  return `refs/pi/${sessionId}`;
}

export type GitOptions = {
  readonly input?: string;
  /** Return the result instead of throwing when git exits non-zero. */
  readonly allowFailure?: boolean;
  readonly timeoutMs?: number;
  readonly env?: Readonly<Record<string, string>>;
};

export type ShadowInit = {
  readonly dir: string;
  readonly workTree: string;
  readonly sessionId: string;
  readonly run: GitRunner;
  readonly timeoutMs: number;
};

/** One session's view of the shadow repo: its own index, the project directory as work tree. */
export class Shadow {
  public readonly dir: string;
  public readonly workTree: string;
  public readonly sessionId: string;
  private readonly runner: GitRunner;
  private readonly timeoutMs: number;

  public constructor(init: ShadowInit) {
    this.dir = init.dir;
    this.workTree = init.workTree;
    this.sessionId = init.sessionId;
    this.runner = init.run;
    this.timeoutMs = init.timeoutMs;
  }

  public get ref(): string {
    return refName(this.sessionId);
  }

  public indexPath(sessionId = this.sessionId): string {
    return join(this.dir, `index-${sessionId}`);
  }

  /** Creates the bare repo on first use and refreshes `info/exclude`. */
  public async ensure(extraExcludes: readonly string[]): Promise<void> {
    if (!(await this.exists())) {
      await mkdir(this.dir, { recursive: true });
      try {
        await this.execute({ args: ['init', '--bare', '--quiet', this.dir], cwd: this.dir });
      } catch (error: unknown) {
        // Another session of the same project may have created it a moment ago.
        if (!(await this.exists())) {
          throw error;
        }
      }
    }
    await this.writeExcludes(excludeFileText(extraExcludes));
  }

  /** Replaces the file in one step so a concurrent git process never reads half of it. */
  private async writeExcludes(text: string): Promise<void> {
    const path = join(this.dir, 'info', 'exclude');
    const current = await tryReadText(path);
    if (current === text) {
      return;
    }
    await mkdir(join(this.dir, 'info'), { recursive: true });
    const temp = `${path}.${this.sessionId}.tmp`;
    await writeFile(temp, text);
    await rename(temp, path);
  }

  public async exists(): Promise<boolean> {
    const head = await tryStat(join(this.dir, 'HEAD'));
    return head !== undefined;
  }

  private async execute(run: {
    args: readonly string[];
    cwd: string;
    input?: string;
    timeoutMs?: number;
    env?: Readonly<Record<string, string>>;
  }): Promise<GitResult> {
    const result = await this.runner({
      args: run.args,
      cwd: run.cwd,
      env: {
        GIT_INDEX_FILE: this.indexPath(),
        GIT_AUTHOR_NAME: 'pi',
        GIT_AUTHOR_EMAIL: 'pi@localhost',
        GIT_COMMITTER_NAME: 'pi',
        GIT_COMMITTER_EMAIL: 'pi@localhost',
        GIT_TERMINAL_PROMPT: '0',
        ...run.env,
      },
      ...(run.input === undefined ? {} : { input: run.input }),
      timeoutMs: run.timeoutMs ?? this.timeoutMs,
    });
    if (result.spawnError === 'ENOENT') {
      throw new GitError('missing', 'git is not installed');
    }
    if (result.timedOut) {
      throw new GitError(
        'timeout',
        `git ${run.args.at(0) ?? ''} timed out after ${String(run.timeoutMs ?? this.timeoutMs)} ms`,
      );
    }
    return result;
  }

  /** Runs `git <args>` against the shadow repo and returns stdout. */
  public async git(args: readonly string[], options: GitOptions = {}): Promise<string> {
    const result = await this.gitResult(args, options);
    return result.stdout;
  }

  /** Like {@link Shadow.git}, with the output trimmed to one value. */
  public async gitLine(args: readonly string[], options: GitOptions = {}): Promise<string> {
    const output = await this.git(args, options);
    return output.trim();
  }

  public async gitResult(args: readonly string[], options: GitOptions = {}): Promise<GitResult> {
    const result = await this.execute({
      args: [
        '--git-dir',
        this.dir,
        '--work-tree',
        this.workTree,
        '--literal-pathspecs',
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgsign=false',
        '-c',
        'gc.auto=0',
        '-c',
        'core.fsmonitor=false',
        '-c',
        'core.autocrlf=false',
        ...args,
      ],
      cwd: this.workTree,
      ...(options.input === undefined ? {} : { input: options.input }),
      ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
      ...(options.env === undefined ? {} : { env: options.env }),
    });
    if (result.code !== 0 && options.allowFailure !== true) {
      throw new GitError(
        'failed',
        `git ${args.at(0) ?? ''} failed (${String(result.code)}): ${result.stderr.trim()}`,
      );
    }
    return result;
  }
}

/** Bytes under `dir`, like `du -s` but without a subprocess. */
export async function diskUsageBytes(dir: string): Promise<number> {
  let total = 0;
  const entries = await tryReaddir(dir);
  const sizes = await Promise.all(
    entries.map(async (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        return diskUsageBytes(path);
      }
      const info = await tryStat(path);
      return info?.size ?? 0;
    }),
  );
  for (const size of sizes) {
    total += size;
  }
  return total;
}
