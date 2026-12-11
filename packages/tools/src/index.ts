// Model-callable tools that Pi does not ship, one module each under src/<tool>/; options under the tool's key in
// src/config.ts. A disabled tool is not registered (takes effect on /reload).
import type { JsonObject, JsonValue } from '@devastion/config';
import { defineExtensionConfig } from '@devastion/config/extension';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { registerDiagnostics } from './diagnostics/index.ts';
import { registerOutline } from './outline/index.ts';
import { registerProcess } from './process/index.ts';
import { registerRunTests } from './run-tests/index.ts';
import { trackTouched } from './touched.ts';

function isObject(value: JsonValue | undefined): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Tools whose `commands` option replaces what runs: a project file cannot set it, as the safety gate never sees it. */
const COMMAND_TOOLS = ['diagnostics', 'run_tests'];

/** A project file cannot set `commands` of a tool that runs checkers or test runners: they run outside the safety gate. */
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
      registerDiagnostics(pi, () => config.get().diagnostics, touched);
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
}
