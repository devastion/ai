import { realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';

import { discoverResources, entryPoint } from '@devastion/resources/discovery';
import { readJsonObject } from '@devastion/shared/json';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  KeybindingsManager,
  SlashCommandInfo,
} from '@earendil-works/pi-coding-agent';
import { getAgentDir, VERSION } from '@earendil-works/pi-coding-agent';

import pkg from '../../../package.json' with { type: 'json' };
import { configDefaults } from '../config/defaults.ts';
import keybindingDefaults from '../config/keybindings.ts';
import { models, routerTargets } from '../config/models.ts';
import settingsDefaults from '../config/settings.ts';
import { budgetReport } from '../lib/budget.ts';
import { completeArgs } from '../lib/completions.ts';
import { isSshRouted, sandboxMode } from '../lib/events.ts';
import { packageReport } from '../lib/package-report.ts';
import { inspectSkills } from '../lib/skill-checks.ts';
import { agentNames, resolveAgent } from '../lib/subagent-agents.ts';
import { displayLabel, inspectText } from '../lib/ui/index.ts';
import { toast } from '../lib/ui/toast.ts';

const exportDir = resolve(import.meta.dirname, '../../../dist/agent');
const jsonLimit = 1024 * 1024;
type Source = SlashCommandInfo['sourceInfo'];

function origin(source: Source) {
  return `${source.scope}, ${source.origin}: ${displayLabel(source.path)}`;
}

function realpath(path: string) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}

function checkoutPackages(known: Set<string>) {
  try {
    const resources = discoverResources();
    return [
      packageReport('', resources) ?? '',
      '',
      'Checkout extensions without observed registrations (not proof of absence)',
      ...resources
        .filter(
          (item) =>
            item.enabled &&
            item.kind === 'extensions' &&
            !known.has(realpath(entryPoint(item))),
        )
        .map(
          (item) =>
            `  ${item.owner}/${item.name}: no command/tool registration observed`,
        ),
    ];
  } catch (error) {
    return [
      `Checkout package inventory unavailable: ${displayLabel(String(error))}`,
    ];
  }
}

function agentLines(ctx: ExtensionCommandContext, available: Set<string>) {
  try {
    const cwd = realpathSync(ctx.cwd);
    const names = agentNames(ctx, cwd);
    return [
      `Agent definitions (${names.length}; resolver scope, child availability not probed)`,
      ...names.flatMap((name) => {
        try {
          const agent = resolveAgent(name, ctx, cwd);
          const missing = agent.tools.filter((tool) => !available.has(tool));
          return [
            `  ${name}: ${displayLabel(agent.path)}; ${agent.skills.length} resolved skills`,
            ...agent.skills.map((path) => `    ${displayLabel(path)}`),
            ...(missing.length
              ? [
                  `    Not registered in this session: ${missing.join(', ')} (child registry may differ)`,
                ]
              : []),
          ];
        } catch (error) {
          const unavailable =
            error instanceof Error &&
            /^Unavailable subagent skills: [\w, .-]+$/.test(error.message);
          return [
            `  ${name}: ${unavailable ? error.message : 'definition or skill resolution failed'}`,
          ];
        }
      }),
    ];
  } catch {
    return ['Agent definitions: unavailable in resolver scope'];
  }
}

