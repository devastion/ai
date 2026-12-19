import type {
  ContextWithSystemEvent,
  ExtensionAPI,
} from '@earendil-works/pi-coding-agent';

import { contextTokens } from '../config/models.ts';
import { completeArgs } from '../lib/completions.ts';
import { installOverflow } from '../lib/overflow.ts';
import { displayLabel, inspectChoices, inspectText } from '../lib/ui/index.ts';
import { toast } from '../lib/ui/toast.ts';

const buckets = [
  'Conversation',
  'Tool results',
  'System instructions',
  'Project instructions',
  'Skills and tools',
] as const;
type Bucket = (typeof buckets)[number];
type Result = { id: string; name: string; chars: number };
type Snapshot = {
  time: number;
  sizes: Record<Bucket, number>;
  total: number;
  results: Array<Result>;
  conversation: Map<string, number>;
  outputs: Map<string, number>;
  declarations: Map<string, number>;
  input?: number;
};

const count = new Intl.NumberFormat('en');
const estimate = (chars: number) => Math.ceil(chars / 4);
const detailLimit = 12_000;

function clip(text: string) {
  return text.length > detailLimit
    ? `${text.slice(0, detailLimit)}\n[Preview truncated]`
    : text;
}

function jsonLength(value: unknown): number {
  try {
    return JSON.stringify(value)?.length ?? 0;
  } catch {
    return 0;
  }
}

function add(group: Map<string, number>, name: string, chars: number) {
  if (chars) {
    group.set(name, (group.get(name) ?? 0) + chars);
  }
}

function breakdown(group: Map<string, number>) {
  return [...group]
    .sort((a, b) => b[1] - a[1])
    .map(
      ([name, chars]) =>
        `    ${displayLabel(name).slice(0, 100)}: ~${count.format(estimate(chars))}`,
    );
}

function contentLength(content: unknown): number {
  if (typeof content === 'string') {
    return content.length;
  }
  if (!Array.isArray(content)) {
    return 0;
  }
  let length = 0;
  for (const part of content as Array<unknown>) {
    if (!part || typeof part !== 'object' || !('type' in part)) {
      continue;
    }
    switch (part.type) {
      case 'text':
        if ('text' in part && typeof part.text === 'string') {
          length += part.text.length;
        }
        break;
      case 'thinking':
        if ('thinking' in part && typeof part.thinking === 'string') {
          length += part.thinking.length;
        }
        break;
      case 'toolCall':
        length += jsonLength(part);
        break;
    }
  }
  return length;
}

function observe(messages: ContextWithSystemEvent['messages']): Snapshot {
  const sizes: Snapshot['sizes'] = {
    Conversation: 0,
    'Tool results': 0,
    'System instructions': 0,
    'Project instructions': 0,
    'Skills and tools': 0,
  };
  const results: Array<Result> = [];
  const conversation = new Map<string, number>();
  const outputs = new Map<string, number>();
  const declarations = new Map<string, number>();
  for (const message of messages) {
    switch (message.role) {
      case 'system': {
        sizes['System instructions'] += contentLength(message.content);
        for (const [section, text] of Object.entries(message.sections ?? {})) {
          const bucket =
            section === 'project_context'
              ? 'Project instructions'
              : section === 'skills' || section === 'tools'
                ? 'Skills and tools'
                : 'System instructions';
          sizes[bucket] += text?.length ?? 0;
        }
        for (const tool of message.toolsAdded ?? []) {
          const chars = jsonLength(tool);
          add(declarations, tool.name, chars);
          sizes['Skills and tools'] += chars;
        }
        sizes['Skills and tools'] += jsonLength(message.toolsRemoved);
        break;
      }
      case 'toolResult': {
        const chars = contentLength(message.content);
        sizes['Tool results'] += chars;
        add(outputs, message.toolName, chars);
        if (
          chars &&
          (results.length < 10 || chars > (results.at(-1)?.chars ?? 0))
        ) {
          results.push({
            id: message.toolCallId,
            name: message.toolName,
            chars,
          });
          results.sort((a, b) => b.chars - a.chars);
          if (results.length > 10) {
            results.pop();
          }
        }
        break;
      }
      case 'assistant':
        for (const part of message.content) {
          const label =
            part.type === 'text'
              ? 'Replies'
              : part.type === 'thinking'
                ? 'Thinking'
                : 'Tool calls';
          add(conversation, label, contentLength([part]));
        }
        break;
      case 'user':
      case 'custom':
        add(
          conversation,
          message.role === 'user' ? 'User' : 'Custom',
          contentLength(message.content),
        );
        break;
      case 'branchSummary':
      case 'compactionSummary':
        add(conversation, 'Summaries', message.summary.length);
        break;
      case 'bashExecution':
        if (!message.excludeFromContext) {
          const chars = message.command.length + message.output.length;
          add(outputs, 'Shell commands', chars);
          sizes['Tool results'] += chars;
        }
        break;
    }
  }
  for (const chars of conversation.values()) {
    sizes.Conversation += chars;
  }
  return {
    time: Date.now(),
    conversation,
    declarations,
    outputs,
    sizes,
    total: estimate(Object.values(sizes).reduce((sum, size) => sum + size, 0)),
    results,
  };
}

