import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { aliasTier } from './tiers.ts';
import { isTier } from './types.ts';
import type { Tier } from './types.ts';

/** Filesystem access, injected so tests need no disk. */
export type AgentFs = {
  /** Modification time in ms, or 0 when the file does not exist. */
  readonly mtime: (path: string) => Promise<number>;
  readonly read: (path: string) => Promise<string>;
};

export const nodeFs: AgentFs = {
  mtime: async (path) => {
    try {
      const info = await stat(path);
      return info.mtimeMs;
    } catch {
      return 0;
    }
  },
  read: async (path) => {
    const text = await readFile(path, 'utf8');
    return text;
  },
};

const FRONTMATTER = /^---\r?\n(?<block>[\s\S]*?)\r?\n---/u;

function field(frontmatter: string, key: string): string | undefined {
  const match = new RegExp(`^${key}:[ \\t]*(.*)$`, 'mu').exec(frontmatter);
  const value = match?.[1]?.trim().replaceAll(/^['"]|['"]$/gu, '');
  return value === undefined || value === '' ? undefined : value;
}

/** `tier:` wins; otherwise a `model:` short name listed in the aliases. */
export function parseAgentTier(
  text: string,
  aliases: Readonly<Record<string, Tier>>,
): Tier | undefined {
  const block = FRONTMATTER.exec(text)?.groups?.['block'];
  if (block === undefined) {
    return undefined;
  }
  const tier = field(block, 'tier');
  if (isTier(tier)) {
    return tier;
  }
  const model = field(block, 'model');
  return model === undefined ? undefined : aliasTier(model, aliases);
}

export type TierReader = (agent: string) => Promise<Tier | undefined>;

/**
 * Reads an agent's tier from `<dir>/<agent>.md`, trying the directories in order. Results are
 * cached by path and modification time, so an edited file is re-read on the next spawn.
 */
export function createTierReader(options: {
  readonly dirs: () => readonly string[];
  readonly aliases: () => Readonly<Record<string, Tier>>;
  readonly fs: AgentFs;
}): TierReader {
  const cache = new Map<string, { readonly mtime: number; readonly tier: Tier | undefined }>();

  async function readCached(path: string, mtime: number): Promise<Tier | undefined> {
    const cached = cache.get(path);
    if (cached?.mtime === mtime) {
      return cached.tier;
    }
    const tier = parseAgentTier(await options.fs.read(path), options.aliases());
    cache.set(path, { mtime, tier });
    return tier;
  }

  async function firstExisting(
    agent: string,
  ): Promise<{ path: string; mtime: number } | undefined> {
    const found: Array<{ path: string; mtime: number }> = [];
    for (const dir of options.dirs()) {
      const path = join(dir, `${agent}.md`);
      // oxlint-disable-next-line no-await-in-loop -- the first directory that has the file wins
      const mtime = await options.fs.mtime(path);
      if (mtime > 0) {
        found.push({ path, mtime });
        break;
      }
    }
    return found.at(0);
  }

  return async (agent) => {
    const found = /^[\w.-]+$/u.test(agent) ? await firstExisting(agent) : undefined;
    return found === undefined ? undefined : readCached(found.path, found.mtime);
  };
}
