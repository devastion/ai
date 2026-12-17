import { isRecord } from '@devastion/shared/json';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { Marked } from '@earendil-works/pi-tui';

import { completeArgs } from '../../../apps/pi/lib/completions.ts';
import { documentArgs, readDocument } from '../../../apps/pi/lib/document.ts';
import { inspectText } from '../../../apps/pi/lib/ui/index.ts';
import { toast } from '../../../apps/pi/lib/ui/toast.ts';

type Inventory = Map<string, Map<string, Array<number>>>;

const markdown = new Marked();

function inventory(text: string) {
  const values: Inventory = new Map();
  const issues: Array<string> = [];
  function add(kind: string, value: string, line: number) {
    const group = values.get(kind) ?? new Map<string, Array<number>>();
    const lines = group.get(value) ?? [];
    lines.push(line);
    group.set(value, lines);
    values.set(kind, group);
  }
  const lines = text.split(/\r?\n/);
  const anchors = new Set<string>();
  const links: Array<{ id: string; line: number }> = [];
  function lineOf(raw: string) {
    const offset = text.indexOf(raw);
    return text.slice(0, Math.max(0, offset)).split('\n').length;
  }
  function inspectTokens(tokens: unknown) {
    if (!Array.isArray(tokens)) {
      return;
    }
    for (const token of tokens) {
      if (!isRecord(token)) {
        continue;
      }
      if (token.type === 'def' && typeof token.raw === 'string') {
        add('Link definition', token.raw, lineOf(token.raw));
      } else if (
        (token.type === 'link' || token.type === 'image') &&
        typeof token.href === 'string' &&
        typeof token.raw === 'string'
      ) {
        const line = lineOf(token.raw);
        add('Link', token.href, line);
        if (token.href.startsWith('#')) {
          links.push({ id: token.href.slice(1), line });
        }
      }
      inspectTokens(token.tokens);
      inspectTokens(token.items);
    }
  }
  inspectTokens(markdown.lexer(text));
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i] ?? '';
    const start = i + 1;
    const fence = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    const front = i === 0 && line === '---';
    if (front || fence) {
      while (++i < lines.length) {
        const closing = lines[i] ?? '';
        if (!fence) {
          if (/^(---|\.\.\.)\s*$/.test(closing)) {
            break;
          }
        } else if (
          /^ {0,3}(`+|~+)\s*$/.test(closing) &&
          closing.trim().startsWith(fence)
        ) {
          break;
        }
      }
      const kind = front ? 'Frontmatter' : 'Code block';
      if (i === lines.length) {
        issues.push(`Line ${start} · unclosed ${kind.toLowerCase()}`);
      }
      add(kind, lines.slice(start - 1, i + 1).join('\n'), start);
      continue;
    }
    const heading = /^ {0,3}#{1,6}\s+(.+)/.exec(line)?.[1];
    if (heading) {
      const id = heading
        .toLowerCase()
        .trim()
        .replaceAll(/[^\p{L}\p{N}_ -]/gu, '')
        .replaceAll(' ', '-');
      if (anchors.has(id)) {
        issues.push(
          `Line ${start} · repeated heading slug, check generated anchors`,
        );
      }
      anchors.add(id);
      add('Heading slug', id, start);
    }
    for (const match of line.matchAll(/\b(?:id|name)=["']([^"']+)["']/gi)) {
      anchors.add(match[1] ?? '');
      add('Explicit anchor', match[1] ?? '', start);
    }
    line = line.replaceAll(
      /(?<!`)(`+)([^`\n]+)\1(?!`)/g,
      (_, _code: string, body: string) => {
        add('Inline code', body, start);
        return ' ';
      },
    );
    if (/^\s*\$ \S/.test(line)) {
      add('Command', line.trim(), start);
    }
    for (const match of line.matchAll(
      /(?<![\w-])(?:--[a-z][\w-]*(?:=\S+)?|-[a-z]\b|[+-]?v?\d+(?:[.,]\d+)*(?:[ \t]?(?:%|[KMGT]i?B|bytes?|ms|ns|s|min|hours?|days?|Hz|px|USD|EUR)(?!\w))?)/gi,
    )) {
      add(
        match[0].startsWith('-') && /^--?[a-z]/i.test(match[0])
          ? 'Flag'
          : 'Number or unit',
        match[0],
        start,
      );
    }
  }
  for (const { id, line } of links) {
    if (id && !anchors.has(id)) {
      issues.push(`Line ${line} · check local link against rendered anchors`);
    }
  }
  return { values, issues };
}

export function inspectProse(before: string, after?: string) {
  const first = inventory(before);
  const current = after === undefined ? first : inventory(after);
  const lines = [...current.issues];
  if (after === undefined) {
    for (const [kind, group] of current.values) {
      let count = 0;
      for (const occurrences of group.values()) {
        count += occurrences.length;
      }
      lines.push(`${kind} · ${count}`);
    }
    if (!current.issues.length) {
      lines.unshift('No structural warnings detected.');
    }
  } else {
    function changes(a: Inventory, b: Inventory, label: string) {
      for (const [kind, group] of a) {
        for (const [value, positions] of group) {
          const missing =
            positions.length - (b.get(kind)?.get(value)?.length ?? 0);
          if (missing > 0) {
            lines.push(
              `${kind} · ${label} ×${missing} · source lines ${positions.slice(0, 8).join(', ')}`,
            );
          }
        }
      }
    }
    changes(first.values, current.values, 'removed from original');
    changes(current.values, first.values, 'added in revision');
    if (!lines.length) {
      lines.push('No protected value changes detected.');
    }
  }
  return [
    'Markdown heuristics only. Check meaning, order and rendered anchors manually.',
    ...lines.slice(0, 200),
    ...(lines.length > 200 ? ['More differences omitted.'] : []),
  ].join('\n');
}

export default function prose(pi: ExtensionAPI) {
  pi.registerCommand('prose', {
    description:
      'Inspect Markdown structure or compare protected content in two local files',
    getArgumentCompletions: completeArgs(['check', 'compare']),
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        process.stderr.write('/prose requires UI.\n');
        return;
      }
      const [action, a, b, ...extra] = documentArgs(args);
      if (
        !a ||
        extra.length ||
        !(
          (action === 'check' && b === undefined) ||
          (action === 'compare' && b)
        )
      ) {
        toast(
          ctx,
          'Usage: /prose check <file> | /prose compare <original> <revision>',
          'warning',
        );
        return;
      }
      if (!ctx.isProjectTrusted()) {
        toast(ctx, 'Select a trusted project first.', 'warning');
        return;
      }
      try {
        const report = inspectProse(
          readDocument(ctx.cwd, a),
          b ? readDocument(ctx.cwd, b) : undefined,
        );
        if (ctx.mode === 'tui') {
          await inspectText(ctx, 'Prose checks', report);
        } else {
          toast(ctx, report, 'info');
        }
      } catch {
        toast(
          ctx,
          'Use regular UTF-8 project files up to 1 MiB without symlinks.',
          'warning',
        );
      }
    },
  });
}
