import { readFileSync } from 'node:fs';

import { discoverResources } from '@devastion/resources/discovery';

import type { DomainDefinition } from '../../domains/registry.ts';
import { findNetworkTools, hasWritingTool, isReadOnly } from './build-codex.ts';
import { findDroppedTools } from './build-marketplace.ts';
import { parseRole } from './role.ts';

// The Harnesses a gap can belong to, in report order.
const gapHarnesses = ['Claude', 'Codex'] as const;

/** Something a Harness skips or reduces when `ai build` writes it. */
interface Gap {
  readonly harness: (typeof gapHarnesses)[number];
  readonly resource: string;
  readonly gap: string;
}

/** What Codex's sandbox does for a Role, since Codex has no tool allowlist. */
function describeCodexSandbox(tools: ReadonlyArray<string>): string {
  if (isReadOnly(tools)) {
    return 'runs read-only';
  }
  const network = findNetworkTools(tools);
  if (network.length > 0 && !hasWritingTool(tools)) {
    return `not read-only, since Codex's read-only sandbox blocks the network tools (${network.join(', ')})`;
  }
  return 'every tool is available';
}

/** Every gap `ai build` leaves in each Harness. Gaps are never errors. */
function findHarnessGaps(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
): Array<Gap> {
  const gaps: Array<Gap> = [];
  for (const { kind, owner, name, path } of discoverResources(root, domains)) {
    if (kind === 'prompts') {
      gaps.push({
        harness: 'Codex',
        resource: `prompt ${owner}:${name}`,
        gap: `deprecated ~/.codex/prompts location, run as /prompts:${name}`,
      });
    }
    if (kind !== 'agents') {
      continue;
    }
    const resource = `role ${owner}:${name}`;
    const { tools, skills } = parseRole(readFileSync(path, 'utf8'));
    const unnamed = findDroppedTools(tools);
    if (unnamed.length > 0) {
      gaps.push({
        harness: 'Claude',
        resource,
        gap: `drops tools with no Claude name: ${unnamed.join(', ')}`,
      });
    }
    if (tools.length > 0) {
      gaps.push({
        harness: 'Codex',
        resource,
        gap: `no tool allowlist (${tools.join(', ')}); ${describeCodexSandbox(tools)}`,
      });
    }
    if (skills.length > 0) {
      gaps.push({
        harness: 'Codex',
        resource,
        gap: `no skills list (${skills.join(', ')})`,
      });
    }
  }
  return gaps;
}

/** The gap report, grouped by Harness; empty when nothing is lost. */
export function formatGapReport(
  root: string,
  domains: ReadonlyArray<DomainDefinition>,
): string {
  const gaps = findHarnessGaps(root, domains);
  if (gaps.length === 0) {
    return '';
  }
  const lines = ['Gaps (skipped or reduced; not errors):'];
  for (const harness of gapHarnesses) {
    const own = gaps.filter((gap) => gap.harness === harness);
    if (own.length > 0) {
      lines.push(harness, ...own.map((g) => `  ${g.resource}: ${g.gap}`));
    }
  }
  return `${lines.join('\n')}\n`;
}
