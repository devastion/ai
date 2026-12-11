import { defineExtensionConfig } from '@devastion/config/extension';
import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';
import { name, schema } from './config.ts';
import { registerDiagnostics } from './diagnostics/index.ts';
import { registerGit } from './git/index.ts';
import { createLspCheck } from './lsp/check.ts';
import { registerLsp } from './lsp/index.ts';
import { LspManager } from './lsp/manager.ts';
import { withoutProjectCommands } from './merge.ts';
import { registerOutline } from './outline/index.ts';
import { registerProcess } from './process/index.ts';
import { registerReferences } from './references/index.ts';
import { registerRunTests } from './run-tests/index.ts';
import { registerSettleCheck } from './settle-check/index.ts';
import { trackTouched } from './touched.ts';

export default function tools(pi: ExtensionAPI): void {
  const config = defineExtensionConfig(pi, {
    name,
    schema,
    mergeProject: withoutProjectCommands,
  });
  const initial = config.get();
  let cwd = process.cwd();
  let context: ExtensionContext | undefined;
  pi.on('session_start', (_event, ctx) => {
    cwd = ctx.cwd;
    context = ctx;
  });
  pi.on('session_shutdown', () => {
    context = undefined;
  });
  const manager = initial.lsp.enabled
    ? new LspManager(
        () => config.get().lsp,
        () => cwd,
        () => context?.isProjectTrusted() === true,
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
