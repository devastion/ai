import { readFile } from 'node:fs/promises';

import { parseConfigFile } from './config-schema.ts';
import type { AllowEntry, ConfigFile, NonInteractive } from './config-schema.ts';
import { DEFAULT_RULES } from './rules.ts';
import type { Action, Rule, RuleSource } from './rules.ts';
import { BUILTIN_TOOL_KINDS, PROTECTED_TOOLS } from './tools.ts';
import type { ConfiguredToolKind } from './tools.ts';

export type EffectiveRule = Rule & { readonly source: RuleSource };

export type GuardConfig = {
  /** Default rules with overrides applied, then global custom rules, then project custom rules. */
  readonly rules: readonly EffectiveRule[];
  readonly allow: readonly AllowEntry[];
  readonly extraRoots: readonly string[];
  readonly toolKinds: Readonly<Record<string, ConfiguredToolKind>>;
  readonly nonInteractive: NonInteractive;
  readonly confirmTimeoutMs: number;
};

export type LoadResult = {
  readonly config: GuardConfig;
  /** Config files that were read and applied. */
  readonly loaded: readonly string[];
  /** Messages for `ctx.ui.notify(…, 'warning')`. */
  readonly warnings: readonly string[];
};

export const DEFAULT_CONFIRM_TIMEOUT_MS = 300_000;

const ACTION_RANK: Readonly<Record<Action, number>> = { allow: 0, ask: 1, deny: 2 };

function withSource(rules: readonly Rule[], source: RuleSource): EffectiveRule[] {
  const result: EffectiveRule[] = [];
  for (const rule of rules) {
    result.push({ ...rule, source });
  }
  return result;
}

export function defaultConfig(): GuardConfig {
  return {
    rules: withSource(DEFAULT_RULES, 'default'),
    allow: [],
    extraRoots: [],
    toolKinds: {},
    nonInteractive: 'deny',
    confirmTimeoutMs: DEFAULT_CONFIRM_TIMEOUT_MS,
  };
}

function withOverrides(
  rules: readonly EffectiveRule[],
  overrides: Readonly<Record<string, Action>>,
  source: RuleSource,
): EffectiveRule[] {
  const result: EffectiveRule[] = [];
  for (const rule of rules) {
    const action = overrides[rule.id];
    result.push(action === undefined ? rule : { ...rule, action, source });
  }
  return result;
}

/** Merge the global file. It may add rules, override actions, define `allow`, roots and tool kinds. */
export function applyGlobal(base: GuardConfig, file: ConfigFile): GuardConfig {
  return {
    rules: [
      ...withOverrides(base.rules, file.overrides, 'global'),
      ...withSource(file.rules, 'global'),
    ],
    allow: [...base.allow, ...file.allow],
    extraRoots: [...base.extraRoots, ...file.extraRoots],
    toolKinds: { ...base.toolKinds, ...file.toolKinds },
    nonInteractive: file.nonInteractive ?? base.nonInteractive,
    confirmTimeoutMs: file.confirmTimeoutMs ?? base.confirmTimeoutMs,
  };
}

/** Keys that only the global file may set, because setting them can loosen policy. */
function globalOnlyKeys(file: ConfigFile): string[] {
  const present: Readonly<Record<string, boolean>> = {
    allow: file.allow.length > 0,
    extraRoots: file.extraRoots.length > 0,
    nonInteractive: file.nonInteractive !== undefined,
    confirmTimeoutMs: file.confirmTimeoutMs !== undefined,
  };
  return Object.keys(present).filter((key) => present[key] === true);
}

function isRaise(base: GuardConfig, id: string, action: Action): boolean {
  const current = base.rules.find((rule) => rule.id === id)?.action ?? 'allow';
  return ACTION_RANK[action] > ACTION_RANK[current];
}

function splitOverrides(
  base: GuardConfig,
  overrides: Readonly<Record<string, Action>>,
): { raised: Record<string, Action>; ignored: string[] } {
  const raised: Record<string, Action> = {};
  const ignored: string[] = [];
  for (const [id, action] of Object.entries(overrides)) {
    if (isRaise(base, id, action)) {
      raised[id] = action;
    } else {
      ignored.push(`overrides.${id}`);
    }
  }
  return { raised, ignored };
}

