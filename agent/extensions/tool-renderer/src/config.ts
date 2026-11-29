import { isCount, isRecord } from '@devastion/pi-lib';
import { agentConfigPath, createConfigLoader } from '@devastion/pi-lib/config';

export const TOOL_NAMES = ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls'] as const;

export type ToolName = (typeof TOOL_NAMES)[number];
export type RenderMode = 'compact' | 'full';

export type ToolRendererConfig = {
  readonly defaultMode: RenderMode;
  /** Result lines shown when a compact row is expanded, per tool. */
  readonly expandedLines: Readonly<Record<ToolName, number>>;
};

export type LoadResult = {
  readonly config: ToolRendererConfig;
  /** Messages for `ctx.ui.notify(…, 'warning')`. */
  readonly warnings: readonly string[];
};

export function isRenderMode(value: unknown): value is RenderMode {
  return value === 'compact' || value === 'full';
}

export function defaultConfig(): ToolRendererConfig {
  return {
    defaultMode: 'compact',
    expandedLines: { read: 15, bash: 20, edit: 30, write: 15, grep: 20, find: 20, ls: 30 },
  };
}

export function configPath(): string {
  return agentConfigPath('tool-renderer.json');
}

function readExpandedLines(raw: unknown, warnings: string[]): Readonly<Record<ToolName, number>> {
  const lines = { ...defaultConfig().expandedLines };
  if (raw === undefined) {
    return lines;
  }
  if (!isRecord(raw)) {
    warnings.push('tool-renderer: expandedLines must be an object; using defaults');
    return lines;
  }
  for (const tool of TOOL_NAMES) {
    const value = raw[tool];
    if (isCount(1)(value)) {
      lines[tool] = value;
    } else if (value !== undefined) {
      warnings.push(
        `tool-renderer: expandedLines.${tool} must be an integer ≥ 1; using ${String(lines[tool])}`,
      );
    }
  }
  return lines;
}

/** Validates a parsed `tool-renderer.json`. Invalid values fall back to their defaults with a warning. */
export function parseConfig(json: unknown, path: string): LoadResult {
  if (!isRecord(json)) {
    return {
      config: defaultConfig(),
      warnings: [`tool-renderer: ${path} must contain a JSON object; defaults apply`],
    };
  }
  const warnings: string[] = [];
  let { defaultMode } = defaultConfig();
  const mode = json['defaultMode'];
  if (isRenderMode(mode)) {
    defaultMode = mode;
  } else if (mode !== undefined) {
    warnings.push(`tool-renderer: defaultMode must be "compact" or "full"; using "${defaultMode}"`);
  }
  return {
    config: { defaultMode, expandedLines: readExpandedLines(json['expandedLines'], warnings) },
    warnings,
  };
}

/** Reads the global config. A missing file gives the defaults; nothing here throws. */
export const loadConfig = createConfigLoader({
  name: 'tool-renderer',
  defaultPath: configPath,
  parse: parseConfig,
  defaults: defaultConfig,
});
