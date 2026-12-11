import type { JsonObject, JsonValue } from '@devastion/config';
import { BUILTIN_DEFAULTS, stricter } from './rules.ts';
import type { Action } from './rules.ts';
import type { SafetyGateOptions } from './config.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAction(value: JsonValue | undefined): value is Action {
  return value === 'allow' || value === 'ask' || value === 'block';
}

type ActionsByName = SafetyGateOptions['actions'];

function isStrings(value: JsonValue | undefined): value is Array<string> {
  return (
    Array.isArray(value) && value.every((item) => typeof item === 'string')
  );
}

function isCodeTool(
  value: JsonValue | undefined,
): value is SafetyGateOptions['codeTools'][string] {
  return (
    isObject(value) &&
    typeof value.code === 'string' &&
    typeof value.language === 'string' &&
    isStrings(value.shell)
  );
}

function addedTools<T extends JsonValue>(
  below: Readonly<Record<string, T>>,
  part: JsonValue | undefined,
  valid: (value: JsonValue | undefined) => value is T,
) {
  const added: Record<string, T> = {};
  if (isObject(part)) {
    for (const [tool, value] of Object.entries(part)) {
      if (valid(value)) {
        added[tool] = value;
      }
    }
  }
  return { ...added, ...below };
}

function stricterMap(
  below: Readonly<ActionsByName>,
  part: JsonValue | undefined,
  fallback: (key: string) => Action | undefined,
): ActionsByName {
  const out: ActionsByName = { ...below };
  if (!isObject(part)) {
    return out;
  }
  for (const [key, value] of Object.entries(part)) {
    const current = below[key] ?? fallback(key);
    if (isAction(value) && current !== undefined) {
      out[key] = stricter(current, value);
    }
  }
  return out;
}

export function tightenProject(
  part: JsonValue,
  below: SafetyGateOptions,
): JsonValue {
  if (!isObject(part)) {
    return part;
  }
  const out: JsonObject = {
    enabled: below.enabled || part.enabled === true,
    disabledRules: [...below.disabledRules],
    toolNameExclude: [...below.toolNameExclude],
    actions: stricterMap(below.actions, part.actions, (id) =>
      BUILTIN_DEFAULTS.get(id),
    ),
    tools: Object.fromEntries(
      Object.entries(
        stricterMap(below.tools, part.tools, () => 'allow'),
      ).filter(([, action]) => action !== 'allow'),
    ),
  };
  out.commandTools = addedTools(
    below.commandTools,
    part.commandTools,
    (value): value is string => typeof value === 'string',
  );
  out.codeTools = addedTools(below.codeTools, part.codeTools, isCodeTool);
  out.pathTools = addedTools(below.pathTools, part.pathTools, isStrings);
  out.commandRules = [
    ...below.commandRules,
    ...(Array.isArray(part.commandRules) ? part.commandRules : []),
  ];
  out.pathRules = [
    ...below.pathRules,
    ...(Array.isArray(part.pathRules) ? part.pathRules : []),
  ];
  return out;
}
