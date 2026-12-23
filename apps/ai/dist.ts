import { relative } from 'node:path';

import type { DomainDefinition } from '../../domains/registry.ts';
import { buildMarketplace } from './build-marketplace.ts';
import { buildPi } from './build.ts';
import type { Io } from './cli.ts';

/**
 * Writes every `dist/` target: the pi package for `names` (all when empty)
 * and the marketplace for every Domain. Reports Role tools Claude lacks.
 */
export function buildDist(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
  names: ReadonlyArray<string>,
  io: Io,
): void {
  const pi = buildPi(root, domains, names);
  io.stdout(`Wrote ${relative(root, pi)}\n`);
  const marketplace = buildMarketplace(root, domains);
  io.stdout(`Wrote ${relative(root, marketplace.out)}\n`);
  for (const { domain, role, tools } of marketplace.dropped) {
    io.stderr(
      `Claude: Role ${domain}:${role} drops tools with no Claude name: ${tools.join(', ')}\n`,
    );
  }
}
