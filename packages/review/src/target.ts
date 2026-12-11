export type Target =
  | { kind: 'uncommitted' }
  | { kind: 'branch'; base: string }
  | { kind: 'commit'; sha: string }
  | { kind: 'pr'; number: number };

export type Kind = Target['kind'];

export interface Facts {
  mergeBase?: string | undefined;
  title?: string | undefined;
  head?: string | undefined;
  base?: string | undefined;
}

export interface RepoState {
  dirty: boolean;
  branch: string | null;
  defaultBranch: string;
}

export type ParsedArgs =
  | { target?: Target | undefined; extra?: string | undefined }
  | { error: string };

const USAGE =
  'Usage: /review [uncommitted | branch <name> | commit <sha> | pr <number or URL>] [--extra "<text>"]';
const EXTRA = /(?:^|\s)--extra(?:=|\s+)(?:"([^"]*)"|'([^']*)'|(\S+))/;
const TOKEN = /(?:[^\s"']+|"[^"]*"|'[^']*')+/g;
const QUOTED = /"([^"]*)"|'([^']*)'/g;
const PR_REFERENCE = /^(?:https?:\/\/\S+?\/pull\/)?(\d+)(?:[/?#]\S*)?$/;

function tokenize(text: string): Array<string> {
  return Array.from(text.matchAll(TOKEN), ([token]) =>
    token.replaceAll(QUOTED, (_match, double?: string, single?: string) => {
      return double ?? single ?? '';
    }),
  );
}

export function parsePrNumber(text: string): number | undefined {
  const digits = PR_REFERENCE.exec(text)?.[1];
  return digits === undefined ? undefined : Number(digits);
}

function targetOf(words: ReadonlyArray<string>): Target | undefined {
  const [kind, operand, ...more] = words;
  if (more.length > 0) {
    return undefined;
  }
  switch (kind) {
    case 'uncommitted':
      return operand === undefined ? { kind: 'uncommitted' } : undefined;
    case 'branch':
      return operand === undefined
        ? undefined
        : { kind: 'branch', base: operand };
    case 'commit':
      return operand === undefined
        ? undefined
        : { kind: 'commit', sha: operand };
    case 'pr': {
      const number = operand === undefined ? undefined : parsePrNumber(operand);
      return number === undefined ? undefined : { kind: 'pr', number };
    }
    default:
      return undefined;
  }
}

export function parseArgs(args: string): ParsedArgs {
  const extraMatch = EXTRA.exec(args);
  const extra = extraMatch?.[1] ?? extraMatch?.[2] ?? extraMatch?.[3];
  const words = tokenize(extraMatch ? args.replace(extraMatch[0], ' ') : args);
  const withExtra = extra === undefined ? {} : { extra };
  if (words.length === 0) {
    return withExtra;
  }
  const target = targetOf(words);
  return target === undefined ? { error: USAGE } : { target, ...withExtra };
}

export function defaultKind(state: RepoState): Kind {
  if (state.dirty) {
    return 'uncommitted';
  }
  if (state.branch !== null && state.branch !== state.defaultBranch) {
    return 'branch';
  }
  return 'commit';
}

function need(value: string | undefined, fact: string): string {
  if (value === undefined) {
    throw new Error(`The review sentence needs the ${fact}`);
  }
  return value;
}

export function targetSentence(target: Target, facts: Facts): string {
  switch (target.kind) {
    case 'uncommitted':
      return 'Review the uncommitted changes (staged, unstaged and untracked) against HEAD: git diff HEAD, plus git status for untracked files.';
    case 'branch': {
      const mergeBase = need(facts.mergeBase, 'merge base');
      return `Review this branch against ${target.base} from merge base ${mergeBase}: git diff ${mergeBase}.`;
    }
    case 'commit': {
      const title = need(facts.title, 'commit title');
      return `Review commit ${target.sha} (${title}): git show ${target.sha}.`;
    }
    case 'pr': {
      const title = need(facts.title, 'pull request title');
      const head = need(facts.head, 'pull request head');
      const base = need(facts.base, 'pull request base');
      const mergeBase = need(facts.mergeBase, 'merge base');
      return `Review pull request #${target.number} "${title}", checked out as ${head}, against ${base} from merge base ${mergeBase}: git diff ${mergeBase}.`;
    }
  }
}
