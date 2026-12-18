import { constants } from 'node:fs';
import {
  access,
  chmod,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';

import { withFileMutationQueue } from '@earendil-works/pi-coding-agent';
import type { EventBus } from '@earendil-works/pi-coding-agent';
import { createPatch } from 'diff';

import { isSshRouted } from './events.ts';
import { isPathWithin, privatePath, resolveToolPath } from './path.ts';
import { redactionMarker, sessionMask } from './secrets.ts';

interface Workspace {
  cwd: string;
  isProjectTrusted(): boolean;
}
interface Rename {
  path: string;
  before: string;
  after: string;
  count: number;
  expires: number;
}

const ttl = 5 * 60_000;
const maxBytes = 512 * 1024;

export function renamePlans(events: EventBus) {
  const plans = new Map<string, Rename>();
  let branch = new AbortController();
  function local(ctx: Workspace) {
    if (!ctx.isProjectTrusted() || isSshRouted(events)) {
      throw new Error('Requires a trusted local workspace.');
    }
  }
  function checkText(text: string) {
    if (redactionMarker.test(text) || sessionMask(events).mask(text) !== text) {
      throw new Error('Cannot preview a rename containing masked text.');
    }
  }
  async function snapshot(ctx: Workspace, path: string) {
    local(ctx);
    const root = await realpath(ctx.cwd);
    const requested = resolveToolPath(path, ctx.cwd);
    if (privatePath(requested)) {
      throw new Error('Expected a public TS/JS file in the workspace.');
    }
    const target = await realpath(requested);
    if (
      !isPathWithin(root, target) ||
      privatePath(target) ||
      !['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts'].includes(extname(target))
    ) {
      throw new Error('Expected a public TS/JS file in the workspace.');
    }
    const file = await stat(target);
    if (!file.isFile() || file.nlink !== 1 || file.size > maxBytes) {
      throw new Error('Expected a regular, unshared file up to 512 KiB.');
    }
    const before = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(await readFile(target));
    checkText(before);
    return { path: target, before, mode: file.mode & 0o777 };
  }
  function patch(ctx: Workspace, plan: Rename) {
    return createPatch(
      relative(ctx.cwd, plan.path),
      plan.before,
      plan.after,
      undefined,
      undefined,
      { context: 2 },
    );
  }
  return {
    clear(this: void) {
      branch.abort();
      branch = new AbortController();
      plans.clear();
    },
    async preview(ctx: Workspace, path: string, from: string, to: string) {
      const { signal } = branch;
      if (
        from === to ||
        !/^[A-Za-z_$][\w$]*$/u.test(from) ||
        !/^[A-Za-z_$][\w$]*$/u.test(to)
      ) {
        throw new Error('Use two different identifier names.');
      }
      const original = await snapshot(ctx, path);
      signal.throwIfAborted();
      const part = String.raw`[$\p{ID_Continue}\u200C\u200D]`;
      const pattern = new RegExp(
        `(?<!${part})${RegExp.escape(from)}(?!${part})`,
        'gu',
      );
      let count = 0;
      const after = original.before.replaceAll(pattern, () => {
        if (++count > 5000) {
          throw new Error('Too many matches for a single preview.');
        }
        return to;
      });
      if (!count) {
        throw new Error('No matching identifiers.');
      }
      checkText(after);
      const plan = { ...original, after, count, expires: Date.now() + ttl };
      const preview = patch(ctx, plan)
        .split('\n')
        .slice(0, 30)
        .join('\n')
        .slice(0, 8192);
      for (const [id, item] of plans) {
        if (item.expires <= Date.now() || plans.size >= 8) {
          plans.delete(id);
        }
      }
      const id = crypto.randomUUID();
      plans.set(id, plan);
      return { id, count, preview };
    },
    async apply(
      ctx: Workspace,
      id: string,
      caller: AbortSignal | undefined,
      confirm: (
        patch: string,
        count: number,
        path: string,
        signal: AbortSignal,
      ) => Promise<boolean>,
      authorize: (path: string) => Promise<void>,
    ) {
      local(ctx);
      const plan = plans.get(id);
      if (!plan) {
        throw new Error(
          'Plan missing or already used. Generate a new preview.',
        );
      }
      // Claim before the first await so parallel calls cannot share approval.
      plans.delete(id);
      const signal = caller
        ? AbortSignal.any([branch.signal, caller])
        : branch.signal;
      async function verify(item: Rename) {
        signal.throwIfAborted();
        const current = await snapshot(ctx, item.path);
        if (
          current.path !== item.path ||
          current.before !== item.before ||
          item.expires <= Date.now()
        ) {
          throw new Error('Plan is stale; generate a new preview.');
        }
        checkText(item.after);
        local(ctx);
        signal.throwIfAborted();
        return current.mode;
      }
      await verify(plan);
      if (
        !(await confirm(
          patch(ctx, plan),
          plan.count,
          relative(ctx.cwd, plan.path),
          signal,
        ))
      ) {
        return false;
      }
      await verify(plan);
      await authorize(plan.path);
      // Built-in edit permits fuzzy matches. Compare exact bytes inside the same queue instead.
      return withFileMutationQueue(plan.path, async () => {
        const mode = await verify(plan);
        await access(plan.path, constants.W_OK);
        const dir = await mkdtemp(join(dirname(plan.path), '.pi-rename-'));
        try {
          const staged = join(dir, 'replacement');
          await writeFile(staged, plan.after, {
            flag: 'wx',
            mode: 0o600,
            signal,
          });
          await chmod(staged, mode);
          if ((await verify(plan)) !== mode) {
            throw new Error('File mode changed during rename.');
          }
          await rename(staged, plan.path);
          return true;
        } finally {
          await rm(dir, { recursive: true, force: true });
        }
      });
    },
  };
}
