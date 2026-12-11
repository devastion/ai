import type { JsonObject, JsonValue } from '@devastion/config';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const PROJECT_IGNORED = {
  diagnostics: ['commands', 'checkers'],
  run_tests: ['commands', 'runner'],
  lsp: ['servers', 'envAllowlist'],
} as const;

function without(options: JsonObject, keys: ReadonlyArray<string>): JsonObject {
  return Object.fromEntries(
    Object.entries(options).filter(([key]) => !keys.includes(key)),
  );
}

export function withoutProjectCommands(part: JsonValue): JsonValue {
  if (!isObject(part)) {
    return part;
  }
  const out: JsonObject = { ...part };
  for (const [tool, keys] of Object.entries(PROJECT_IGNORED)) {
    const options = part[tool];
    if (isObject(options)) {
      out[tool] = without(options, keys);
    }
  }
  const git = part['git'];
  if (isObject(git)) {
    const rest = without(git, ['commit', 'finish']);
    const worktree = git['worktree'];
    out['git'] = isObject(worktree)
      ? { ...rest, worktree: without(worktree, ['setup']) }
      : rest;
  }
  const settle = part['settle_check'];
  if (isObject(settle) && settle['tests'] !== false) {
    out['settle_check'] = without(settle, ['tests']);
  }
  return out;
}
