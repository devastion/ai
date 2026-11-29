import { Text } from '@earendil-works/pi-tui';
import { Type } from 'typebox';

import type { Env } from './env.ts';
import { fullJson, summaryLines } from './render.ts';
import type { SchemaEntry } from './schemas.ts';
import { TOOL_NAME } from './state.ts';
import { validateValue } from './validate.ts';

type Details = { schema: string; value?: unknown; errors?: string[] };

type ToolOutcome = {
  content: Array<{ type: 'text'; text: string }>;
  details: Details;
  terminate?: boolean;
  isError?: boolean;
};

function describeTool(entry: SchemaEntry | undefined): string {
  const base =
    'Return the final result in the required structure. Call this exactly once, as your last action, when the task is complete.';
  return entry?.description === undefined ? base : `${base} ${entry.description}`;
}

function textOf(text: string): ToolOutcome['content'] {
  return [{ type: 'text', text }];
}

/** Records the first valid result of the run; every later call leaves it unchanged. */
function execute(env: Env, params: unknown): ToolOutcome {
  const { run } = env.session;
  const selected = run.entry;
  if (selected === undefined) {
    // Active between runs (selection turns it on), so a custom-message run can reach it.
    return {
      content: textOf('No structured result is needed for this run.'),
      details: { schema: '' },
    };
  }
  if (run.result !== undefined) {
    return {
      content: textOf(
        'A result is already recorded for this run. Do not call structured_output again.',
      ),
      details: { schema: selected.name },
      terminate: true,
    };
  }
  const errors = validateValue(selected.schema, params);
  if (errors.length > 0) {
    return {
      content: textOf(`The result does not match the schema:\n${errors.join('\n')}`),
      details: { schema: selected.name, errors },
      isError: true,
    };
  }
  run.result = { value: params };
  return {
    content: textOf(fullJson(params)),
    details: { schema: selected.name, value: params },
    terminate: true,
  };
}

function isDetails(value: unknown): value is Details {
  return typeof value === 'object' && value !== null && 'schema' in value && 'value' in value;
}

/**
 * Registers the tool for `entry`. The first registration is inactive (`defaultActive: false`) and
 * `setActiveTools` turns it on; a re-registration keeps the active state, so callers set it after.
 */
export function registerTool(env: Env, entry?: SchemaEntry): void {
  env.pi.registerTool({
    name: TOOL_NAME,
    label: 'Structured Output',
    description: describeTool(entry),
    promptSnippet: 'structured_output: return the final result in the required structure',
    promptGuidelines: [
      'Call structured_output last and alone: make no other tool call in the same step.',
      'Write no reply after calling structured_output.',
      'Put everything the user needs into the structured_output fields; the user sees only that result.',
    ],
    // oxlint-disable-next-line new-cap -- TypeBox builders are capitalised functions
    parameters: entry === undefined ? Type.Object({}) : Type.Unsafe(entry.schema),
    defaultActive: false,
    execute: async (_id, params) => {
      await Promise.resolve();
      return execute(env, params);
    },
    renderResult: (result, options, theme) => {
      const { details } = result;
      if (!isDetails(details)) {
        const [first] = result.content;
        return new Text(first?.type === 'text' ? first.text : '', 0, 0);
      }
      const [title = '', ...rest] = summaryLines(details.schema, details.value);
      const lines = options.expanded ? [fullJson(details.value)] : rest;
      return new Text([theme.fg('toolTitle', theme.bold(title)), ...lines].join('\n'), 0, 0);
    },
  });
}
