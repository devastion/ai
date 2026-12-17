import type {
  ExtensionAPI,
  ExtensionContext,
} from '@earendil-works/pi-coding-agent';

import { openCommandPalette } from '../lib/command-palette.ts';
import { displayLabel } from '../lib/ui/index.ts';
import { toast } from '../lib/ui/toast.ts';

const sources = ['extension', 'prompt', 'skill'];

export default function commands(pi: ExtensionAPI): void {
  const open = (ctx: ExtensionContext) => openCommandPalette(pi, ctx);
  pi.registerShortcut('alt+shift+c', {
    description: 'Open the command and resource palette',
    handler: open,
  });
  pi.registerCommand('palette', {
    description: 'Search and insert commands, prompts and skills',
    handler: async (_args, ctx) => open(ctx),
  });
  pi.registerCommand('commands', {
    description:
      'Browse commands and their origins: /commands [extension|prompt|skill]',
    getArgumentCompletions(prefix) {
      return sources
        .filter((source) => source.startsWith(prefix.trim()))
        .map((source) => ({ value: source, label: source }));
    },
    async handler(args, ctx) {
      const filter = args.trim();
      const items = pi
        .getCommands()
        .filter(({ source }) => !filter || source === filter)
        .map(({ name, source, description, sourceInfo }) => ({
          label: `/${displayLabel(name)} · ${source}`,
          description: displayLabel(description ?? ''),
          value: displayLabel(sourceInfo.path),
        }));
      if (!items.length || ctx.mode !== 'tui') {
        const report = items.length
          ? items.map(({ label, value }) => `${label}: ${value}`).join('\n')
          : 'No matches. Usage: /commands [extension|prompt|skill]';
        if (ctx.hasUI) {
          toast(ctx, report, 'info');
        } else {
          process.stderr.write(`${report}\n`);
        }
        return;
      }
      await openCommandPalette(pi, ctx, filter || undefined);
    },
  });
}