function modelLines(ctx: ExtensionCommandContext) {
  const { modelRegistry, model } = ctx;
  const targets = new Set(
    models.map((item) => `${item.provider}/${item.model}`),
  );
  const {
    provider: routerProvider,
    autoPlanning,
    reviewPlanning,
    implementation,
  } = routerTargets;
  for (const id of [autoPlanning, reviewPlanning, implementation]) {
    targets.add(`${routerProvider}/${id}`);
  }
  for (const route of ['auto', 'review']) {
    targets.add(`router/${route}`);
  }
  const missing = [...targets].filter((target) => {
    const [provider, id] = target.split('/', 2);
    return !provider || !id || modelRegistry.find(provider, id) === undefined;
  });
  const providerState = !model
    ? 'no model selected'
    : model.provider === 'router'
      ? 'virtual model selected'
      : modelRegistry.getProvider(model.provider)
        ? 'provider registered'
        : 'provider registration not observed';
  return [
    `  Selected: ${model ? displayLabel(`${model.provider}/${model.id}`) : 'none'} (${providerState}; no connectivity check)`,
    ...(missing.length
      ? missing.map((target) => `  Not in current registry: ${target}`)
      : ['  Repository model IDs are present in the registry']),
  ];
}

function configLines(pi: ExtensionAPI) {
  const active = new Map<string, unknown>(Object.entries(pi.getSettings()));
  return [
    'Generated exports (compared with the checkout)',
    ...[...configDefaults()].map(([path, expected]) => {
      const output = readJsonObject(join(exportDir, path), jsonLimit);
      if (output.state !== 'read') {
        return `  ${path}: ${output.state}; Pi does not load it from dist by default`;
      }
      return `  ${path}: ${isDeepStrictEqual(output.value, expected) ? 'matches checkout' : 'differs from checkout; export may be stale'}`;
    }),
    'Effective Pi setting entries (values omitted)',
    ...Object.entries(settingsDefaults).map(([key, expected]) => {
      const entry = active.get(key);
      if (entry === undefined) {
        return `  ${key}: absent from effective settings; Pi reader fallback applies`;
      }
      return `  ${key}: ${isDeepStrictEqual(entry, expected) ? 'matches checkout' : 'differs from checkout (effective configuration)'}`;
    }),
  ];
}

function bindingLines(keybindings: KeybindingsManager) {
  const selection = [
    'tui.select.up',
    'tui.select.down',
    'tui.select.pageUp',
    'tui.select.pageDown',
    'tui.select.confirm',
    'tui.select.cancel',
  ] as const;
  const claims = Map.groupBy(
    selection.flatMap((id) =>
      keybindings.getKeys(id).map((key) => ({ id, key })),
    ),
    ({ key }) => key,
  );
  return [
    'Active selection keybindings',
    ...selection.map((id) => {
      const configured = keybindings.getKeys(id);
      const expected = keybindingDefaults[id];
      const difference =
        expected !== undefined &&
        !isDeepStrictEqual(
          configured,
          Array.isArray(expected) ? expected : [expected],
        );
      return `  ${id}: ${displayLabel(configured.join(', ')) || 'unbound'}${difference ? ' (differs from checkout)' : ''}`;
    }),
    ...[...claims].flatMap(([key, entries]) =>
      entries.length > 1
        ? [
            `  Selection conflict: ${displayLabel(key)} → ${entries.map(({ id }) => id).join(', ')}`,
          ]
        : [],
    ),
    ...keybindings
      .getConflicts()
      .map(
        ({ key, keybindings: ids }) =>
          `  Overlapping custom claims (may be separate views): ${displayLabel(key)} → ${ids.map(displayLabel).join(', ')}`,
      ),
  ];
}

