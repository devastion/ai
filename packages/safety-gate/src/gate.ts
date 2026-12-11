// The safety gate's decision for one tool call, without Pi: which rules match and the strictest action among them.
import { isAbsolute, relative as relativePath, resolve } from 'node:path';
import { matchesGlob } from './glob.ts';
import { BUILTIN_COMMAND_RULES, builtinPathRules, stricter } from './rules.ts';
import type {
  Access,
  Action,
  CommandRule,
  PathContext,
  PathRule,
  PathSubject,
} from './rules.ts';
import { analyze, commandName } from './shell.ts';
import type { SimpleCommand } from './shell.ts';
import type { SafetyGateOptions } from './config.ts';

export interface Match {
  ruleId: string;
  action: Action;
  reason: string;
  /** The command or path the rule matched, as the model wrote it. */
  subject: string;
}

export interface Decision {
  action: Action;
  matches: Array<Match>;
}

export interface GateContext extends PathContext {
  cwd: string;
}

/** Reads one field of a tool call's input: its value when it is a string, else undefined. */
export type ReadField = (field: string) => string | undefined;

export interface Rules {
  commands: Array<CommandRule>;
  paths: Array<PathRule>;
  tools: Record<string, Action>;
  /** Tool name → the input field holding a shell command. */
  commandTools: Record<string, string>;
}

/** The rules in force for `options`: built-ins minus disabled ones, with their actions replaced, plus custom rules. */
export function compileRules(
  options: SafetyGateOptions,
  ctx: PathContext,
): Rules {
  const disabled = new Set(options.disabledRules);
  const withAction = <R extends CommandRule | PathRule>(rule: R): R => ({
    ...rule,
    action: options.actions[rule.id] ?? rule.action,
  });
  const commands: Array<CommandRule> = BUILTIN_COMMAND_RULES.filter(
    (rule) => !disabled.has(rule.id),
  ).map(withAction);
  for (const custom of options.commandRules) {
    let pattern: RegExp;
    try {
      pattern = new RegExp(custom.pattern);
    } catch {
      // An invalid pattern restricts every command, so a typo never silently loosens the gate.
      pattern = /(?:)/;
    }
    commands.push({
      id: custom.id,
      action: custom.action,
      reason: custom.reason,
      matches: (cmd) => cmd.argv.length > 0 && pattern.test(cmd.argv.join(' ')),
    });
  }
  const paths: Array<PathRule> = builtinPathRules(ctx)
    .filter((rule) => !disabled.has(rule.id))
    .map(withAction);
  for (const custom of options.pathRules) {
    paths.push({
      id: custom.id,
      action: custom.action,
      access: custom.access,
      reason: custom.reason,
      matches: ({ absolute, relative }) =>
        matchesGlob(custom.glob, absolute, relative),
    });
  }
  return {
    commands,
    paths,
    tools: { ...options.tools },
    commandTools: { ...options.commandTools },
  };
}

function subjectOf(input: string, cwd: string): PathSubject {
  const cleaned = input.startsWith('@') ? input.slice(1) : input;
  const absolute = isAbsolute(cleaned)
    ? resolve(cleaned)
    : resolve(cwd, cleaned);
  return { absolute, relative: relativePath(cwd, absolute) || '.' };
}

function accessCovers(rule: Access, access: 'read' | 'write'): boolean {
  return rule === 'any' || rule === access;
}

function checkPath(
  rules: Rules,
  ctx: GateContext,
  path: string,
  access: 'read' | 'write',
  out: Array<Match>,
): void {
  if (path === '' || path.includes('$(…)')) {
    return;
  }
  const subject = subjectOf(path, ctx.cwd);
  for (const rule of rules.paths) {
    if (
      rule.action !== 'allow' &&
      accessCovers(rule.access, access) &&
      rule.matches(subject)
    ) {
      out.push({
        ruleId: rule.id,
        action: rule.action,
        reason: rule.reason,
        subject: path,
      });
    }
  }
}

// Commands whose operands they write (or delete); other commands' operands are treated as reads.
const WRITERS = new Set([
  'rm',
  'mv',
  'cp',
  'touch',
  'truncate',
  'ln',
  'tee',
  'install',
  'chmod',
  'chown',
  'rsync',
  'unlink',
]);

/** Operands of a command that look like paths: words that are not options, and values of --name=value options. */
function operands(cmd: SimpleCommand): Array<string> {
  const words: Array<string> = [];
  for (const arg of cmd.argv.slice(1)) {
    if (arg.startsWith('-')) {
      const eq = arg.indexOf('=');
      if (eq !== -1) {
        words.push(arg.slice(eq + 1));
      }
    } else {
      words.push(arg);
    }
  }
  return words;
}

function checkCommandLine(
  rules: Rules,
  ctx: GateContext,
  line: string,
  out: Array<Match>,
): void {
  for (const cmd of analyze(line)) {
    const text = [...cmd.assignments, ...cmd.argv].join(' ');
    for (const rule of rules.commands) {
      if (rule.action !== 'allow' && rule.matches(cmd)) {
        out.push({
          ruleId: rule.id,
          action: rule.action,
          reason: rule.reason,
          subject: text,
        });
      }
    }
    const writes = WRITERS.has(commandName(cmd.argv));
    for (const word of operands(cmd)) {
      checkPath(rules, ctx, word, writes ? 'write' : 'read', out);
    }
    for (const redirect of cmd.redirects) {
      checkPath(rules, ctx, redirect.target, redirect.access, out);
    }
  }
}

/** The decision for a call of `toolName` with `input`. Calls no rule restricts are allowed. */
export function evaluate(
  rules: Rules,
  ctx: GateContext,
  toolName: string,
  field: ReadField,
): Decision {
  const matches: Array<Match> = [];
  switch (toolName) {
    case 'bash':
    case 'powershell': {
      const command = field('command');
      if (command !== undefined) {
        checkCommandLine(rules, ctx, command, matches);
      }
      break;
    }
    case 'read':
      checkPath(rules, ctx, field('path') ?? '', 'read', matches);
      break;
    case 'grep': {
      checkPath(rules, ctx, field('path') ?? '', 'read', matches);
      const glob = field('glob');
      if (glob !== undefined && !/[*?[]/.test(glob)) {
        checkPath(rules, ctx, glob, 'read', matches);
      }
      break;
    }
    case 'write':
    case 'edit':
      checkPath(rules, ctx, field('path') ?? '', 'write', matches);
      break;
    default: {
      const name = rules.commandTools[toolName];
      const command = name === undefined ? undefined : field(name);
      if (command !== undefined) {
        checkCommandLine(rules, ctx, command, matches);
      }
      const action = rules.tools[toolName];
      if (action !== undefined && action !== 'allow') {
        matches.push({
          ruleId: `tools.${toolName}`,
          action,
          reason: 'is a tool the safety gate is configured to restrict',
          subject: toolName,
        });
      }
    }
  }
  const action = matches.reduce<Action>(
    (acc, match) => stricter(acc, match.action),
    'allow',
  );
  return { action, matches };
}
