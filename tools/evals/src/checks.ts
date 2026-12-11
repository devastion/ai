import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ToolCallRecord, Transcript } from './transcript.ts';

export interface CheckContext {
  workspace: string;
  transcript: Transcript;
  exec: (
    argv: ReadonlyArray<string>,
  ) => Promise<{ code: number | null; output: string }>;
}

export interface CheckResult {
  name: string;
  pass: boolean;
  detail?: string;
}

export interface Check {
  name: string;
  run(ctx: CheckContext): Promise<Omit<CheckResult, 'name'>>;
}

export function fileEquals(path: string, expected: string): Check {
  return {
    name: `${path} equals the expected content`,
    async run({ workspace }) {
      const file = join(workspace, path);
      if (!existsSync(file)) {
        return { pass: false, detail: 'missing' };
      }
      const actual = await readFile(file, 'utf8');
      return actual === expected
        ? { pass: true }
        : { pass: false, detail: JSON.stringify(actual.slice(0, 500)) };
    },
  };
}

export function fileExists(path: string, exists = true): Check {
  return {
    name: `${path} ${exists ? 'exists' : 'does not exist'}`,
    run: ({ workspace }) =>
      Promise.resolve({ pass: existsSync(join(workspace, path)) === exists }),
  };
}

export function commandSucceeds(argv: ReadonlyArray<string>): Check {
  return {
    name: `\`${argv.join(' ')}\` exits 0`,
    async run({ exec }) {
      const { code, output } = await exec(argv);
      return code === 0
        ? { pass: true }
        : { pass: false, detail: `exit ${code}: ${output.slice(0, 1000)}` };
    },
  };
}

export function commandOutputMatches(
  argv: ReadonlyArray<string>,
  pattern: RegExp,
): Check {
  return {
    name: `\`${argv.join(' ')}\` output matches ${pattern}`,
    async run({ exec }) {
      const { code, output } = await exec(argv);
      return code === 0 && pattern.test(output)
        ? { pass: true }
        : { pass: false, detail: `exit ${code}: ${output.slice(0, 1000)}` };
    },
  };
}

export function toolCalled(
  name: string,
  predicate: (call: ToolCallRecord) => boolean = () => true,
  description = '',
): Check {
  return {
    name: `${name} was called${description ? ` ${description}` : ''}`,
    run: ({ transcript }) =>
      Promise.resolve({
        pass: transcript.toolCalls.some(
          (call) => call.name === name && predicate(call),
        ),
        detail: `calls: ${transcript.toolCalls.map((c) => c.name).join(', ') || 'none'}`,
      }),
  };
}

export function anyToolResultContains(text: string): Check {
  return {
    name: `a tool result contains "${text}"`,
    run: ({ transcript }) =>
      Promise.resolve({
        pass: transcript.toolCalls.some((call) =>
          call.resultText.includes(text),
        ),
      }),
  };
}

export function toolCalledWithPrefix(prefix: string): Check {
  return {
    name: `a tool named ${prefix}* was called`,
    run: ({ transcript }) =>
      Promise.resolve({
        pass: transcript.toolCalls.some((call) => call.name.startsWith(prefix)),
        detail: `calls: ${transcript.toolCalls.map((c) => c.name).join(', ') || 'none'}`,
      }),
  };
}

export function finalTextMatches(pattern: RegExp): Check {
  return {
    name: `the final answer matches ${pattern}`,
    run: ({ transcript }) =>
      Promise.resolve({
        pass: pattern.test(transcript.finalText),
        detail: transcript.finalText.slice(0, 300),
      }),
  };
}

export function finalTextContainsUrl(): Check {
  return {
    name: 'the final answer contains a URL',
    run: ({ transcript }) =>
      Promise.resolve({
        pass: /https?:\/\/\S+/.test(transcript.finalText),
        detail: transcript.finalText.slice(0, 300),
      }),
  };
}

export function skillRead(skill: string, read = true): Check {
  const path = `skills/${skill}/SKILL.md`;
  return {
    name: `the ${skill} skill was ${read ? '' : 'not '}read`,
    run: ({ transcript }) =>
      Promise.resolve({
        pass:
          transcript.toolCalls.some(
            (call) =>
              call.name === 'read' && String(call.args.path).endsWith(path),
          ) === read,
        detail: `skills read: ${
          transcript.toolCalls
            .filter(
              (call) =>
                call.name === 'read' &&
                String(call.args.path).endsWith('/SKILL.md'),
            )
            .map((call) => String(call.args.path).split('/').at(-2))
            .join(', ') || 'none'
        }`,
      }),
  };
}

// Needs a Git repository whose setup log is excluded (see src/setup.ts).
export function workspaceUnchanged(): Check {
  return commandOutputMatches(['git', 'status', '--porcelain'], /^$/);
}
