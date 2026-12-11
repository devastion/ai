import { isAbsolute, relative as relativePath, resolve } from 'node:path';
import { couldMatchGlob, matchesGlob } from './glob.ts';
import {
  BUILTIN_COMMAND_RULES,
  BUILTIN_TOOL_RULES,
  builtinPathRules,
  stricter,
} from './rules.ts';
import type {
  Access,
  Action,
  CommandRule,
  PathContext,
  PathRule,
  PathSubject,
  ToolRule,
} from './rules.ts';
import { analyze, commandName } from './shell.ts';
import type { SimpleCommand } from './shell.ts';
import type { SafetyGateOptions } from './config.ts';

export interface Match {
  ruleId: string;
  action: Action;
  reason: string;
  subject: string;
}

export interface Decision {
  action: Action;
  matches: Array<Match>;
}

export interface GateContext extends PathContext {
  cwd: string;
}

type FieldValue = string | ReadonlyArray<string> | undefined;

export type ReadField = (field: string) => FieldValue;

export interface Rules {
  commands: Array<CommandRule>;
  paths: Array<PathRule>;
  toolRules: Array<ToolRule>;
  toolNameExclude: ReadonlySet<string>;
  tools: Record<string, Action>;
  commandTools: Record<string, string>;
  codeTools: SafetyGateOptions['codeTools'];
  pathTools: Record<string, Array<string>>;
}

function compilePattern(pattern: string): RegExp | undefined {
  try {
    return new RegExp(pattern);
  } catch {
    return undefined;
  }
}

export function invalidCommandRules(options: SafetyGateOptions): Array<string> {
  return options.commandRules
    .filter((rule) => compilePattern(rule.pattern) === undefined)
    .map((rule) => rule.id);
}

export function compileRules(
  options: SafetyGateOptions,
  ctx: PathContext,
): Rules {
  const disabled = new Set(options.disabledRules);
  const withAction = <R extends CommandRule | PathRule | ToolRule>(
    rule: R,
  ): R => ({
    ...rule,
    action: options.actions[rule.id] ?? rule.action,
  });
  const commands: Array<CommandRule> = BUILTIN_COMMAND_RULES.filter(
    (rule) => !disabled.has(rule.id),
  ).map(withAction);
  for (const custom of options.commandRules) {
    const pattern = compilePattern(custom.pattern) ?? /(?:)/;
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
      couldMatch: ({ absolute, relative }) =>
        couldMatchGlob(custom.glob, absolute, relative),
    });
  }
  return {
    commands,
    paths,
    toolRules: BUILTIN_TOOL_RULES.filter((rule) => !disabled.has(rule.id)).map(
      withAction,
    ),
    toolNameExclude: new Set(options.toolNameExclude),
    tools: { ...options.tools },
    commandTools: { ...options.commandTools },
    codeTools: { ...options.codeTools },
    pathTools: { ...options.pathTools },
  };
}

function text(value: FieldValue): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function texts(value: FieldValue): ReadonlyArray<string> {
  return typeof value === 'string' ? [value] : (value ?? []);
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
  glob = false,
): void {
  if (path === '' || path.includes('$(…)')) {
    return;
  }
  const subject = subjectOf(path, ctx.cwd);
  for (const rule of rules.paths) {
    if (
      rule.action !== 'allow' &&
      accessCovers(rule.access, access) &&
      (glob ? rule.couldMatch(subject) : rule.matches(subject))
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

function checkPathField(
  rules: Rules,
  ctx: GateContext,
  value: string | undefined,
  out: Array<Match>,
): void {
  const path = value ?? '';
  checkPath(rules, ctx, path, 'read', out, /[*?[]/.test(path));
}

function checkToolName(
  rules: Rules,
  toolName: string,
  out: Array<Match>,
): void {
  if (rules.toolNameExclude.has(toolName)) {
    return;
  }
  for (const rule of rules.toolRules) {
    if (rule.action !== 'allow' && rule.matches(toolName)) {
      out.push({
        ruleId: rule.id,
        action: rule.action,
        reason: rule.reason,
        subject: toolName,
      });
    }
  }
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
      const pattern = cmd.globs.get(word);
      checkPath(
        rules,
        ctx,
        pattern ?? word,
        writes ? 'write' : 'read',
        out,
        pattern !== undefined,
      );
    }
    for (const redirect of cmd.redirects) {
      checkPath(
        rules,
        ctx,
        redirect.pattern ?? redirect.target,
        redirect.access,
        out,
        redirect.pattern !== undefined,
      );
    }
  }
}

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
      const command = text(field('command'));
      if (command !== undefined) {
        checkCommandLine(rules, ctx, command, matches);
      }
      break;
    }
    case 'read':
      checkPath(rules, ctx, text(field('path')) ?? '', 'read', matches);
      break;
    case 'find':
      checkPathField(rules, ctx, text(field('path')), matches);
      break;
    case 'grep': {
      checkPathField(rules, ctx, text(field('path')), matches);
      const glob = text(field('glob'));
      if (glob !== undefined && !/[*?[]/.test(glob)) {
        checkPath(rules, ctx, glob, 'read', matches);
      }
      break;
    }
    case 'write':
    case 'edit':
      checkPath(rules, ctx, text(field('path')) ?? '', 'write', matches);
      break;
    default: {
      checkToolName(rules, toolName, matches);
      const name = rules.commandTools[toolName];
      if (name !== undefined) {
        for (const command of texts(field(name))) {
          checkCommandLine(rules, ctx, command, matches);
        }
      }
      const code = rules.codeTools[toolName];
      if (code !== undefined) {
        const source = text(field(code.code));
        const language = text(field(code.language)) ?? '';
        if (code.shell.includes(language)) {
          if (source !== undefined) {
            checkCommandLine(rules, ctx, source, matches);
          }
        } else {
          matches.push({
            ruleId: `codeTools.${toolName}`,
            action: 'ask',
            reason: 'runs code the safety gate cannot check',
            subject: `${toolName} ${language}`,
          });
        }
      }
      for (const pathField of rules.pathTools[toolName] ?? []) {
        checkPathField(rules, ctx, text(field(pathField)), matches);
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
