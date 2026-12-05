import type { CommitStyle } from './commit.ts';

const historyLimit = 30;
const conventionalSubject = /^[a-z]+(?:\([^()\s]+\))?!?: \S.*$/u;

export function isConventionalSubject(subject: string): boolean {
  return conventionalSubject.test(subject);
}

export function classifyCommitStyle(nonMergeSubjectsNewestFirst: readonly string[]): CommitStyle {
  const recent = nonMergeSubjectsNewestFirst.slice(0, historyLimit);
  const conventionalCount = recent.filter((subject) => isConventionalSubject(subject)).length;
  return conventionalCount > recent.length - conventionalCount ? 'conventional' : 'imperative';
}
