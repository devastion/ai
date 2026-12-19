import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

import { privatePath } from './path.ts';
import { toast } from './ui/toast.ts';

export function exportMarkdown(
  ctx: ExtensionContext,
  name: string,
  text: string,
): boolean {
  if (
    !/^[\w-][\w.-]{0,100}\.md$/u.test(name) ||
    privatePath(name) ||
    /^(?:AGENTS|APPEND_SYSTEM|SYSTEM|CLAUDE|SKILL)\.md$/iu.test(name)
  ) {
    toast(
      ctx,
      'Choose a new report filename in the project root, e.g. qa-report.md.',
      'warning',
    );
    return false;
  }
  try {
    writeFileSync(join(ctx.cwd, name), `${text}\n`, {
      flag: 'wx',
      mode: 0o600,
    });
    toast(ctx, `Created ${name}.`, 'info');
    return true;
  } catch {
    toast(
      ctx,
      'Cannot create report. Choose a new writable filename.',
      'error',
    );
    return false;
  }
}
