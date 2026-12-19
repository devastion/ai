import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';

import { isSshRouted } from '../../../apps/pi/lib/events.ts';
import { exportMarkdown } from '../../../apps/pi/lib/markdown-export.ts';
import { sessionMask } from '../../../apps/pi/lib/secrets.ts';
import { displayLabel, inspectText } from '../../../apps/pi/lib/ui/index.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';

export { exportMarkdown };
export const checklistQuery = 'qa:checklist:query';

export function resetOnBranch(pi: ExtensionAPI, clear: () => void) {
  pi.on('session_start', clear);
  pi.on('session_tree', clear);
  pi.on('session_shutdown', clear);
}

export function label(pi: ExtensionAPI, value: string) {
  return sessionMask(pi.events).mask(displayLabel(value));
}

export function qaCommand(
  pi: ExtensionAPI,
  name: string,
  description: string,
  run: (
    args: string,
    ctx: ExtensionCommandContext,
  ) => string | undefined | Promise<string | undefined>,
) {
  pi.registerCommand(name, {
    description,
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        return;
      }
      if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
        toast(ctx, `/${name} requires a trusted local project.`, 'warning');
        return;
      }
      if (
        args.length > 2000 ||
        /[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(args)
      ) {
        toast(
          ctx,
          'Expected a single line of up to 2000 characters.',
          'warning',
        );
        return;
      }
      try {
        const result = await run(args.trim(), ctx);
        if (!result) {
          return;
        }
        const text = sessionMask(pi.events).mask(result);
        if (ctx.mode === 'tui' && text.includes('\n')) {
          await inspectText(ctx, `/${name}`, text);
        } else {
          toast(ctx, text, 'info');
        }
      } catch {
        toast(
          ctx,
          `/${name}: check the input. Reports must be valid local UTF-8 files up to 1 MiB, without symlinks.`,
          'error',
        );
      }
    },
  });
}
