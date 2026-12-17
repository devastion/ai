import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { asRecord } from '@devastion/shared/json';
import type {
  ExtensionAPI,
  ExtensionCommandContext,
} from '@earendil-works/pi-coding-agent';

import { completeArgs } from '../../../apps/pi/lib/completions.ts';
import { isSshRouted } from '../../../apps/pi/lib/events.ts';
import { privatePath } from '../../../apps/pi/lib/path.ts';
import { sessionMask } from '../../../apps/pi/lib/secrets.ts';
import {
  displayLabel,
  inspectChoices,
  inspectText,
} from '../../../apps/pi/lib/ui/index.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';

const scope = 'recall:scope';
async function search(
  ctx: ExtensionCommandContext,
  query: string,
  mask: (text: string) => string,
  signal: AbortSignal,
) {
  const manager = ctx.sessionManager;
  const directory = manager.getSessionDir();
  const matches: Array<{ label: string; text: string }> = [];
  if (!directory) {
    return matches;
  }
  const files = (await readdir(directory, { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.isFile() &&
        entry.name.endsWith('.jsonl') &&
        !privatePath(entry.name),
    )
    .map((entry) => entry.name)
    .sort()
    .reverse()
    .slice(0, 100);
  let budget = 64 * 1024 * 1024;
  for (const name of files) {
    if (
      signal.aborted ||
      !ctx.isProjectTrusted() ||
      matches.length >= 20 ||
      budget <= 0
    ) {
      break;
    }
    const path = join(directory, name);
    if (path === manager.getSessionFile()) {
      continue;
    }
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    ).catch(() => undefined);
    if (!file) {
      continue;
    }
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > Math.min(budget, 16 * 1024 * 1024)) {
        continue;
      }
      const head = Buffer.alloc(8192);
      const { bytesRead } = await file.read(head, 0, head.length, 0);
      const end = head.subarray(0, bytesRead).indexOf(10);
      if (end < 0) {
        continue;
      }
      const header = asRecord(JSON.parse(head.toString('utf8', 0, end)));
      if (
        header?.type !== 'session' ||
        header.cwd !== ctx.cwd ||
        typeof header.id !== 'string' ||
        header.id === manager.getSessionId()
      ) {
        continue;
      }
      budget -= info.size;
      const body = Buffer.alloc(info.size);
      const read = await file.read(body, 0, info.size, 0);
      if (
        read.bytesRead !== info.size ||
        !body.subarray(0, end).equals(head.subarray(0, end))
      ) {
        continue;
      }
      const rows = body.toString('utf8').split('\n');
      let local = false;
      let remote = false;
      for (const row of rows) {
        if (!row.includes(scope)) {
          continue;
        }
        const entry = asRecord(JSON.parse(row));
        if (entry?.type === 'custom' && entry.customType === scope) {
          if (entry.data === 'local') {
            local = true;
          } else {
            remote = true;
          }
        }
      }
      if (remote) {
        continue;
      }
      const snippets: Array<string> = [];
      for (const row of rows.reverse()) {
        if (!row.trim()) {
          continue;
        }
        const entry = asRecord(JSON.parse(row));
        if (entry?.type !== 'message') {
          continue;
        }
        const message = asRecord(entry.message);
        if (message?.role !== 'assistant' && message?.role !== 'user') {
          continue;
        }
        const content = message.content;
        const text =
          typeof content === 'string'
            ? content
            : Array.isArray(content)
              ? content
                  .map((value) => {
                    const part = asRecord(value);
                    return part?.type === 'text' &&
                      typeof part.text === 'string'
                      ? part.text
                      : '';
                  })
                  .join('')
              : '';
        const clean = mask(displayLabel(mask(text)));
        const at = clean.toLowerCase().indexOf(query);
        if (clean && at >= 0) {
          snippets.push(
            `${message.role}: ${clean.slice(Math.max(0, at - 180), at + 700)}`,
          );
        }
        if (snippets.length >= 6) {
          break;
        }
      }
      if (snippets.length) {
        matches.push({
          label: `${info.mtime.toISOString().slice(0, 10)} · ${local ? 'local' : 'unverified'} · ${displayLabel(mask(header.id)).slice(0, 80)}`,
          text: snippets.reverse().join('\n\n'),
        });
      }
    } catch {
      continue;
    } finally {
      await file.close();
    }
  }
  return matches;
}

export default function recall(pi: ExtensionAPI) {
  const lifetime = new AbortController();
  pi.on('session_start', (_event, ctx) => {
    if (!ctx.sessionManager.getSessionFile()) {
      return;
    }
    const remote = isSshRouted(pi.events);
    const entries = ctx.sessionManager.getEntries();
    if (
      remote ||
      !entries.some(
        (entry) => entry.type === 'message' || entry.type === 'custom',
      )
    ) {
      pi.appendEntry(scope, remote ? 'ssh' : 'local');
    }
  });
  pi.on('session_shutdown', () => lifetime.abort());
  pi.registerCommand('recall', {
    description:
      'Search prior conversations in this working directory: /recall <text> or --recent',
    getArgumentCompletions: completeArgs(['--recent']),
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        return;
      }
      if (!ctx.isProjectTrusted() || isSshRouted(pi.events)) {
        return toast(
          ctx,
          'Recall requires a trusted local project.',
          'warning',
        );
      }
      const query = args.trim();
      const signal = AbortSignal.any([
        lifetime.signal,
        AbortSignal.timeout(8000),
      ]);
      const matches = await search(
        ctx,
        query === '--recent' ? '' : query.toLowerCase(),
        sessionMask(pi.events).mask,
        signal,
      ).catch(() => undefined);
      if (lifetime.signal.aborted || !ctx.isProjectTrusted()) {
        return;
      }
      if (!matches?.length) {
        return toast(
          ctx,
          matches
            ? 'No matches in recent local sessions.'
            : 'Session directory unavailable.',
          'info',
        );
      }
      if (ctx.mode !== 'tui') {
        return toast(
          ctx,
          matches
            .map((item) => `${item.label} ${item.text.slice(0, 200)}`)
            .join('\n'),
          'info',
        );
      }
      const choices = matches.map(({ label, text }, i) => ({
        value: String(i),
        label,
        description: text.split('\n')[0]?.slice(0, 140),
      }));
      for await (const choice of inspectChoices(
        ctx,
        'Prior sessions · recent files, all branches',
        choices,
        lifetime.signal,
      )) {
        if (!ctx.isProjectTrusted()) {
          return;
        }
        const item = matches[Number(choice)];
        if (item) {
          await inspectText(ctx, item.label, item.text);
        }
      }
    },
  });
}
