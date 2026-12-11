import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runGit } from './run.ts';
import type { RunOptions } from './run.ts';
import { operation } from './state.ts';
import type { OperationName } from './state.ts';

export type ConflictKind =
  | 'both-modified'
  | 'deleted-by-us'
  | 'deleted-by-them'
  | 'added-by-both'
  | 'other';

export interface FileConflict {
  path: string;
  kind: ConflictKind;
  hunks: number;
  oursCommits: Array<string>;
  theirsCommits: Array<string>;
}

export interface ConflictReport {
  operation: OperationName | undefined;
  base: string | undefined;
  ours: string;
  theirs: string;
  files: Array<FileConflict>;
}

function kindOf(stages: ReadonlySet<number>): ConflictKind {
  const base = stages.has(1);
  const ours = stages.has(2);
  const theirs = stages.has(3);
  if (ours && theirs) {
    return base ? 'both-modified' : 'added-by-both';
  }
  if (ours) {
    return 'deleted-by-them';
  }
  if (theirs) {
    return 'deleted-by-us';
  }
  return 'other';
}

function groupStages(listing: string): Map<string, Set<number>> {
  const byPath = new Map<string, Set<number>>();
  for (const line of listing.split('\0')) {
    const tab = line.indexOf('\t');
    if (tab === -1) {
      continue;
    }
    const stage = Number(line.slice(0, tab).split(' ')[2]);
    const path = line.slice(tab + 1);
    const set = byPath.get(path) ?? new Set<number>();
    set.add(stage);
    byPath.set(path, set);
  }
  return byPath;
}

function countHunks(content: string): number {
  return content.split('\n').filter((line) => line.startsWith('<<<<<<< '))
    .length;
}

async function sideCommits(
  cwd: string,
  range: string,
  path: string,
  options: RunOptions,
): Promise<Array<string>> {
  const run = await runGit(
    cwd,
    ['log', '--format=%h %s', range, '--', path],
    options,
  );
  return run.ok ? run.stdout.split('\n').filter((line) => line !== '') : [];
}

export async function conflictReport(
  cwd: string,
  options: RunOptions = {},
): Promise<ConflictReport> {
  const op = await operation(cwd, options);
  const rebasing = op === 'rebase';
  const theirsRef = rebasing ? 'REBASE_HEAD' : 'MERGE_HEAD';
  const listing = await runGit(cwd, ['ls-files', '-u', '-z'], options);
  const byPath = groupStages(listing.stdout);
  const theirs = await runGit(
    cwd,
    ['rev-parse', '--verify', '--quiet', theirsRef],
    options,
  );
  const top = await runGit(cwd, ['rev-parse', '--show-toplevel'], options);
  const base = theirs.ok
    ? await runGit(cwd, ['merge-base', 'HEAD', theirsRef], options)
    : undefined;
  const baseOid = base?.ok === true ? base.stdout.trim() : undefined;
  const files: Array<FileConflict> = [];
  for (const [path, stages] of byPath) {
    const content = top.ok ? safeRead(join(top.stdout.trim(), path)) : '';
    files.push({
      path,
      kind: kindOf(stages),
      hunks: countHunks(content),
      oursCommits:
        baseOid === undefined
          ? []
          : await sideCommits(cwd, `${baseOid}..HEAD`, path, options),
      theirsCommits:
        baseOid === undefined
          ? []
          : await sideCommits(cwd, `${baseOid}..${theirsRef}`, path, options),
    });
  }
  return {
    operation: op,
    base: baseOid,
    ours: 'HEAD',
    theirs: theirs.ok ? theirsRef : '(none)',
    files,
  };
}

function safeRead(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}
