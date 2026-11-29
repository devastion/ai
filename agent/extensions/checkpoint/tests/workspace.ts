import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

// Git reads HOME for its global config. Pointing it at an empty directory keeps the user's
// configuration (hooks path, excludes file, signing) out of every test.
const HOME_PARENT = join(tmpdir(), 'checkpoint-home-');
const HOME = realpathSync(mkdtempSync(HOME_PARENT));
process.env['HOME'] = HOME;
process.env['GIT_CONFIG_NOSYSTEM'] = '1';
process.env['GIT_CONFIG_GLOBAL'] = join(HOME, '.gitconfig');
writeFileSync(join(HOME, '.gitconfig'), '');

export function gitAvailable(): boolean {
  return spawnSync('git', ['--version']).status === 0;
}

export type Workspace = {
  /** The project directory; not a git repository unless the test makes it one. */
  readonly project: string;
  /** Where shadow repos live. */
  readonly shadowRoot: string;
  readonly cleanup: () => void;
};

export function createWorkspace(): Workspace {
  const prefix = join(tmpdir(), 'checkpoint-ws-');
  const root = realpathSync(mkdtempSync(prefix));
  const project = join(root, 'project');
  mkdirSync(project);
  return {
    project,
    shadowRoot: join(root, 'shadows'),
    cleanup: () => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export function write(project: string, path: string, content: string | Buffer): void {
  const full = join(project, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
}

/** Runs the user's own git in `cwd`. */
export function userGit(cwd: string, ...args: string[]): string {
  return execFileSync(
    'git',
    ['-c', 'user.name=me', '-c', 'user.email=me@example.com', '-c', 'init.defaultBranch=main', ...args],
    { cwd, encoding: 'utf8' },
  );
}
