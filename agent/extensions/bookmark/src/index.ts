import { describeError } from '@devastion/pi-lib';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
  SessionEntry,
} from '@earendil-works/pi-coding-agent';

const previewLength = 120;

function clean(value: string): string {
  return value
    .replaceAll(/[\p{Cc}\p{Cf}]+/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim();
}

async function summaryOptions(
  ctx: ExtensionCommandContext,
): Promise<{ summarize: boolean; customInstructions?: string } | undefined> {
  const choice = await ctx.ui.select('Summarize branch?', [
    'No summary',
    'Summarize',
    'Summarize with custom prompt',
  ]);
  if (choice === undefined) {
    return undefined;
  }
  if (choice === 'Summarize with custom prompt') {
    const customInstructions = await ctx.ui.editor('Custom summarization instructions');
    if (customInstructions === undefined) {
      return summaryOptions(ctx);
    }
    return { summarize: true, customInstructions };
  }
  return { summarize: choice === 'Summarize' };
}

function preview(entry: SessionEntry): string {
  let content = '';
  if (entry.type === 'message' && 'content' in entry.message) {
    const value = entry.message.content;
    if (typeof value === 'string') {
      content = value;
    } else if (Array.isArray(value)) {
      content = value
        .filter((part) => part.type === 'text')
        .map((part) => part.text)
        .join(' ');
    }
  } else if (entry.type === 'custom_message') {
    content =
      typeof entry.content === 'string'
        ? entry.content
        : entry.content
            .filter((part) => part.type === 'text')
            .map((part) => part.text)
            .join(' ');
  } else if (entry.type === 'compaction' || entry.type === 'branch_summary') {
    content = entry.summary;
  }
  return clean(content).slice(0, previewLength) || `[${entry.type}]`;
}

export default function bookmark(pi: ExtensionAPI): void {
  pi.registerCommand('bookmark', {
    description: 'Label the latest assistant message on the active branch',
    // oxlint-disable-next-line require-await, typescript/require-await -- pi command handlers return promises
    handler: async (args, ctx) => {
      try {
        const entry = ctx.sessionManager
          .getBranch()
          .findLast((item) => item.type === 'message' && item.message.role === 'assistant');
        if (entry === undefined) {
          ctx.ui.notify('No assistant message to bookmark on this branch', 'warning');
          return;
        }
        const label = args.trim() || `bookmark-${Date.now()}`;
        pi.setLabel(entry.id, label);
        ctx.ui.notify(`Bookmarked as: ${label}`, 'info');
      } catch (error: unknown) {
        ctx.ui.notify(`Could not bookmark: ${describeError(error)}`, 'error');
      }
    },
  });

  pi.registerCommand('bookmarks', {
    description: 'Select a labeled session entry and navigate to it',
    handler: async (_args, ctx) => {
      if (!ctx.hasUI) {
        ctx.ui.notify('Bookmarks require an interactive UI', 'warning');
        return;
      }
      try {
        const entries = ctx.sessionManager.getEntries().flatMap((entry) => {
          const label = ctx.sessionManager.getLabel(entry.id);
          return label !== undefined && label !== '' ? [{ entry, label }] : [];
        });
        if (entries.length === 0) {
          ctx.ui.notify('No labeled entries in this session', 'info');
          return;
        }
        const options = entries.map(
          ({ entry, label }, index) => `${index + 1}. ${clean(label)} — ${preview(entry)}`,
        );
        const selected = await ctx.ui.select('Bookmarks', options);
        const index = selected === undefined ? -1 : options.indexOf(selected);
        const target = entries[index];
        if (!target) {
          return;
        }

        const optionsForNavigation =
          pi.getSettings().branchSummary?.skipPrompt === true
            ? { summarize: false }
            : await summaryOptions(ctx);
        if (optionsForNavigation === undefined) {
          return;
        }
        const result = await ctx.navigateTree(target.entry.id, optionsForNavigation);
        if (result.cancelled) {
          ctx.ui.notify('Navigation cancelled', 'info');
        }
      } catch (error: unknown) {
        ctx.ui.notify(`Could not navigate bookmarks: ${describeError(error)}`, 'error');
      }
    },
  });
}
