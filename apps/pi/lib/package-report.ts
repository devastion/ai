import {
  discoverResources,
  resourceKinds,
} from '@devastion/resources/discovery';
import type { Resource } from '@devastion/resources/discovery';

import { domains } from '../../../domains/registry.ts';
import { enabledDomains } from '../config/domains.ts';

const enabled = new Set<string>(enabledDomains);
const groups = [
  { name: 'global', enabled: true, requires: [] },
  ...domains.map((domain) => ({
    ...domain,
    enabled: enabled.has(domain.name),
  })),
];

function counts(items: Array<Resource>) {
  return resourceKinds
    .flatMap((kind) => {
      const count = items.filter((item) => item.kind === kind).length;
      return count
        ? [`${count} ${count === 1 ? kind.slice(0, -1) : kind}`]
        : [];
    })
    .join(' · ');
}

export function packageReport(filter: string, resources = discoverResources()) {
  const selected = groups.filter((group) => !filter || group.name === filter);
  if (!selected.length) {
    return undefined;
  }
  const lines = filter
    ? []
    : [
        `Checkout · ${enabledDomains.length}/${domains.length} domains enabled`,
        counts(resources.filter((item) => item.enabled)),
        '',
      ];
  for (const { name, enabled, requires } of selected) {
    const items = resources.filter((item) => item.owner === name);
    const status = enabled ? 'enabled' : 'disabled';
    const deps = requires.length ? ` · requires ${requires.join(', ')}` : '';
    if (!filter) {
      lines.push(`${name} · ${status} · ${counts(items)}${deps}`);
      continue;
    }
    const dir = name === 'global' ? 'apps/pi/extensions/' : `domains/${name}/`;
    lines.push(`${dir} · ${status}${deps}`);
    for (const kind of resourceKinds) {
      const names = items
        .filter((item) => item.kind === kind)
        .map((item) => (kind === 'prompts' ? `/${item.name}` : item.name));
      if (names.length) {
        lines.push('', `${kind} (${names.length})`, names.join(', '));
      }
    }
  }
  if (!filter) {
    lines.push(
      '',
      'Use /packages <name> for contents or /doctor for the running session.',
    );
  }
  return lines.join('\n');
}
