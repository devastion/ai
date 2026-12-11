import type { JsonObject, JsonValue } from '@devastion/config';
import { defineExtensionConfig } from '@devastion/config/extension';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { registerDiagnostics } from './diagnostics/index.ts';
import { registerOutline } from './outline/index.ts';
import { registerProcess } from './process/index.ts';
import { registerReferences } from './references/index.ts';
import { registerRunTests } from './run-tests/index.ts';
import { registerSettleCheck } from './settle-check/index.ts';
import { trackTouched } from './touched.ts';
import { registerWorktree } from './worktree/index.ts';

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
  const worktree = part['worktree'];
  if (isObject(worktree)) {
    const { setup: _ignored, ...rest } = worktree;
    out['worktree'] = rest;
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
  if (initial.diagnostics.enabled || initial.run_tests.enabled) {
    const touched = trackTouched(pi);
    if (initial.diagnostics.enabled) {
      registerDiagnostics(
        pi,
        () => config.get().diagnostics,
        touched,
        initial.settle_check.enabled,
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
  if (initial.references.enabled) {
    registerReferences(pi, () => config.get().references);
  }
  if (initial.settle_check.enabled) {
    registerSettleCheck(pi, () => config.get());
  }
  if (initial.worktree.enabled) {
    registerWorktree(pi, () => config.get().worktree);
  }
}
