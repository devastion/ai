import { statSync } from 'node:fs';
import { join } from 'node:path';
import { repoInfo } from './availability.ts';
import type { RepoInfo } from './availability.ts';
import { status } from './query.ts';
import type { Query } from './query.ts';
import type { RepoStatus } from './parse/status.ts';

export interface CachedStatus {
  info: RepoInfo;
  status: Query<RepoStatus>;
}

function mtime(path: string): number {
  try {
    return statSync(path).mtimeMs;
  } catch {
    return 0;
  }
}

export function fingerprint(info: RepoInfo): string {
  return [
    mtime(join(info.gitDir, 'index')),
    mtime(join(info.gitDir, 'HEAD')),
    mtime(join(info.commonDir, 'packed-refs')),
    mtime(join(info.commonDir, 'refs', 'heads')),
    mtime(join(info.commonDir, 'refs', 'remotes')),
    mtime(info.toplevel),
  ].join(':');
}

export class RepoCache {
  readonly #entries = new Map<string, { print: string; value: CachedStatus }>();

  async status(
    cwd: string,
    signal?: AbortSignal,
  ): Promise<CachedStatus | undefined> {
    const info = await repoInfo(cwd, signal);
    if (!info.ok) {
      return undefined;
    }
    const print = fingerprint(info);
    const hit = this.#entries.get(info.toplevel);
    if (hit !== undefined && hit.print === print) {
      return hit.value;
    }
    const value: CachedStatus = {
      info,
      status: await status(info.toplevel, { signal }),
    };
    this.#entries.set(info.toplevel, { print, value });
    return value;
  }

  invalidate(root?: string): void {
    if (root === undefined) {
      this.#entries.clear();
    } else {
      this.#entries.delete(root);
    }
  }
}
