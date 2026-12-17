import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import {
  checkSummariesQuery,
  isSshRouted,
} from '../../../apps/pi/lib/events.ts';
import { privatePath } from '../../../apps/pi/lib/path.ts';
import { choose } from '../../../apps/pi/lib/ui/choose.ts';
import {
  checklistQuery,
  exportMarkdown,
  label,
  qaCommand,
  resetOnBranch,
} from '../lib/command.ts';

const usage = `Usage: /qa-evidence note <observation> | screenshot <relative path> | check | item
/qa-evidence preview | export <new.md> | clear
Selections are snapshots. Screenshots are referenced, not copied. Changing branch clears the collection.`;

function screenshot(cwd: string, name: string) {
  if (
    !/\.(?:png|jpe?g|webp|gif)$/iu.test(name) ||
    privatePath(name) ||
    name.split(/[\\/]/u).some((part) => !part || part.startsWith('.'))
  ) {
    return false;
  }
  const path = join(realpathSync(cwd), name);
  try {
    return realpathSync(path) === path && lstatSync(path).isFile();
  } catch {
    return false;
  }
}

export default function qaEvidence(pi: ExtensionAPI) {
  let entries: Array<string> = [];
  resetOnBranch(pi, () => {
    entries = [];
  });
  qaCommand(
    pi,
    'qa-evidence',
    'Collect notes, screenshot paths, checklist items and check snapshots',
    async (args, ctx) => {
      const space = args.indexOf(' ');
      const action = space < 0 ? args : args.slice(0, space);
      const value = space < 0 ? '' : args.slice(space + 1).trim();
      if (args === 'clear') {
        entries = [];
        return 'Cleared QA evidence.';
      }
      if (!args || args === 'preview' || (action === 'export' && value)) {
        if (!entries.length) {
          return usage;
        }
        const text = [
          '# QA evidence',
          '',
          'Snapshots at selection time, not live results. Check freshness covers Git-visible file metadata and index only.',
          '',
          ...entries.map((entry) => `    ${label(pi, entry)}`),
        ].join('\n');
        if (action === 'export') {
          exportMarkdown(ctx, value, text);
          return;
        }
        return text;
      }
      if (entries.length >= 100) {
        return 'Collection full (100 entries). Export before clearing.';
      }
      let observation: string;
      const captured = new Date().toISOString();
      if (args === 'check' || args === 'item') {
        const current = entries;
        let result: Promise<Array<string>> | Array<string> | undefined;
        pi.events.emit(
          args === 'check' ? checkSummariesQuery : checklistQuery,
          (rows: Promise<Array<string>> | Array<string>) => {
            result = rows;
          },
        );
        const rows = await result;
        if (!rows?.length) {
          return args === 'check'
            ? 'No /checks results available.'
            : 'No /qa-session items available.';
        }
        const options = rows.map((row) => label(pi, row));
        const picked = await choose(ctx, `Select ${args} to capture`, options);
        const selection =
          picked.kind === 'choice'
            ? options[picked.values[0] ?? -1]
            : undefined;
        if (
          !selection ||
          !options.includes(selection) ||
          entries !== current ||
          !ctx.isProjectTrusted() ||
          isSshRouted(pi.events)
        ) {
          return;
        }
        observation = selection;
      } else if (action === 'screenshot' && value) {
        if (!screenshot(ctx.cwd, value)) {
          return 'Expected a local PNG, JPEG, GIF or WebP path without symlinks or hidden directories.';
        }
        observation = value;
      } else if (action === 'note' && value) {
        observation = value;
      } else {
        return usage;
      }
      entries.push(`${captured} · ${action} · ${label(pi, observation)}`);
      return `Captured ${action} (${entries.length}).`;
    },
  );
}
