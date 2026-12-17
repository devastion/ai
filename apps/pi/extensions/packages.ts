import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { domains as packages } from '../../../domains/registry.ts';
import { packageReport } from '../lib/package-report.ts';
import { displayLabel, inspectText } from '../lib/ui/index.ts';
import { toast } from '../lib/ui/toast.ts';

export default function packageCommand(pi: ExtensionAPI): void {
  pi.registerCommand('packages', {
    description:
      'List configured packages or inspect one with /packages <name>',
    getArgumentCompletions(prefix) {
      return ['global', ...packages.map((pkg) => pkg.name)]
        .filter((name) => name.startsWith(prefix.trim()))
        .map((name) => ({ value: name, label: name }));
    },
    async handler(args, ctx) {
      let report;
      try {
        report = packageReport(args.trim());
      } catch (error) {
        const message =
          error instanceof Error
            ? displayLabel(error.message)
            : 'Package discovery failed';
        if (ctx.hasUI) {
          toast(ctx, message, 'error');
        } else {
          process.stderr.write(`${message}\n`);
        }
        return;
      }
      const text =
        report ?? 'Usage: /packages [name]. Run /packages to list names.';
      if (!ctx.hasUI) {
        process.stderr.write(`${text}\n`);
      } else if (ctx.mode === 'tui' && report) {
        await inspectText(ctx, 'Pi packages', report);
      } else {
        toast(ctx, text, report ? 'info' : 'warning');
      }
    },
  });
}
