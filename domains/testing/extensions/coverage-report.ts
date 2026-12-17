import { relative, resolve } from 'node:path';

import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

import { documentArgs, readDocument } from '../../../apps/pi/lib/document.ts';
import { isPathWithin, privatePath } from '../../../apps/pi/lib/path.ts';
import { changedLines } from '../../git/lib/git-changes.ts';
import { label, qaCommand } from '../lib/command.ts';

type Lines = Map<number, boolean>;

function lcov(cwd: string, text: string) {
  const sources = new Map<string, Lines>();
  let lines: Lines | undefined;
  for (const line of text.split(/\r?\n/u)) {
    if (line.startsWith('SF:')) {
      if (lines || !line.slice(3).trim()) {
        throw new Error('Invalid source');
      }
      const path = resolve(cwd, line.slice(3));
      lines = sources.get(path) ?? new Map<number, boolean>();
      sources.set(path, lines);
    } else if (line.startsWith('DA:')) {
      const match = /^DA:([1-9]\d*),(\d+)(?:,[^,]+)?$/u.exec(line);
      if (
        !lines ||
        !match ||
        !Number.isSafeInteger(Number(match[1])) ||
        !Number.isSafeInteger(Number(match[2]))
      ) {
        throw new Error('Invalid line coverage');
      }
      const number = Number(match[1]);
      lines.set(number, !!lines.get(number) || Number(match[2]) > 0);
    } else if (line === 'end_of_record') {
      if (!lines) {
        throw new Error('Missing source');
      }
      lines = undefined;
    }
  }
  if (lines || !sources.size) {
    throw new Error('Incomplete LCOV');
  }
  return sources;
}

export default function coverageReport(pi: ExtensionAPI) {
  qaCommand(
    pi,
    'coverage-report',
    'Inspect LCOV line hits and uncovered changes against HEAD',
    async (args, ctx) => {
      const [file, extra] = documentArgs(args);
      if (!file || extra !== undefined) {
        return 'Usage: /coverage-report <lcov.info>';
      }
      const sources = lcov(ctx.cwd, readDocument(ctx.cwd, file));
      let total = 0;
      let hit = 0;
      const details: Array<string> = [];
      function source(path: string) {
        return isPathWithin(ctx.cwd, path) && !privatePath(path)
          ? label(pi, relative(ctx.cwd, path)).slice(0, 200)
          : '[outside project or private]';
      }
      for (const [path, lines] of sources) {
        const missed = [...lines]
          .filter(([, covered]) => !covered)
          .map(([number]) => number);
        total += lines.size;
        hit += lines.size - missed.length;
        if (missed.length && details.length < 20) {
          details.push(
            `${source(path)} · ${missed.length} missed: ${missed.slice(0, 12).join(', ')}${missed.length > 12 ? ' …' : ''}`,
          );
        }
      }
      const report = [
        `LCOV · ${hit}/${total} instrumented lines hit across ${sources.size} files. Report revision not verified.`,
      ];
      try {
        const changed = await changedLines(ctx.cwd, AbortSignal.timeout(5000));
        const misses: Array<string> = [];
        let covered = 0;
        let unmapped = 0;
        let count = 0;
        for (const [path, additions] of changed) {
          const lines = sources.get(path);
          for (const number of additions) {
            const status = lines?.get(number);
            if (status === undefined) {
              unmapped++;
            } else if (status) {
              covered++;
            } else {
              count++;
              if (misses.length < 50) {
                misses.push(`${source(path)}:${number}`);
              }
            }
          }
        }
        report.push(
          `Tracked text additions vs HEAD · ${covered} hit · ${count} missed · ${unmapped} unmapped (including non-code)`,
          ...misses,
        );
        if (count > misses.length) {
          report.push('More uncovered changes omitted.');
        }
      } catch {
        report.push(
          'Changed lines unavailable: requires HEAD and a complete local diff without clean filters.',
        );
      }
      if (details.length) {
        report.push('Uncovered lines (first 20 files)', ...details);
      }
      return report.join('\n');
    },
  );
}
