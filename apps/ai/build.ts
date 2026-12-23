import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, sep } from 'node:path';

import { discoverResources } from '@devastion/resources/discovery';

import type { DomainDefinition } from '../../domains/registry.ts';

// Pi discovers skills and prompts through the manifest. The Agent reads
// Roles from the package's `agents/` directory. Pi packages here carry no
// extensions.
const manifest = {
  name: '@devastion/ai-pi',
  private: true,
  keywords: ['pi-package'],
  pi: { skills: ['./skills'], prompts: ['./prompts'] },
};

/** `names` plus every Domain they require, transitively; all when empty. */
function selectDomains(
  domains: ReadonlyArray<DomainDefinition>,
  names: ReadonlyArray<string>,
): Set<string> {
  if (names.length === 0) {
    return new Set(domains.map(({ name }) => name));
  }
  const definitions = new Map(domains.map((domain) => [domain.name, domain]));
  const selected = new Set<string>();
  const pending = [...names];
  for (let name = pending.pop(); name !== undefined; name = pending.pop()) {
    const domain = definitions.get(name);
    if (!domain) {
      throw new Error(`Unknown domain: ${name}`);
    }
    if (!selected.has(name)) {
      selected.add(name);
      pending.push(...domain.requires);
    }
  }
  return selected;
}

/**
 * Writes the personal pi package to `<root>/dist/pi`: the Domains `names`
 * and their `requires`, or every Domain when `names` is empty.
 */
export function buildPi(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
  names: ReadonlyArray<string> = [],
): string {
  const selected = selectDomains(domains, names);
  const resources = discoverResources(root, domains).filter(({ owner }) =>
    selected.has(owner),
  );
  const out = join(root, 'dist', 'pi');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  for (const { kind, path } of resources) {
    // Skill evals are development fixtures, not part of the skill.
    cpSync(path, join(out, kind, basename(path)), {
      recursive: true,
      filter: (source) =>
        kind !== 'skills' ||
        !`${source}${sep}`.startsWith(join(path, 'evals', '')),
    });
  }
  writeFileSync(
    join(out, 'package.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  return out;
}
