import { discoverResources } from '@devastion/resources/discovery';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { domains as packages } from '../../../domains/registry.ts';
import { toast } from './ui/toast.ts';

const profiles = new Map<string, Array<string>>([
  ['full', []],
  ['minimal', []],
  ['code', ['testing']],
  ['research', ['research']],
  ['writing', ['writing']],
  ['review', ['code', 'testing']],
]);
export const profileNames = [...profiles.keys()];
const key = 'package-profile';
const core = new Set([
  'read',
  'ls',
  'find',
  'grep',
  'ask',
  'context_search',
  'context_get',
]);
const editing = new Set(['edit', 'write', 'bash']);
const web = new Set(['github', 'web_fetch', 'web_search', 'docs_fetch']);

export function selection(name: string) {
  const owners = new Set(profiles.get(name));
  for (const owner of owners) {
    for (const dep of packages.find((p) => p.name === owner)?.requires ?? []) {
      owners.add(dep);
    }
  }
  return (tool: string) =>
    name === 'full' ||
    core.has(tool) ||
    (name !== 'review' && editing.has(tool)) ||
    (name === 'research' && web.has(tool)) ||
    (owners.has('code') && tool.startsWith('lsp_')) ||
    (owners.has('code') &&
      ['workspace_overview', 'structural_search', 'refactor_plan'].includes(
        tool,
      )) ||
    (name === 'code' && tool === 'refactor_apply') ||
    (owners.size > 0 && name !== 'review' && tool === 'subagent');
}

export function currentProfile(ctx: ExtensionContext) {
  const last = ctx.sessionManager
    .getBranch()
    .findLast((entry) => entry.type === 'custom' && entry.customType === key);
  const value = last?.type === 'custom' ? last.data : undefined;
  return typeof value === 'string' && profiles.has(value) ? value : 'full';
}

export function installProfiles(pi: ExtensionAPI) {
  const skills = new Map(
    discoverResources()
      .filter((resource) => resource.kind === 'skills' && resource.enabled)
      .map((resource) => [resource.name, resource.owner]),
  );
  const status = (ctx: ExtensionContext, name: string) => {
    if (ctx.hasUI) {
      ctx.ui.setStatus(key, name === 'full' ? undefined : `profile:${name}`);
    }
  };
  pi.on('session_start', (_, ctx) => status(ctx, currentProfile(ctx)));
  pi.on('session_tree', (_, ctx) => status(ctx, currentProfile(ctx)));

  let lastEstimate = 'Profile estimates appear after a prompt is prepared.';
  pi.events.on('profiles:request', () =>
    pi.events.emit('profiles:estimate', lastEstimate),
  );
  pi.on('before_agent_start', ({ systemPromptOptions: options }, ctx) => {
    const name = currentProfile(ctx);
    const tools = pi
      .getAllTools()
      .filter((tool) => options.selectedTools.includes(tool.name));
    const estimates = profileNames.map((profile) => {
      const allows = selection(profile);
      const owners = new Set(profiles.get(profile));
      for (const owner of owners) {
        for (const dep of packages.find((pkg) => pkg.name === owner)
          ?.requires ?? []) {
          owners.add(dep);
        }
      }
      const visible = options.skills.filter(
        (skill) =>
          profile === 'full' || owners.has(skills.get(skill.name) ?? ''),
      );
      const declarations = tools
        .filter((tool) => allows(tool.name))
        .map(({ name: toolName, description, parameters }) => ({
          toolName,
          description,
          parameters,
        }));
      const chars =
        JSON.stringify(declarations).length +
        JSON.stringify(
          visible
            .filter((skill) => !skill.disableModelInvocation)
            .map((skill) => [skill.name, skill.description, skill.filePath]),
        ).length;
      return { profile, visible, allows, tokens: Math.ceil(chars / 4) };
    });
    const selected = estimates.find((estimate) => estimate.profile === name);
    if (selected && name !== 'full') {
      options.skills = selected.visible;
      options.selectedTools = options.selectedTools.filter(selected.allows);
    }
    const full = estimates[0]?.tokens ?? 0;
    lastEstimate = estimates
      .map(
        (estimate) =>
          `${estimate.profile}: ~${estimate.tokens} (${full - estimate.tokens} saved)`,
      )
      .join(' · ');
    pi.events.emit('profiles:estimate', lastEstimate);
  });
  return (name: string, ctx: ExtensionContext) => {
    if (!profiles.has(name)) {
      toast(ctx, `Choose: ${profileNames.join(', ')}`, 'warning');
      return;
    }
    pi.appendEntry(key, name);
    status(ctx, name);
    toast(
      ctx,
      `Profile: ${name} · next prompt. Visibility only, not permissions.`,
      'info',
    );
  };
}