export default function context(pi: ExtensionAPI): void {
  const overflow = installOverflow(pi);
  let current: Snapshot | undefined;
  let history: Array<{ time: number; total: number }> = [];
  const reset = () => {
    current = undefined;
    history = [];
  };
  pi.on('session_start', reset);
  pi.on('session_shutdown', reset);
  pi.on('session_tree', reset);
  pi.on('session_compact', reset);
  pi.on('model_select', reset);
  pi.on('context_with_system', ({ messages }) => {
    current = observe(messages);
    history.push({ time: current.time, total: current.total });
    if (history.length > 12) {
      history.shift();
    }
  });
  pi.on('turn_end', ({ message }) => {
    if (
      !current ||
      message.role !== 'assistant' ||
      !['stop', 'length', 'toolUse'].includes(message.stopReason)
    ) {
      return;
    }
    const { input, cacheRead, cacheWrite } = message.usage;
    const reported = input + cacheRead + cacheWrite;
    if (Number.isFinite(reported) && reported > 0) {
      current.input = reported;
    }
  });

  pi.registerCommand('context', {
    description:
      'Inspect context usage and captured research: list, search <text>, clear',
    getArgumentCompletions: completeArgs((args) =>
      args.length ? [] : ['list', 'search', 'clear'],
    ),
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        process.stderr.write('/context requires TUI or RPC.\n');
        return;
      }
      if (args.trim()) {
        const text = overflow.command(args.trim());
        if (ctx.mode === 'tui') {
          await inspectText(ctx, 'Session overflow', text);
        } else {
          toast(ctx, text, 'info');
        }
        return;
      }
      const usage = ctx.getContextUsage();
      const used =
        typeof usage?.tokens === 'number'
          ? count.format(usage.tokens)
          : 'unavailable';
      const window =
        contextTokens(ctx.model?.provider ?? '', ctx.model?.id ?? '') ??
        usage?.contextWindow ??
        ctx.model?.contextWindow;
      const gauge = `Pi usage estimate: ${used}${window ? ` / ${count.format(window)}` : ''}`;
      const snapshot = current;
      const lines = [gauge, overflow.summary()];
      if (snapshot) {
        lines.push(
          '',
          `Observed at Pi assembly: ${new Date(snapshot.time).toLocaleTimeString()}`,
          'Approximate text sizes only (characters / 4); excludes media and provider framing.',
          'Later hooks and provider serialization can change what is sent.',
        );
        for (const name of buckets) {
          lines.push(
            `  ${name}: ~${count.format(estimate(snapshot.sizes[name]))}`,
          );
          if (name === 'Conversation') {
            lines.push(...breakdown(snapshot.conversation));
          } else if (name === 'Tool results') {
            lines.push(...breakdown(snapshot.outputs));
          } else if (
            name === 'Skills and tools' &&
            snapshot.declarations.size
          ) {
            lines.push(
              '    Tool declarations (including updates):',
              ...breakdown(snapshot.declarations),
            );
          }
        }
        lines.push(
          `  Total: ~${count.format(snapshot.total)}`,
          `Provider-reported input (including cache): ${snapshot.input === undefined ? 'unavailable' : count.format(snapshot.input)}`,
          '',
          'Recent observed estimates (since last reset)',
        );
        for (const { time, total } of history) {
          lines.push(
            `  ${new Date(time).toLocaleTimeString()}: ~${count.format(total)}`,
          );
        }
      } else {
        lines.push(
          'No request observed since the last session, branch, model, or compaction reset.',
        );
      }
      if (ctx.mode !== 'tui') {
        toast(ctx, lines.join('\n'), 'info');
        return;
      }
      if (!snapshot) {
        await inspectText(ctx, 'Context', lines.join('\n'));
        return;
      }
      const items = [
        { value: 'overview', label: 'Usage and recent growth' },
        {
          value: 'system',
          label: 'Reveal current system instructions',
          description: 'Local preview; not the historical provider payload',
        },
        ...snapshot.results.map(({ name, chars }, index) => ({
          value: String(index),
          label: `${displayLabel(name).slice(0, 100)} #${index + 1}`,
          description: `~${count.format(estimate(chars))} tokens · ${count.format(chars)} text characters`,
        })),
      ];
      for await (const selected of inspectChoices(ctx, gauge, items)) {
        if (!history.some(({ time }) => time === snapshot.time)) {
          return;
        }
        if (selected === 'overview') {
          await inspectText(ctx, 'Context', lines.join('\n'));
        } else if (selected === 'system') {
          await inspectText(
            ctx,
            'Current system instructions',
            clip(ctx.getSystemPrompt()) || 'No current system text.',
          );
        } else {
          const result = snapshot.results[Number(selected)];
          if (!result) {
            return;
          }
          const message = ctx.sessionManager
            .buildSessionProjection()
            .messages.findLast(
              (entry) =>
                entry.role === 'toolResult' &&
                entry.toolCallId === result.id &&
                entry.toolName === result.name,
            );
          let text = '';
          if (message?.role === 'toolResult') {
            for (const part of message.content) {
              if (part.type !== 'text') {
                continue;
              }
              text += `${text ? '\n' : ''}${part.text.slice(0, detailLimit - text.length + 1)}`;
              if (text.length > detailLimit) {
                break;
              }
            }
          }
          await inspectText(
            ctx,
            'Tool result from the current session projection',
            clip(text) || 'No matching text is available.',
          );
        }
      }
    },
  });
}
