#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { userPath } from '../../src/paths.ts';
import { openInBrowser } from '../../src/open.ts';
import { escapeHtml } from './generate-report.ts';
import { loadEvalSet, resolveSkillPath } from './run-eval.ts';
import { parseSkillMd } from './utils.ts';

const TEMPLATE = join(import.meta.dirname, '..', 'assets', 'eval_review.html');

export function renderEvalReview(
  evalSet: ReadonlyArray<{ query: string; should_trigger: boolean }>,
  skillName: string,
  description: string,
): string {
  const data = JSON.stringify(evalSet).replaceAll('</', String.raw`<\/`);
  return readFileSync(TEMPLATE, 'utf8')
    .replaceAll('__EVAL_DATA_PLACEHOLDER__', () => data)
    .replaceAll('__SKILL_NAME_PLACEHOLDER__', () => escapeHtml(skillName))
    .replaceAll('__SKILL_DESCRIPTION_PLACEHOLDER__', () =>
      escapeHtml(description),
    );
}

const USAGE = `usage: review-eval-set.ts --skill-path PATH [--eval-set FILE] [-o OUTPUT] [--no-open]

Fill assets/eval_review.html with a trigger eval set and open it. "Export Eval
Set" downloads eval_set.json without the split field: copy the queries back into
evals/triggers.json and give each its split.`;

function main(): void {
  const { values } = parseArgs(USAGE, {
    options: {
      'skill-path': { type: 'string' },
      'eval-set': { type: 'string' },
      output: { type: 'string', short: 'o' },
      'no-open': { type: 'boolean', default: false },
    },
  });
  if (!values['skill-path']) {
    throw new ScriptError(USAGE, 2);
  }
  const skillPath = resolveSkillPath(values['skill-path']);
  const evalSet = loadEvalSet(
    userPath(values['eval-set'] ?? join(skillPath, 'evals', 'triggers.json')),
  );
  const { name, description } = parseSkillMd(skillPath);
  const output = values.output
    ? userPath(values.output)
    : join(tmpdir(), `eval_review_${name}.html`);
  writeFileSync(
    output,
    renderEvalReview(
      evalSet.map(({ query, should_trigger }) => ({ query, should_trigger })),
      name,
      description,
    ),
  );
  process.stdout.write(`${output}\n`);
  if (!values['no-open']) {
    openInBrowser(output);
  }
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
