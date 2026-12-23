import { relative } from 'node:path';

import type { DomainDefinition } from '../../domains/registry.ts';
import { buildCodex } from './build-codex.ts';
import { buildMarketplace } from './build-marketplace.ts';
import { buildPi } from './build.ts';
import type { Io } from './cli.ts';

/**
 * Writes every `dist/` target: the pi package for `names` (all when empty)
 * and the marketplace and loose Codex files for every Domain. Reports Role tools Claude lacks.
 */
export function buildDist({
  root,
  domains,
  names,
  io,
}: {
  readonly root: string;
  readonly domains: ReadonlyArray<DomainDefinition>;
  readonly names: ReadonlyArray<string>;
  readonly io: Io;
}): void {
  const pi = buildPi(root, domains, names);
  io.stdout(`Wrote ${relative(root, pi)}\n`);
  const marketplace = buildMarketplace(root, domains);
  io.stdout(`Wrote ${relative(root, marketplace.out)}\n`);
  for (const { domain, role, tools } of marketplace.dropped) {
    io.stderr(
      `Claude: Role ${domain}:${role} drops tools with no Claude name: ${tools.join(', ')}\n`,
    );
  }
  io.stdout(`Wrote ${relative(root, buildCodex(root, domains))}\n`);
}
