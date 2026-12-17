import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';

import { inspectChoices, inspectText } from '../../../apps/pi/lib/ui/index.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';
import {
  readLocalChanges,
  readLocalPatch,
  safeGitText,
} from '../lib/git-changes.ts';

function singleLine(text: string) {
  return safeGitText(text).replaceAll('\n', String.raw`\u000a`);
}

async function browse(ctx: ExtensionCommandContext, signal: AbortSignal) {
  const { root, entries, notices } = await readLocalChanges(ctx.cwd, signal);
  signal.throwIfAborted();
  if (notices.length) {
    toast(ctx, notices.join('\n'), 'warning');
  }
  if (!entries.length) {
    toast(
      ctx,
      notices.length ? 'No local changes to display.' : 'No local changes.',
      'info',
    );
    return;
  }
  const title = `Local changes: ${singleLine(root)}`;
  const items = entries.map(({ scope, label }, index) => ({
    value: String(index),
    label: `${scope}: ${singleLine(label)}`,
  }));
  for await (const selected of inspectChoices(ctx, title, items, signal)) {
    const entry = entries[Number(selected)];
    if (!entry || signal.aborted) {
      return;
    }
    if (!ctx.isProjectTrusted()) {
      toast(ctx, 'The local project is no longer trusted.', 'warning');
      return;
    }
    const text = await readLocalPatch(root, entry, signal).catch(
      () => 'Git could not read this diff. Run /changes again to refresh.',
    );
    signal.throwIfAborted();
    await inspectText(
      ctx,
      `${entry.scope}: ${singleLine(entry.label)}`,
      text,
      'diff',
    );
  }
}

export default function changes(pi: ExtensionAPI): void {
  const session = new AbortController();
  let browsing = false;
  pi.on('session_shutdown', () => session.abort());
  pi.registerCommand('changes', {
    description:
      'Browse staged, unstaged, and untracked paths in the local worktree',
    async handler(args, ctx) {
      const warn = (message: string) => {
        if (ctx.hasUI) {
          toast(ctx, message, 'warning');
        } else {
          process.stderr.write(`${message}\n`);
        }
      };
      if (ctx.mode !== 'tui' || !ctx.hasUI) {
        warn('/changes requires the interactive Pi terminal.');
        return;
      }
      if (args.trim()) {
        warn('Usage: /changes');
        return;
      }
      if (!ctx.isProjectTrusted()) {
        warn('/changes requires a trusted local Git worktree.');
        return;
      }
      if (browsing) {
        warn('/changes is already open.');
        return;
      }
      browsing = true;
      try {
        await browse(ctx, session.signal);
      } catch (error) {
        if (!session.signal.aborted) {
          warn(
            error instanceof Error
              ? singleLine(error.message.slice(0, 512))
              : '/changes could not browse the local Git worktree.',
          );
        }
      } finally {
        browsing = false;
      }
    },
  });
}
