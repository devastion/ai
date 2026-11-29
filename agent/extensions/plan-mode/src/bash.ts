import { tokenize, UNPARSABLE } from '@devastion/pi-lib';
import type { Operator, SimpleCommand, Word } from '@devastion/pi-lib';

import { ANY_ARGS, RULES } from './bash-rules.ts';

/*
 * A read-only allowlist for the `bash` tool in plan mode. It is a guardrail against a model that
 * drifts into changing things, not a sandbox: it reads the command with `tokenize`, fails closed on
 * anything that function cannot follow, and checks each simple command against a short list. Words
 * are checked after quote removal, so `'-delete'` is `-delete`.
 */

export type Prefixes = ReadonlyArray<readonly string[]>;

const ENV_ALLOWED = /^(?:LANG|LC_[A-Z_]+|TZ|NO_COLOR|FORCE_COLOR|COLUMNS|TERM)$/u;
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/u;
const DIGITS = /^\d+$/u;

function redirectOk(operator: Operator): boolean {
  const { op, target } = operator;
  if (op === '&') {
    return false;
  }
  if (target === undefined || target.dynamic) {
    return false;
  }
  if (op.endsWith('<')) {
    return true;
  }
  if (
    (op.endsWith('<&') || op.endsWith('>&')) &&
    (DIGITS.test(target.text) || target.text === '-')
  ) {
    return true;
  }
  return op !== '<>' && target.text === '/dev/null';
}

/** The words after leading `NAME=value` assignments, or undefined when one is not allowed. */
function withoutAssignments(words: readonly Word[]): readonly Word[] | undefined {
  const first = words.findIndex((word) => !ASSIGNMENT.test(word.text));
  const end = first === -1 ? words.length : first;
  const lead = words.slice(0, end);
  if (lead.some((word) => word.dynamic || !ENV_ALLOWED.test(word.text.split('=', 1).join('')))) {
    return undefined;
  }
  return words.slice(end);
}

function matchesPrefix(words: readonly Word[], prefix: readonly string[]): boolean {
  return (
    words.length >= prefix.length &&
    prefix.every((text, index) => {
      const word = words[index];
      return word?.text === text && !word.dynamic;
    })
  );
}

function commandOk(words: readonly Word[], extra: Prefixes): boolean {
  const [head, ...rest] = words;
  if (head === undefined || head.dynamic || head.text.includes('/')) {
    return false;
  }
  const args = rest.map((word) => word.text);
  const rule = RULES[head.text];
  if (rule !== undefined && !rest.some((word) => word.dynamic) && rule(args)) {
    return true;
  }
  if (ANY_ARGS.has(head.text)) {
    return true;
  }
  return extra.some(
    (prefix) => matchesPrefix(words, prefix) && !words.some((word) => word.dynamic),
  );
}

function simpleOk(simple: SimpleCommand, extra: Prefixes): boolean {
  if (!simple.ops.every((operator) => redirectOk(operator))) {
    return false;
  }
  const words = withoutAssignments(simple.words);
  return words !== undefined && words.length > 0 && commandOk(words, extra);
}

/**
 * True when every command in `command` is on the read-only list: no file redirects (except to
 * `/dev/null`), no substitutions, no background jobs, and arguments that cannot change anything.
 * `extra` adds prefixes (word lists) the user chose to allow.
 */
export function isPlanSafe(command: string, extra: Prefixes = []): boolean {
  const parsed = tokenize(command);
  if (parsed === UNPARSABLE || parsed.length === 0) {
    return false;
  }
  return parsed.every((simple) => simpleOk(simple, extra));
}
