/* oxlint-disable eslint/no-param-reassign -- the session state is a mutable holder that these helpers update */
import { readdirSync, readFileSync, statSync } from 'node:fs';

import { completeSubcommands, emitMetric } from '@devastion/pi-lib';
import { agentConfigPath } from '@devastion/pi-lib/config';
import type { ExtensionAPI, ExtensionCommandContext } from '@earendil-works/pi-coding-agent';

import { onContext, onToolCall, onToolResult } from './apply.ts';
import { loadConfig } from './config.ts';
import { PATTERNS } from './patterns.ts';
import { createMatcher, replace } from './redact.ts';
import { collectSecrets, countSources, DEFAULT_ENV_NAMES } from './sources.ts';
import type { SourceDeps } from './sources.ts';
import { createState } from './state.ts';
import type { State } from './state.ts';

export { BLOCK_REASON } from './apply.ts';

export type Deps = {
  readonly source: SourceDeps;
  readonly configPath: string;
};

export const COUNT_ENTRY = 'redact:count';

const SUBCOMMANDS = [
  { value: 'reload', description: 'Rebuild the secret list' },
  { value: 'test', description: 'Show what a text looks like after redaction' },
] as const;

async function rebuild(deps: Deps, state: State, cwd: string): Promise<readonly string[]> {
  const loaded = await loadConfig(deps.configPath);
  state.config = loaded.config;
  const secrets = collectSecrets(deps.source, {
    cwd,
    envNames: [...DEFAULT_ENV_NAMES, ...loaded.config.envNames],
    minValueLength: loaded.config.minValueLength,
    scanDotenv: loaded.config.scanDotenv,
  });
  state.matcher = createMatcher(
    secrets,
    [...PATTERNS, ...loaded.config.patterns],
    loaded.config.allow,
  );
  const allowed = new Set(loaded.config.allow);
  state.sources = countSources(secrets.filter((secret) => !allowed.has(secret.value)));
  return loaded.warnings;
}

function describe(state: State): string {
  const kinds = [...state.counts].toSorted(([a], [b]) => a.localeCompare(b));
  return [
    'redact:',
    `known secret values: env ${String(state.sources.env)}, .env files ${String(state.sources.dotenv)}`,
    `redactions this session: ${kinds.length === 0 ? 'none' : kinds.map(([kind, n]) => `${kind} ${String(n)}`).join(', ')}`,
    `allow list: ${String(state.config.allow.length)}`,
    `enabled: ${state.config.enabled ? 'yes' : 'no'}`,
  ].join('\n');
}

async function runCommand(
  deps: Deps,
  state: State,
  args: string,
  ctx: ExtensionCommandContext,
): Promise<void> {
  const trimmed = args.trim();
  if (trimmed === 'reload') {
    const warnings = await rebuild(deps, state, ctx.cwd);
    for (const warning of warnings) {
      ctx.ui.notify(warning, 'warning');
    }
    ctx.ui.notify(describe(state), 'info');
    return undefined;
  }
  if (trimmed === 'test' || trimmed.startsWith('test ')) {
    // The input is only echoed through the notification; it is not counted or saved.
    const { text } = replace(trimmed.slice('test'.length).trimStart(), state.matcher);
    ctx.ui.notify(text === '' ? 'redact test: no text given' : text, 'info');
    return undefined;
  }
  ctx.ui.notify(describe(state), 'info');
}

/**
 * Replaces secrets in tool results with placeholders before the model sees them and before they are
 * saved (redact spec §4), and blocks writes of placeholders into files (§5). Best effort.
 */
export function createRedact(pi: ExtensionAPI, deps: Deps): void {
  const state = createState();

  pi.on('session_start', async (_event, ctx) => {
    state.counts = new Map();
    state.reported = new Map();
    for (const warning of await rebuild(deps, state, ctx.cwd)) {
      ctx.ui.notify(warning, 'warning');
    }
  });

  pi.on('tool_result', (event) => onToolResult(state, event));
  pi.on('context', (event) => onContext(state, event));
  pi.on('tool_call', (event) => onToolCall(state, event));

  pi.on('agent_settled', () => {
    for (const [kind, n] of state.counts) {
      if (state.reported.get(kind) !== n) {
        // Only the kind and the running count: never a value.
        pi.appendEntry(COUNT_ENTRY, { kind, n });
        emitMetric(pi.events, 'redact', 'count', { kind, n });
        state.reported.set(kind, n);
      }
    }
  });

  pi.registerCommand('redact', {
    description: 'Show redaction counts; `reload` rebuilds the secret list, `test <text>` previews',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      await runCommand(deps, state, args, ctx);
    },
  });
}

export function realDeps(): Deps {
  return {
    configPath: agentConfigPath('redact.json'),
    source: {
      env: process.env,
      listDir: (dir) => {
        try {
          // oxlint-disable-next-line node/no-sync -- the collector is sync so session_start builds the list in one step
          return readdirSync(dir);
        } catch {
          return [];
        }
      },
      fileSize: (path): number | undefined => {
        try {
          // oxlint-disable-next-line node/no-sync -- see listDir
          const stats = statSync(path);
          return stats.isFile() ? stats.size : undefined;
        } catch {
          return undefined;
        }
      },
      readFile: (path): string | undefined => {
        try {
          // oxlint-disable-next-line node/no-sync -- see listDir
          return readFileSync(path, 'utf8');
        } catch {
          return undefined;
        }
      },
    },
  };
}

// oxlint-disable-next-line import/no-default-export -- pi loads an extension through its default export
export default function redact(pi: ExtensionAPI): void {
  createRedact(pi, realDeps());
}
