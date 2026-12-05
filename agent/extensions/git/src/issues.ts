import { requestSshStatus, subscribeSshStatus } from '@devastion/pi-lib';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import type { AutocompleteItem } from '@earendil-works/pi-tui';

import { runIssueProcess } from './issue-process.ts';

type Run = (command: string, args: string[], cwd: string, signal: AbortSignal) => Promise<string>;

const MAX_ISSUES = 50;
const MAX_TITLE_LENGTH = 1000;
const MAX_DISPLAY_LENGTH = 120;

function validName(name: string | undefined): name is string {
  return name !== undefined && name !== '.' && name !== '..';
}

export function repository(output: string): string | undefined {
  const lines = output.trim().split('\n');
  if (lines.length !== 1) {
    return undefined;
  }
  const match =
    /^remote\.[^\s]+\.url\s+(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)(?<owner>[A-Za-z0-9_.-]+)\/(?<repo>[A-Za-z0-9_.-]+?)(?:\.git)?\s*$/u.exec(
      lines[0] ?? '',
    );
  const owner = match?.groups?.['owner'];
  const repo = match?.groups?.['repo'];
  if (!validName(owner) || !validName(repo)) {
    return undefined;
  }
  return `${owner}/${repo}`;
}

function validNumber(number: unknown): number is number {
  return typeof number === 'number' && Number.isSafeInteger(number) && number > 0;
}

function matchesIssue(value: string, title: string, query: string): boolean {
  return (
    title !== '' &&
    (query === '' ||
      value.includes(query) ||
      title.toLowerCase().includes(query.slice(1).toLowerCase()))
  );
}

function issueItem(issue: unknown, query: string): AutocompleteItem[] {
  if (typeof issue !== 'object' || issue === null || !('number' in issue) || !('title' in issue)) {
    return [];
  }
  const { number, title } = issue;
  if (!validNumber(number) || typeof title !== 'string' || title.length > MAX_TITLE_LENGTH) {
    return [];
  }
  const value = `#${number}`;
  const clean = title
    .replaceAll(/[\p{Cc}\p{Cf}\p{Cs}]/gu, ' ')
    .replaceAll(/\s+/gu, ' ')
    .trim()
    .slice(0, MAX_DISPLAY_LENGTH);
  if (!matchesIssue(value, clean, query)) {
    return [];
  }
  return [{ value, label: value, description: clean }];
}

export function issueItems(output: string, query: string): AutocompleteItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed) || parsed.length > MAX_ISSUES) {
    return [];
  }
  return parsed.flatMap((issue: unknown) => issueItem(issue, query));
}

function exactIssue(output: string, query: string): AutocompleteItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output);
  } catch {
    return [];
  }
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('state' in parsed) ||
    parsed.state !== 'OPEN' ||
    !('number' in parsed) ||
    `#${String(parsed.number)}` !== query
  ) {
    return [];
  }
  return issueItem(parsed, query);
}

function invalidNumericQuery(query: string, numeric: boolean): boolean {
  const digits = query.slice(1);
  return numeric && (!validNumber(Number(digits)) || String(Number(digits)) !== digits);
}

function enabled(ctx: ExtensionContext, local: boolean, signal: AbortSignal): boolean {
  return (
    process.env['PI_GITHUB_ISSUE_COMPLETION'] === '1' &&
    ctx.mode === 'tui' &&
    ctx.hasUI &&
    local &&
    ctx.isProjectTrusted() &&
    !signal.aborted
  );
}

export function createIssues(pi: ExtensionAPI, execute: Run = runIssueProcess) {
  let generation = 0;
  let local = false;
  let unsubscribe: (() => void) | undefined;
  function invalidate(): void {
    generation += 1;
  }
  pi.on('session_start', () => {
    invalidate();
    local = false;
    unsubscribe?.();
    const unsubscribeRaw = pi.events.on('ssh/status/v1', () => {
      invalidate();
      local = false;
    });
    const unsubscribeStatus = subscribeSshStatus(pi.events, (status) => {
      local = !status.active;
    });
    unsubscribe = () => {
      unsubscribeRaw();
      unsubscribeStatus();
    };
    requestSshStatus(pi.events);
  });
  pi.on('session_shutdown', () => {
    invalidate();
    local = false;
    unsubscribe?.();
    unsubscribe = undefined;
  });
  return async (
    ctx: ExtensionContext,
    query: string,
    signal: AbortSignal,
  ): Promise<AutocompleteItem[]> => {
    if (!enabled(ctx, local, signal)) {
      return [];
    }
    const numeric = /^#[0-9]+$/u.test(query);
    if (invalidNumericQuery(query, numeric)) {
      return [];
    }
    const { cwd } = ctx;
    const current = generation;
    function valid(): boolean {
      return (
        current === generation &&
        local &&
        !signal.aborted &&
        ctx.cwd === cwd &&
        ctx.isProjectTrusted() &&
        process.env['PI_GITHUB_ISSUE_COMPLETION'] === '1'
      );
    }
    try {
      const remotes = await execute(
        'git',
        ['config', '--local', '--get-regexp', String.raw`^remote\..*\.url$`],
        cwd,
        signal,
      );
      if (!valid()) {
        return [];
      }
      const repo = repository(remotes);
      if (repo === undefined) {
        return [];
      }
      const output = await execute(
        'gh',
        numeric
          ? [
              'issue',
              'view',
              query.slice(1),
              '--repo',
              `github.com/${repo}`,
              '--json',
              'number,title,state',
            ]
          : [
              'issue',
              'list',
              '--repo',
              `github.com/${repo}`,
              '--state',
              'open',
              '--limit',
              '50',
              '--json',
              'number,title',
            ],
        cwd,
        signal,
      );
      if (!valid()) {
        return [];
      }
      return numeric ? exactIssue(output, query) : issueItems(output, query);
    } catch {
      return [];
    }
  };
}
