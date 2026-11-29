import { join, resolve } from 'node:path';

import { completeSubcommands, describeError } from '@devastion/pi-lib';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { runnerArgs } from './command.ts';
import { loadConfig, OVERRIDE_PATH } from './config.ts';
import { detectRunner } from './detect.ts';
import { invocation, overrideInvocation, resolveLauncher } from './launcher.ts';
import { loadOverride, unsupported } from './plan.ts';
import { binaryEnv, REPORT_DIR } from './run.ts';
import type { RunEnv } from './run.ts';
import { resetState } from './state.ts';

/** Reports older than 7 days are deleted on `session_start`. */
const MAX_AGE_MS = 604_800_000;

const SUBCOMMANDS = [
  { value: 'detect', description: 'Show the runner and command for this directory' },
] as const;

function describeOverride(env: RunEnv, ctx: ExtensionContext): string | undefined {
  if (!ctx.isProjectTrusted()) {
    return env.deps.fs.exists(join(ctx.cwd, OVERRIDE_PATH))
      ? `override (${OVERRIDE_PATH}): ignored: untrusted project`
      : undefined;
  }
  const loaded = loadOverride(env.deps, ctx);
  if (loaded.kind === 'invalid') {
    return `test-run: ${loaded.error}`;
  }
  if (loaded.kind === 'none') {
    return undefined;
  }
  const resolved = overrideInvocation(
    {
      override: loaded.override,
      cwd: resolve(ctx.cwd, loaded.override.cwd ?? '.'),
      report: '<report>',
      selection: { targets: [], namePattern: undefined, onlyFailed: false },
    },
    binaryEnv(env.deps),
  );
  return resolved.kind === 'ok'
    ? `override (${OVERRIDE_PATH}, replaces detection)\nrunner: ${loaded.override.runner}\ncommand: ${resolved.invocation.display}`
    : `override (${OVERRIDE_PATH}): ${resolved.what} not found`;
}

function describeDetected(env: RunEnv, ctx: ExtensionContext): string {
  const detection = detectRunner(ctx.cwd, [], env.deps.fs);
  if (detection.kind === 'none') {
    return unsupported(detection.dir);
  }
  const { detected } = detection;
  const launcher = resolveLauncher(detected, binaryEnv(env.deps));
  const args = runnerArgs({
    runner: detected.runner,
    report: '<report>',
    nodeGlobs: detected.nodeGlobs,
    targets: [],
    namePattern: undefined,
    onlyFailed: false,
  });
  return [
    `runner: ${detected.runner}`,
    `root: ${detected.root}`,
    launcher.kind === 'ok'
      ? `command: ${invocation(launcher.launcher, args, {}).display}`
      : `command: ${launcher.what} not found`,
  ].join('\n');
}

/** Both what detection finds and the project override, so the user sees which one a call would use. */
function describeDetection(env: RunEnv, ctx: ExtensionContext): string {
  return [describeDetected(env, ctx), describeOverride(env, ctx)]
    .filter((part): part is string => part !== undefined)
    .join('\n\n');
}

export async function startSession(env: RunEnv, ctx: ExtensionContext): Promise<void> {
  const { deps, state } = env;
  resetState(state);
  // The project override is not part of the config: it is read per call, and only when trusted.
  const loaded = await loadConfig({ globalPath: deps.globalConfigPath, projectPath: undefined });
  state.config = loaded.config;
  for (const warning of loaded.warnings) {
    ctx.ui.notify(warning, 'warning');
  }
  try {
    const files = await deps.listReports(join(deps.tmpDir, REPORT_DIR));
    const stale = files.filter((file) => deps.now() - file.mtimeMs > MAX_AGE_MS);
    await Promise.all(
      stale.map(async (file) => {
        await deps.removeReport(file.path);
      }),
    );
  } catch (error: unknown) {
    ctx.ui.notify(`test-run: cannot clean old reports: ${describeError(error)}`, 'warning');
  }
}

function runCommand(env: RunEnv, args: string, ctx: ExtensionCommandContext): void {
  const sub = args.trim();
  const { last } = env.state;
  if (sub === 'detect') {
    ctx.ui.notify(describeDetection(env, ctx), 'info');
  } else if (sub === '') {
    ctx.ui.notify(
      last === undefined ? 'test-run: no run yet' : last.text,
      last?.isError === true ? 'warning' : 'info',
    );
  } else {
    ctx.ui.notify('usage: /test-run [detect]', 'warning');
  }
}

/** Registers the `/test-run` command. */
export function registerTestRunCommand(pi: ExtensionAPI, env: RunEnv): void {
  pi.registerCommand('test-run', {
    description: 'Show the last test_run result; subcommand: detect',
    getArgumentCompletions: (prefix) => completeSubcommands(SUBCOMMANDS, prefix),
    handler: async (args, ctx) => {
      await Promise.resolve();
      runCommand(env, args, ctx);
    },
  });
}
