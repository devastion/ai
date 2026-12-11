// The project layer of the safety gate's options may only tighten what the layers below allow: it can add rules and
// make actions stricter, never turn the gate off, disable a rule or relax an action. Passed to defineExtensionConfig.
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

/** Rule id or tool name → action, as in the `actions` and `tools` options. */
type ActionsByName = SafetyGateOptions['actions'];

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

/** The project part to deep-merge over `below` (the merged user, bundled and default layers). */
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
    actions: stricterMap(below.actions, part.actions, (id) =>
      BUILTIN_DEFAULTS.get(id),
    ),
    tools: stricterMap(below.tools, part.tools, () => 'allow'),
  };
  const commandTools: Record<string, string> = {};
  if (isObject(part.commandTools)) {
    for (const [tool, field] of Object.entries(part.commandTools)) {
      if (typeof field === 'string') {
        commandTools[tool] = field;
      }
    }
  }
  out.commandTools = { ...commandTools, ...below.commandTools };
  // Arrays replace in the deep merge: keep the rules from below and add the project's (the schema still validates them).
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
