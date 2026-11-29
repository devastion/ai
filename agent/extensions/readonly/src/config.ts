import { isRecord, isStrings } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

export type ReadonlyConfig = {
  readonly shortcut: string;
  /** Prompt templates whose `/<name>` turns plan mode on. */
  readonly autoOnTemplates: readonly string[];
  /** Tools added to the readonly tool list. */
  readonly allowTools: readonly string[];
  /** Subagent types the `Agent` tool may start. */
  readonly allowAgents: readonly string[];
  /** Extra read-only bash prefixes, each a list of words. */
  readonly bashAllow: ReadonlyArray<readonly string[]>;
  readonly savePlans: boolean;
  readonly plansDir: string;
};

/** Tools that can reach other tools, so one call could bypass the gate. */
export const FORBIDDEN_TOOLS = [
  'codemode',
  'tool_search',
  'SubagentWorkflow',
  'steer_subagent',
  'TaskExecute',
];

/**
 * Agents whose definitions list no `bash`, `edit` or `write` built-in. `reviewer`,
 * `security-reviewer` and `debugger` are left out: they grant `bash`, which can change files.
 * The gate does not run inside a subagent's session. `tools:` limits built-in tools only, so
 * `scout`, `planner`, `plan-critic` and `architect` keep the extension tools of their session;
 * only `researcher` names `ext:` selectors.
 */
export const DEFAULT_AGENTS = ['scout', 'planner', 'plan-critic', 'architect', 'researcher'];

export function defaultConfig(): ReadonlyConfig {
  return {
    shortcut: 'ctrl+alt+p',
    autoOnTemplates: ['plan'],
    allowTools: [],
    allowAgents: [...DEFAULT_AGENTS],
    bashAllow: [],
    savePlans: false,
    plansDir: '.pi/plans',
  };
}

export function configPath(): string {
  return agentConfigPath('readonly.json');
}

const SHORTCUT = /^(?:(?:ctrl|shift|alt|super)\+)*[^\s+]+$/u;

function isWordLists(value: unknown): value is string[][] {
  return (
    Array.isArray(value) &&
    value.every((item) => isStrings(item) && item.length > 0 && item.every((w) => w !== ''))
  );
}

function bashAllowOf(json: Record<string, unknown>): unknown {
  const { bash } = json;
  if (bash === undefined) {
    return [];
  }
  if (!isRecord(bash)) {
    return undefined;
  }
  const { allow } = bash;
  if (allow === undefined) {
    return [];
  }
  return isRecord(allow) ? (allow['add'] ?? []) : undefined;
}

type Check = { readonly key: string; readonly ok: boolean; readonly expects: string };

function checks(json: Record<string, unknown>, bashAdd: unknown): Check[] {
  function optional(key: string, guard: (value: unknown) => boolean, expects: string): Check {
    return { key, ok: json[key] === undefined || guard(json[key]), expects };
  }
  return [
    optional(
      'shortcut',
      (value) => typeof value === 'string' && SHORTCUT.test(value),
      'a key like "ctrl+alt+p"',
    ),
    optional('autoOnTemplates', isStrings, 'an array of strings'),
    optional('allowTools', isStrings, 'an array of strings'),
    optional('allowAgents', isStrings, 'an array of strings'),
    { key: 'bash.allow.add', ok: isWordLists(bashAdd), expects: 'an array of word arrays' },
    optional('savePlans', (value) => typeof value === 'boolean', 'a boolean'),
    optional(
      'plansDir',
      (value) => typeof value === 'string' && value !== '',
      'a non-empty string',
    ),
  ];
}

function textOf(json: Record<string, unknown>, key: string, fallback: string): string {
  const value = json[key];
  return typeof value === 'string' ? value : fallback;
}

/** Validates a parsed `readonly.json`. One invalid value gives all defaults and one warning. */
export function parseConfig(
  json: unknown,
  path: string,
): { config: ReadonlyConfig; warnings: string[] } {
  if (!isRecord(json)) {
    return {
      config: defaultConfig(),
      warnings: [`readonly: ${path} must contain a JSON object; using defaults`],
    };
  }
  const bashAdd = bashAllowOf(json);
  const bad = checks(json, bashAdd).filter((check) => !check.ok);
  if (bad.length > 0) {
    const list = bad.map((check) => `${check.key} must be ${check.expects}`).join('; ');
    return {
      config: defaultConfig(),
      warnings: [`readonly: ${path} is invalid (${list}); using defaults`],
    };
  }
  const base = defaultConfig();
  const warnings: string[] = [];
  const requested = isStrings(json['allowTools']) ? json['allowTools'] : [];
  const rejected = requested.filter((name) => FORBIDDEN_TOOLS.includes(name));
  if (rejected.length > 0) {
    warnings.push(
      `readonly: allowTools cannot include ${rejected.join(', ')} (they can reach tools that change files); ignored`,
    );
  }
  return {
    config: {
      shortcut: textOf(json, 'shortcut', base.shortcut),
      autoOnTemplates: isStrings(json['autoOnTemplates'])
        ? json['autoOnTemplates']
        : base.autoOnTemplates,
      allowTools: requested.filter((name) => !FORBIDDEN_TOOLS.includes(name)),
      allowAgents: isStrings(json['allowAgents']) ? json['allowAgents'] : base.allowAgents,
      bashAllow: isWordLists(bashAdd) ? bashAdd : [],
      savePlans: json['savePlans'] === true,
      plansDir: textOf(json, 'plansDir', base.plansDir),
    },
    warnings,
  };
}

/** Reads the global config. A missing file gives the defaults; nothing here throws. */
export const loadConfig = createConfigLoader({
  name: 'readonly',
  defaultPath: configPath,
  parse: parseConfig,
  defaults: defaultConfig,
});