function inventory(pi: ExtensionAPI, ctx: ExtensionCommandContext) {
  const commands = pi.getCommands();
  const tools = pi.getAllTools();
  const skills = ctx.getSystemPromptOptions().skills ?? [];
  const active = new Set(pi.getActiveTools());
  const extensions = commands.filter(
    (command) => command.source === 'extension',
  );
  const prompts = commands.filter((command) => command.source === 'prompt');
  const toolSources = tools.filter(
    ({ sourceInfo }) => !['builtin', 'sdk'].includes(sourceInfo.source),
  );
  const knownExtensions = new Set(
    [...extensions, ...toolSources].map(({ sourceInfo }) =>
      realpath(sourceInfo.path),
    ),
  );
  const byName = Map.groupBy(commands, ({ name }) => name);
  const collisions = [...byName]
    .filter(([, group]) => group.length > 1)
    .map(([name]) => `  /${displayLabel(name)}: exposed by multiple sources`);
  const suffixes = extensions
    .filter(({ name }) => /:\d+$/.test(name))
    .map(
      ({ name }) =>
        `  /${displayLabel(name)}: numeric invocation suffix; see origin below`,
    );
  return {
    summary: `Pi ${VERSION} · ${active.size} active tools · ${prompts.length} prompts · ${skills.length} loaded skills. Full provenance requires TUI.`,
    lines: [
      `Pi: ${VERSION}`,
      `Runtime: Node ${process.versions.node}`,
      `Repository package manager: ${pkg.packageManager}`,
      `Agent directory: ${displayLabel(getAgentDir())}`,
      `Project trust: ${ctx.isProjectTrusted() ? 'active' : 'not active'}`,
      `Bash sandbox: ${isSshRouted(pi.events) ? 'not applied to SSH' : (sandboxMode(pi.events) ?? 'not loaded')} (use /sandbox doctor to test startup)`,
      '',
      ...configLines(pi),
      '',
      'Model catalog',
      ...modelLines(ctx),
      '',
      `Extensions observed via commands/tools (${knownExtensions.size}; partial)`,
      ...[...knownExtensions].map((path) => `  ${displayLabel(path)}`),
      '',
      ...checkoutPackages(knownExtensions),
      '',
      `Commands (${extensions.length} extension, ${prompts.length} prompt)`,
      ...collisions,
      ...suffixes,
      ...commands.map(
        ({ name, source, sourceInfo }) =>
          `  /${displayLabel(name)} [${source}] — ${origin(sourceInfo)}`,
      ),
      '',
      `Tools (${active.size} active, ${tools.length} registered)`,
      ...tools.map(
        ({ name, sourceInfo }) =>
          `  ${displayLabel(name)} [${active.has(name) ? 'active' : 'registered'}] — ${origin(sourceInfo)}`,
      ),
      '',
      `Loaded skills (${skills.length})`,
      ...skills.map(
        ({ name, sourceInfo, disableModelInvocation }) =>
          `  ${displayLabel(name)}${disableModelInvocation ? ' (manual only)' : ''} — ${origin(sourceInfo)}`,
      ),
      '',
      ...agentLines(ctx, new Set(tools.map(({ name }) => name))),
    ],
  };
}

export default function doctor(pi: ExtensionAPI): void {
  pi.registerCommand('doctor', {
    description: 'Inspect the running Pi installation without changing it',
    getArgumentCompletions: completeArgs(['skills', 'budget']),
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        process.stderr.write('/doctor requires TUI or RPC.\n');
        return;
      }
      if (args.trim() === 'budget') {
        const report = budgetReport(pi, ctx);
        if (ctx.mode === 'tui') {
          await inspectText(ctx, 'Prompt budget', report);
        } else {
          toast(ctx, report, 'info');
        }
        return;
      }
      if (args.trim() === 'skills') {
        const skills = ctx.getSystemPromptOptions().skills ?? [];
        const checks = inspectSkills(
          new Set(skills.map(({ name }) => name)),
          new Set(pi.getActiveTools()),
        );
        if (ctx.mode === 'tui') {
          await inspectText(ctx, 'Pi skill checks', checks);
        } else {
          toast(ctx, checks, 'info');
        }
        return;
      }
      if (args.trim()) {
        toast(ctx, 'Usage: /doctor [skills|budget]', 'warning');
        return;
      }
      const report = inventory(pi, ctx);
      if (ctx.mode !== 'tui') {
        toast(ctx, report.summary, 'info');
        return;
      }
      await inspectText(ctx, 'Pi Doctor', (keybindings) =>
        [...report.lines, '', ...bindingLines(keybindings)].join('\n'),
      );
    },
  });
}
