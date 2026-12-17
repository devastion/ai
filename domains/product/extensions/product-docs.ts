import { accessSync, constants } from 'node:fs';

import { isRecord } from '@devastion/shared/json';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { readDocument } from '../../../apps/pi/lib/document.ts';
import { isSshRouted } from '../../../apps/pi/lib/events.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';

const documents = [
  ['VISION.md', '/vision-md'],
  ['BRAND.md', '/brand-md'],
  ['VOICE.md', '/voice-md'],
  ['DESIGN.md', undefined],
  ['STRATEGY.md', undefined],
  ['AUDIENCE.md', undefined],
  ['PRINCIPLES.md', undefined],
  ['ROADMAP.md', undefined],
] as const;

export default function productDocs(pi: ExtensionAPI) {
  pi.registerCommand('product-docs', {
    description: 'Inspect product direction document availability',
    async handler(_args, ctx) {
      if (!ctx.hasUI) {
        process.stderr.write('/product-docs requires UI.\n');
        return;
      }
      if (isSshRouted(pi.events)) {
        toast(
          ctx,
          'Product documents are not inspected in SSH sessions.',
          'warning',
        );
        return;
      }
      if (!ctx.isProjectTrusted()) {
        toast(ctx, 'Select a trusted project first.', 'warning');
        return;
      }
      const rows = documents.map(([name, command]) => {
        let status: string;
        try {
          accessSync(`${ctx.cwd}/${name}`, constants.F_OK);
          status = readDocument(ctx.cwd, name).trim() ? 'Present' : 'Empty';
        } catch (error) {
          if (isRecord(error) && error.code === 'ENOENT') {
            status = 'Missing';
          } else {
            status = 'Unreadable';
          }
        }
        const action =
          status === 'Missing' && command ? `       ${command}` : '';
        return `${name.padEnd(17)} ${status}${action}`;
      });
      const missing = documents.find(
        ([name, command]) =>
          command &&
          rows.some((row) => row.startsWith(name) && row.includes('Missing')),
      );
      const next = missing
        ? `\n\nNext: Define the product's ${missing[0] === 'VISION.md' ? 'vision' : missing[0] === 'BRAND.md' ? 'brand identity' : 'voice'}.`
        : '';
      toast(ctx, `Product direction\n\n${rows.join('\n')}${next}`, 'info');
    },
  });
}
