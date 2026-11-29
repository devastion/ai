export type ToolKind = 'shell' | 'read-path' | 'write-path' | 'other';
export type ConfiguredToolKind = 'shell' | 'read-path' | 'write-path';

/**
 * VERIFIED against @earendil-works/pi-coding-agent 1.7.0 (`dist/core/tools/*.js` schemas):
 * - bash, powershell: `command` (string)
 * - read, write, edit: `path` (string, required)
 * - grep, find, ls: `path` (string, optional; the default is the working directory)
 * `findSchemaProblems` re-checks these names against `pi.getAllTools()` at session start.
 */
export const BUILTIN_TOOL_KINDS: Readonly<Record<string, ConfiguredToolKind>> = {
  bash: 'shell',
  powershell: 'shell',
  read: 'read-path',
  grep: 'read-path',
  find: 'read-path',
  ls: 'read-path',
  write: 'write-path',
  edit: 'write-path',
};

const OPTIONAL_PATH_TOOLS = new Set(['grep', 'find', 'ls']);
const BUILTIN_PATH_FIELDS = ['path'] as const;
/** Field names tried for tools configured through `toolKinds`. */
const CONFIGURED_PATH_FIELDS = [
  'path',
  'paths',
  'file_path',
  'filePath',
  'file',
  'filename',
  'directory',
  'dir',
] as const;

export function classifyTool(
  toolName: string,
  configured: Readonly<Record<string, ConfiguredToolKind>>,
): ToolKind {
  return configured[toolName] ?? BUILTIN_TOOL_KINDS[toolName] ?? 'other';
}

/** The tool input as a record; anything else counts as empty. */
export function asInput(value: unknown): Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value))
    : {};
}

export function commandOf(input: Readonly<Record<string, unknown>>): string | undefined {
  const { command } = input;
  return typeof command === 'string' ? command : undefined;
}

export type PathExtraction = {
  readonly paths: readonly string[];
  /** False when the tool has no recognisable path field and needs one. */
  readonly recognised: boolean;
};

function collectStrings(value: unknown): string[] {
  if (typeof value === 'string') {
    return [value];
  }
  if (Array.isArray(value)) {
    return value.filter((entry): entry is string => typeof entry === 'string');
  }
  return [];
}

export function extractPaths(
  toolName: string,
  input: Readonly<Record<string, unknown>>,
): PathExtraction {
  const builtin = toolName in BUILTIN_TOOL_KINDS;
  const fields = builtin ? BUILTIN_PATH_FIELDS : CONFIGURED_PATH_FIELDS;
  const paths = fields.flatMap((field) => collectStrings(input[field]));
  if (paths.length > 0) {
    return { paths, recognised: true };
  }
  return { paths, recognised: OPTIONAL_PATH_TOOLS.has(toolName) };
}

/** The inspected part of a call, used for prompts, logs and the tool_execution_start re-check. */
export function targetOf(
  kind: ToolKind,
  toolName: string,
  input: Readonly<Record<string, unknown>>,
): string | undefined {
  if (kind === 'shell') {
    return commandOf(input);
  }
  if (kind === 'other') {
    return undefined;
  }
  const { paths } = extractPaths(toolName, input);
  return paths.length > 0 ? paths.join(', ') : undefined;
}

function hasProperty(parameters: unknown, field: string): boolean {
  if (typeof parameters !== 'object' || parameters === null || !('properties' in parameters)) {
    return false;
  }
  const { properties } = parameters;
  return typeof properties === 'object' && properties !== null && field in properties;
}

/** Names of built-in tools whose schema no longer has the field `guard` inspects. */
export function findSchemaProblems(
  tools: ReadonlyArray<{ readonly name: string; readonly parameters: unknown }>,
): string[] {
  return tools.flatMap((tool) => {
    const kind = BUILTIN_TOOL_KINDS[tool.name];
    const field = kind === 'shell' ? 'command' : 'path';
    return kind === undefined || hasProperty(tool.parameters, field)
      ? []
      : [`${tool.name}: no "${field}" parameter`];
  });
}