function splitToolKinds(
  base: GuardConfig,
  toolKinds: Readonly<Record<string, ConfiguredToolKind>>,
): { added: Record<string, ConfiguredToolKind>; ignored: string[] } {
  const added: Record<string, ConfiguredToolKind> = {};
  const ignored: string[] = [];
  for (const [name, kind] of Object.entries(toolKinds)) {
    if (name in base.toolKinds || name in BUILTIN_TOOL_KINDS || PROTECTED_TOOLS.includes(name)) {
      ignored.push(`toolKinds.${name}`);
    } else {
      added[name] = kind;
    }
  }
  return { added, ignored };
}

function splitRules(
  base: GuardConfig,
  rules: readonly Rule[],
): { added: EffectiveRule[]; ignored: string[] } {
  const known = new Set(base.rules.map((rule) => rule.id));
  const accepted: Rule[] = [];
  const ignored: string[] = [];
  for (const rule of rules) {
    if (rule.action === 'allow' || known.has(rule.id)) {
      ignored.push(`rules.${rule.id}`);
    } else {
      accepted.push(rule);
    }
  }
  return { added: withSource(accepted, 'project'), ignored };
}

/**
 * Merge a project file. It may add rules, raise an action and classify tools that have no kind yet.
 * Anything that would loosen policy is dropped and its key is listed in `ignored`.
 */
export function applyProject(
  base: GuardConfig,
  file: ConfigFile,
): { config: GuardConfig; ignored: string[] } {
  const overrides = splitOverrides(base, file.overrides);
  const toolKinds = splitToolKinds(base, file.toolKinds);
  const rules = splitRules(base, file.rules);
  return {
    config: {
      ...base,
      rules: [...withOverrides(base.rules, overrides.raised, 'project'), ...rules.added],
      toolKinds: { ...base.toolKinds, ...toolKinds.added },
    },
    ignored: [
      ...globalOnlyKeys(file),
      ...overrides.ignored,
      ...toolKinds.ignored,
      ...rules.ignored,
    ],
  };
}

export type LoadOptions = {
  readonly globalPath: string;
  /** Project file path, or `undefined` when the project is not trusted. */
  readonly projectPath: string | undefined;
  readonly readFile?: (file: string) => Promise<string>;
};

type Loaded = {
  readonly path: string;
  /** Absent when the file does not exist or is broken. */
  readonly file?: ConfigFile;
  readonly error?: string;
};

async function readConfig(file: string, read: LoadOptions['readFile']): Promise<Loaded> {
  try {
    return { path: file, file: parseConfigFile(await (read?.(file) ?? readFile(file, 'utf8'))) };
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { path: file };
    }
    if (error instanceof Error) {
      return { path: file, error: error.message };
    }
    throw error;
  }
}

type Accumulated = {
  readonly config: GuardConfig;
  readonly loaded: readonly string[];
  readonly warnings: readonly string[];
};

function brokenWarning(entry: Loaded): string {
  return `guard: ignoring ${entry.path}: ${entry.error ?? ''}. Defaults apply for this file.`;
}

function mergeGlobal(acc: Accumulated, entry: Loaded): Accumulated {
  if (entry.error !== undefined) {
    return { ...acc, warnings: [...acc.warnings, brokenWarning(entry)] };
  }
  if (entry.file === undefined) {
    return acc;
  }
  return {
    ...acc,
    config: applyGlobal(acc.config, entry.file),
    loaded: [...acc.loaded, entry.path],
  };
}

function mergeProject(acc: Accumulated, entry: Loaded | undefined): Accumulated {
  if (entry?.error !== undefined) {
    return { ...acc, warnings: [...acc.warnings, brokenWarning(entry)] };
  }
  if (entry?.file === undefined) {
    return acc;
  }
  const merged = applyProject(acc.config, entry.file);
  const note =
    merged.ignored.length > 0
      ? [`guard: ${entry.path} cannot loosen policy; ignored: ${merged.ignored.join(', ')}`]
      : [];
  return {
    config: merged.config,
    loaded: [...acc.loaded, entry.path],
    warnings: [...acc.warnings, ...note],
  };
}

/**
 * Load the global file, then the project file. A broken file is skipped and reported; the other
 * file and the defaults still apply. Never fails for a bad config.
 */
export async function loadConfig(options: LoadOptions): Promise<LoadResult> {
  const read = options.readFile;
  const [global, project] = await Promise.all([
    readConfig(options.globalPath, read),
    options.projectPath === undefined ? undefined : readConfig(options.projectPath, read),
  ]);
  const start: Accumulated = { config: defaultConfig(), loaded: [], warnings: [] };
  return mergeProject(mergeGlobal(start, global), project);
}
