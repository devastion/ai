import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fuzzyFilter } from '@earendil-works/pi-tui';

import { buildCommitPrompt, parseCommitArgs } from './commit.ts';
import { registerInspect } from './inspect.ts';
import { workflowInstructions } from './workflows.ts';
import type { WorkflowCommand } from './workflows.ts';

const workflows: readonly WorkflowCommand[] = [
  'pr',
  'triage',
  'ci',
  'ready',
  'release-notes',
  'resolve-conflicts',
];

function isWorkflow(command: string): command is WorkflowCommand {
  return workflows.some((name) => name === command);
}

export default function registerGit(pi: ExtensionAPI): void {
  registerInspect(pi);
  pi.on('session_start', (_event, ctx) => {
    if (ctx.mode !== 'tui') {
      return;
    }
    ctx.ui.addAutocompleteProvider((current) => ({
      ...(current.triggerCharacters ? { triggerCharacters: current.triggerCharacters } : {}),
      async getSuggestions(lines, cursorLine, cursorCol, options) {
        const existing = await current.getSuggestions(lines, cursorLine, cursorCol, options);
        const prefix = (lines[cursorLine] ?? '').slice(0, cursorCol).trimStart();
        if (
          options.signal.aborted ||
          options.force === true ||
          !/^\/[^\s/]*$/u.test(prefix) ||
          (existing !== null && existing.prefix !== prefix)
        ) {
          return existing;
        }
        const commands = [
          {
            value: 'commit',
            label: 'commit',
            description: 'Draft a commit plan for staged changes (execution unavailable)',
          },
          ...workflows.map((command) => ({
            value: command,
            label: command,
            description: `Run the ${command} workflow`,
          })),
        ];
        const items = fuzzyFilter(commands, prefix.slice(1), (item) => item.value).filter(
          (item) => !(existing?.items.some((entry) => entry.value === item.value) ?? false),
        );
        return items.length > 0
          ? { prefix, items: [...(existing?.items ?? []), ...items] }
          : existing;
      },
      // oxlint-disable-next-line eslint/max-params -- required autocomplete provider interface
      applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
        return current.applyCompletion(lines, cursorLine, cursorCol, item, prefix);
      },
      shouldTriggerFileCompletion(lines, cursorLine, cursorCol) {
        return current.shouldTriggerFileCompletion?.(lines, cursorLine, cursorCol) ?? true;
      },
    }));
  });

  // oxlint-disable-next-line eslint/complexity -- input routing keeps validation and dispatch together
  pi.on('input', (event, ctx) => {
    if (event.source === 'extension') {
      return { action: 'continue' };
    }
    const match =
      /^\/(?<command>commit|pr|triage|ci|ready|release-notes|resolve-conflicts)(?:\s(?<args>[\s\S]*))?$/u.exec(
        event.text,
      );
    if (!match) {
      return { action: 'continue' };
    }
    const command = match.groups?.['command'] ?? '';
    const args = match.groups?.['args'] ?? '';
    if (command === 'commit') {
      const parsed = parseCommitArgs(args);
      if (!parsed.ok) {
        if (ctx.mode === 'rpc' || ctx.mode === 'tui') {
          ctx.ui.notify(`/commit: ${parsed.error}`, 'error');
        } else {
          // Print and JSON hosts can discard notifications; keep stdout machine-readable.
          // oxlint-disable-next-line eslint/no-console -- deterministic noninteractive diagnostic
          console.error(`/commit: ${parsed.error}`);
        }
        return { action: 'handled' };
      }
      return {
        action: 'transform',
        text: buildCommitPrompt(args, ctx.mode),
        ...(event.images ? { images: event.images } : {}),
      };
    }
    if (!isWorkflow(command)) {
      return { action: 'continue' };
    }
    return {
      action: 'transform',
      text: workflowInstructions(command, args),
      ...(event.images ? { images: event.images } : {}),
    };
  });
}
