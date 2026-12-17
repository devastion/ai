import { createHash } from 'node:crypto';
import { resolve } from 'node:path';

import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../../../apps/pi/lib/completions.ts';
import { documentArgs, readDocument } from '../../../apps/pi/lib/document.ts';
import { displayLabel, inspectText } from '../../../apps/pi/lib/ui/index.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';

const usage =
  'Usage: /evidence [file <path> | calc <number> <+|-|*|/|of|change> <number>]';

export function calculate(left: string, op: string, right: string) {
  const a = Number(left);
  const b = Number(right);
  if (
    ![left, right].every(
      (value) =>
        /^[+-]?\d+(\.\d+)?$/.test(value) && Number.isFinite(Number(value)),
    )
  ) {
    return usage;
  }
  let result: number;
  switch (op) {
    case '+':
      result = a + b;
      break;
    case '-':
      result = a - b;
      break;
    case '*':
      result = a * b;
      break;
    case '/':
      result = a / b;
      break;
    case 'of':
      result = (a / b) * 100;
      break;
    case 'change':
      result = ((b - a) / a) * 100;
      break;
    default:
      return usage;
  }
  if (!Number.isFinite(result)) {
    return 'Undefined result. Check the denominator and range.';
  }
  return `${a} ${op} ${b} = ${result}${op === 'change' || op === 'of' ? '%' : ''}`;
}

const figure = /(?<![\w.])[+-]?\d+(?:[,.]\d+)*%?(?!\w|\.\d)/g;

function text(content: ReadonlyArray<{ type: string; text?: string }>) {
  return content
    .flatMap((block) =>
      block.type === 'text' && block.text ? [block.text] : [],
    )
    .join('\n');
}

export function evidenceLines(
  branch: ReturnType<ExtensionCommandContext['sessionManager']['getBranch']>,
  file?: { name: string; body: string },
) {
  const messages = branch.flatMap((entry) =>
    entry.type === 'message' ? [entry.message] : [],
  );
  const turn = messages.slice(
    messages.findLastIndex((message) => message.role === 'user') + 1,
  );
  const last = turn.findLastIndex(
    (message) => message.role === 'assistant' && text(message.content).trim(),
  );
  const reply = turn[last];
  if (reply?.role !== 'assistant') {
    return ['No assistant text in the current turn.'];
  }
  const claims = [...text(reply.content).matchAll(figure).take(101)];
  const matches = new Map(
    claims.slice(0, 100).map((match) => [match[0], new Set<string>()]),
  );
  if (!matches.size) {
    return ['No standalone figures in the latest answer.'];
  }
  const lines = [
    'Literal matches only. Verify units, scope and meaning separately.',
  ];
  function search(body: string, label: string) {
    let line = 0;
    for (const row of body.split('\n')) {
      line++;
      for (const match of row.matchAll(figure)) {
        const refs = matches.get(match[0]);
        if (refs && refs.size < 4) {
          refs.add(`${label}:${line}`);
        }
      }
    }
  }
  if (file) {
    search(file.body, displayLabel(file.name));
  }
  let budget = 2 * 1024 * 1024;
  for (let i = last - 1; i >= 0; i--) {
    const message = turn[i];
    if (message?.role !== 'toolResult' || message.isError) {
      continue;
    }
    const body = text(message.content);
    if (body.length > budget) {
      lines.push('Tool output scan limit reached.');
      break;
    }
    budget -= body.length;
    search(
      body,
      displayLabel(`${message.toolName} ${message.toolCallId}`).slice(0, 140),
    );
  }
  for (const [number, refs] of matches) {
    lines.push(
      `${number} · ${refs.size ? [...refs].join(', ') : 'no literal match'}`,
    );
  }
  if (claims.length > 100) {
    lines.push('Only the first 100 occurrences were inspected.');
  }
  return lines;
}

export default function evidence(pi: ExtensionAPI) {
  const snapshots = new Map<string, string>();
  pi.on('session_shutdown', () => snapshots.clear());
  pi.registerCommand('evidence', {
    description:
      'Locate figures from the latest reply in tool output or a file, or calculate a ratio',
    getArgumentCompletions: completeArgs((args) => {
      if (!args.length) {
        return ['file', 'calc'];
      }
      if (args[0] === 'calc' && args.length === 2) {
        return ['+', '-', '*', '/', 'of', 'change'];
      }
      return [];
    }),
    async handler(args, ctx) {
      if (!ctx.hasUI || ctx.mode !== 'tui') {
        if (ctx.hasUI) {
          toast(ctx, '/evidence requires the Pi TUI.', 'warning');
        } else {
          process.stderr.write('/evidence requires the Pi TUI.\n');
        }
        return;
      }
      const [action, a, b, c, ...extra] = documentArgs(args);
      if (action === 'calc' && a && b && c && !extra.length) {
        toast(ctx, calculate(a, b, c), 'info');
        return;
      }
      if (args.trim() && !(action === 'file' && a && b === undefined)) {
        toast(ctx, usage, 'warning');
        return;
      }
      const header = [
        usage,
        'of computes a share. change computes relative change from the first value.',
      ];
      let file;
      if (a) {
        if (!ctx.isProjectTrusted()) {
          toast(ctx, 'Select a trusted project first.', 'warning');
          return;
        }
        try {
          const body = readDocument(ctx.cwd, a);
          const path = resolve(ctx.cwd, a);
          const hash = createHash('sha256').update(body).digest('hex');
          const previous = snapshots.get(path);
          header.push(
            !previous
              ? 'First file snapshot.'
              : previous === hash
                ? 'File unchanged since last inspection.'
                : 'File changed since last inspection. Earlier evidence may be stale.',
          );
          snapshots.set(path, hash);
          file = { name: a, body };
        } catch {
          toast(
            ctx,
            'Use a regular UTF-8 project file up to 1 MiB without symlinks.',
            'warning',
          );
          return;
        }
      }
      await inspectText(
        ctx,
        'Evidence for latest reply',
        [
          ...header,
          '',
          ...evidenceLines(ctx.sessionManager.getBranch(), file),
        ].join('\n'),
      );
    },
  });
}
