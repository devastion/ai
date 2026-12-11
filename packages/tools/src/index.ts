import type { JsonObject, JsonValue } from '@devastion/config';
import { defineExtensionConfig } from '@devastion/config/extension';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { registerDiagnostics } from './diagnostics/index.ts';
import { registerGit } from './git/index.ts';
import { createLspCheck } from './lsp/check.ts';
import { registerLsp } from './lsp/index.ts';
import { LspManager } from './lsp/manager.ts';
import { registerOutline } from './outline/index.ts';
import { registerProcess } from './process/index.ts';
import { registerReferences } from './references/index.ts';
import { registerRunTests } from './run-tests/index.ts';
import { registerSettleCheck } from './settle-check/index.ts';
import { trackTouched } from './touched.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const COMMAND_TOOLS = ['diagnostics', 'run_tests'];

function withoutProjectCommands(part: JsonValue): JsonValue {
  if (!isObject(part)) {
    return part;
  }
  const out: JsonObject = { ...part };
  for (const tool of COMMAND_TOOLS) {
    const options = part[tool];
    if (isObject(options)) {
      const { commands: _ignored, ...rest } = options;
      out[tool] = rest;
    }
  }
  const git = part['git'];
  if (isObject(git)) {
    const { commit: _commit, finish: _finish, ...others } = git;
    const worktree = isObject(git['worktree']) ? git['worktree'] : undefined;
    const { setup: _setup, ...worktreeRest } = worktree ?? {};
    out['git'] =
      worktree === undefined ? others : { ...others, worktree: worktreeRest };
  }
  const lsp = part['lsp'];
  if (isObject(lsp)) {
    const { servers: _servers, envAllowlist: _allowlist, ...rest } = lsp;
    out['lsp'] = rest;
  }
  return out;
}

export default function tools(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, {
    name,
    schema,
    mergeProject: withoutProjectCommands,
  });
  const initial = config.get();
  let cwd = process.cwd();
  pi.on('session_start', (_event, ctx) => {
    cwd = ctx.cwd;
  });
  const manager = initial.lsp.enabled
    ? new LspManager(
        () => config.get().lsp,
        () => cwd,
      )
    : undefined;
  const lspCheck =
    manager === undefined
      ? undefined
      : createLspCheck(manager, () => config.get().lsp.waitMs);
  if (manager !== undefined) {
    registerLsp(pi, manager);
  }
  if (initial.diagnostics.enabled || initial.run_tests.enabled) {
    const touched = trackTouched(pi);
    if (initial.diagnostics.enabled) {
      registerDiagnostics(
        pi,
        () => config.get().diagnostics,
        touched,
        initial.settle_check.enabled,
        lspCheck,
      );
    }
    if (initial.run_tests.enabled) {
      registerRunTests(pi, () => config.get().run_tests, touched);
    }
  }
  if (initial.process.enabled) {
    registerProcess(pi, () => config.get().process);
  }
  if (initial.outline.enabled) {
    registerOutline(pi, () => config.get().outline);
  }
  if (initial.references.enabled && manager !== undefined) {
    registerReferences(pi, manager, () => config.get().references);
  }
  if (initial.settle_check.enabled) {
    registerSettleCheck(pi, () => config.get(), lspCheck);
  }
  if (initial.git.enabled) {
    registerGit(pi, () => config.get().git);
  }
}
