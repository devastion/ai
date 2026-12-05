import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { fuzzyFilter } from '@earendil-works/pi-tui';
import type { AutocompleteProvider } from '@earendil-works/pi-tui';

import { buildCommitPrompt, parseCommitArgs } from './commit.ts';
import { registerInspect } from './inspect.ts';
import { createIssues } from './issues.ts';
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

function canCompleteIssue(
  prefix: string | undefined,
  existing: unknown,
  options: { signal: AbortSignal; force?: boolean },
  sameSession: boolean,
): prefix is string {
  return (
    prefix !== undefined &&
    options.force !== true &&
    !options.signal.aborted &&
    existing === null &&
    sameSession
  );
}

function atTokenEnd(line: string, cursor: number, sameSession: boolean): boolean {
  return sameSession && (cursor >= line.length || /\s/u.test(line[cursor] ?? ''));
}

function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

function slashSuggestions(
  prefix: string,
  existing: Awaited<ReturnType<AutocompleteProvider['getSuggestions']>>,
) {
  if (!/^\/[^\s/]*$/u.test(prefix) || (existing !== null && existing.prefix !== prefix)) {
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
  return items.length > 0 ? { prefix, items: [...(existing?.items ?? []), ...items] } : existing;
}

export default function registerGit(pi: ExtensionAPI): void {
  registerInspect(pi);
  const issues = createIssues(pi);
  const issueItems = new WeakSet<object>();
  let sessionGeneration = 0;
  pi.on('session_shutdown', () => {
    sessionGeneration += 1;
  });
  pi.on('session_start', (_event, ctx) => {
    sessionGeneration += 1;
    const session = sessionGeneration;
    if (ctx.mode !== 'tui') {
      return;
    }
    ctx.ui.addAutocompleteProvider((current) => ({
      triggerCharacters: [...new Set([...(current.triggerCharacters ?? []), '#'])],
      async getSuggestions(lines, cursorLine, cursorCol, options) {
        const existing = await current.getSuggestions(lines, cursorLine, cursorCol, options);
        const line = lines[cursorLine] ?? '';
        const before = line.slice(0, cursorCol);
        const issuePrefix = /(?:^|\s)(?<prefix>#[\p{L}\p{N}_-]*)$/u.exec(before)?.groups?.[
          'prefix'
        ];
        if (
          canCompleteIssue(
            issuePrefix,
            existing,
            options,
            atTokenEnd(line, cursorCol, session === sessionGeneration),
          )
        ) {
          const items = await issues(ctx, issuePrefix, options.signal);
          if (items.length > 0 && !isAborted(options.signal)) {
            for (const item of items) {
              issueItems.add(item);
            }
            return { prefix: issuePrefix, items };
          }
        }
        const prefix = before.trimStart();
        if (options.signal.aborted || options.force === true) {
          return existing;
        }
        return slashSuggestions(prefix, existing);
      },
      // oxlint-disable-next-line eslint/max-params -- required autocomplete provider interface
      applyCompletion(lines, cursorLine, cursorCol, item, prefix) {
        if (
          issueItems.has(item) &&
          /^#[\p{L}\p{N}_-]*$/u.test(prefix) &&
          /^#[1-9][0-9]*$/u.test(item.value)
        ) {
          const line = lines[cursorLine] ?? '';
          const updated = [...lines];
          updated[cursorLine] =
            line.slice(0, cursorCol - prefix.length) + item.value + line.slice(cursorCol);
          return {
            lines: updated,
            cursorLine,
            cursorCol: cursorCol - prefix.length + item.value.length,
          };
        }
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
