#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isJsonObject } from '@devastion/harness';
import {
  parseArgs,
  runMain,
  ScriptError,
} from '../../../../apps/agents/scripts/cli.ts';
import { userPath } from '../../src/paths.ts';
import { ask } from '../../src/ask.ts';
import { settings } from '../../src/settings.ts';
import type { QueryResult } from './generate-report.ts';
import { applyModelOptions, resolveSkillPath } from './run-eval.ts';
import type { EvalOutput } from './run-eval.ts';
import { parseSkillMd } from './utils.ts';

export interface Attempt {
  description: string;
  train_passed?: number | null;
  train_total?: number | null;
  test_passed?: number | null;
  test_total?: number | null;
  passed?: number;
  failed?: number;
  total?: number;
  results?: Array<QueryResult>;
  note?: string;
}

export interface Scored {
  results: Array<QueryResult>;
  summary: { passed: number; failed: number; total: number };
}

interface ImproveTranscript {
  iteration: number | null;
  prompt: string;
  response: string;
  parsed_description: string;
  char_count: number;
  over_limit: boolean;
  rewrite_prompt?: string;
  rewrite_response?: string;
  rewrite_description?: string;
  rewrite_char_count?: number;
  final_description?: string;
}

const DESCRIPTION_LIMIT = 1024;
const TIMEOUT_MS = 300_000;

async function callModel(prompt: string): Promise<string> {
  const answer = await ask(prompt, settings(), { timeoutMs: TIMEOUT_MS });
  if (answer.code !== 0) {
    throw new Error(
      `the agent exited ${answer.code}\nstderr: ${answer.stderr}`,
    );
  }
  return answer.text;
}

function parseDescription(text: string): string {
  const match = /<new_description>([\s\S]*?)<\/new_description>/.exec(text);
  return (match?.[1] ?? text).trim().replaceAll(/^"+|"+$/g, '');
}

export function improvementPrompt(options: {
  skillName: string;
  skillContent: string;
  currentDescription: string;
  evalResults: Scored;
  history: ReadonlyArray<Attempt>;
  testResults?: Scored | undefined;
}): string {
  const { evalResults, testResults } = options;
  const failedTriggers = evalResults.results.filter(
    (r) => r.should_trigger && !r.pass,
  );
  const falseTriggers = evalResults.results.filter(
    (r) => !r.should_trigger && !r.pass,
  );
  const trainScore = `${evalResults.summary.passed}/${evalResults.summary.total}`;
  const scoresSummary = testResults
    ? `Train: ${trainScore}, Test: ${testResults.summary.passed}/${testResults.summary.total}`
    : `Train: ${trainScore}`;

  let prompt = `You are optimizing a skill description for a Claude Code skill called "${options.skillName}". A "skill" is sort of like a prompt, but with progressive disclosure -- there's a title and description that Claude sees when deciding whether to use the skill, and then if it does use the skill, it reads the .md file which has lots more details and potentially links to other resources in the skill folder like helper files and scripts and additional documentation or examples.

The description appears in Claude's "available_skills" list. When a user sends a query, Claude decides whether to invoke the skill based solely on the title and on this description. Your goal is to write a description that triggers for relevant queries, and doesn't trigger for irrelevant ones.

Here's the current description:
<current_description>
"${options.currentDescription}"
</current_description>

Current scores (${scoresSummary}):
<scores_summary>
`;
  if (failedTriggers.length > 0) {
    prompt += "FAILED TO TRIGGER (should have triggered but didn't):\n";
    for (const r of failedTriggers) {
      prompt += `  - "${r.query}" (triggered ${r.triggers}/${r.runs} times)\n`;
    }
    prompt += '\n';
  }
  if (falseTriggers.length > 0) {
    prompt += "FALSE TRIGGERS (triggered but shouldn't have):\n";
    for (const r of falseTriggers) {
      prompt += `  - "${r.query}" (triggered ${r.triggers}/${r.runs} times)\n`;
    }
    prompt += '\n';
  }
  if (options.history.length > 0) {
    prompt +=
      'PREVIOUS ATTEMPTS (do NOT repeat these — try something structurally different):\n\n';
    for (const h of options.history) {
      const trainS = `${h.train_passed ?? h.passed ?? 0}/${h.train_total ?? h.total ?? 0}`;
      const testS =
        h.test_passed === undefined || h.test_passed === null
          ? undefined
          : `${h.test_passed}/${h.test_total ?? '?'}`;
      const scoreStr = `train=${trainS}${testS ? `, test=${testS}` : ''}`;
      prompt += `<attempt ${scoreStr}>\n`;
      prompt += `Description: "${h.description}"\n`;
      if (h.results) {
        prompt += 'Train results:\n';
        for (const r of h.results) {
          prompt += `  [${r.pass ? 'PASS' : 'FAIL'}] "${r.query.slice(0, 80)}" (triggered ${r.triggers}/${r.runs})\n`;
        }
      }
      if (h.note) {
        prompt += `Note: ${h.note}\n`;
      }
      prompt += '</attempt>\n\n';
    }
  }
  prompt += `</scores_summary>

Skill content (for context on what the skill does):
<skill_content>
${options.skillContent}
</skill_content>

Based on the failures, write a new and improved description that is more likely to trigger correctly. When I say "based on the failures", it's a bit of a tricky line to walk because we don't want to overfit to the specific cases you're seeing. So what I DON'T want you to do is produce an ever-expanding list of specific queries that this skill should or shouldn't trigger for. Instead, try to generalize from the failures to broader categories of user intent and situations where this skill would be useful or not useful. The reason for this is twofold:

1. Avoid overfitting
2. The list might get loooong and it's injected into ALL queries and there might be a lot of skills, so we don't want to blow too much space on any given description.

Concretely, your description should not be more than about 100-200 words, even if that comes at the cost of accuracy. There is a hard limit of 1024 characters — descriptions over that will be truncated, so stay comfortably under it.

Here are some tips that we've found to work well in writing these descriptions:
- The skill should be phrased in the imperative -- "Use this skill for" rather than "this skill does"
- The skill description should focus on the user's intent, what they are trying to achieve, vs. the implementation details of how the skill works.
- The description competes with other skills for Claude's attention — make it distinctive and immediately recognizable.
- If you're getting lots of failures after repeated attempts, change things up. Try different sentence structures or wordings.

I'd encourage you to be creative and mix up the style in different iterations since you'll have multiple opportunities to try different approaches and we'll just grab the highest-scoring one at the end. 

Please respond with only the new description text in <new_description> tags, nothing else.`;
  return prompt;
}

export async function improveDescription(options: {
  skillName: string;
  skillContent: string;
  currentDescription: string;
  evalResults: Scored;
  history: ReadonlyArray<Attempt>;
  testResults?: Scored;
  logDir?: string;
  iteration?: number;
}): Promise<string> {
  const prompt = improvementPrompt(options);
  const text = await callModel(prompt);
  let description = parseDescription(text);
  const transcript: ImproveTranscript = {
    iteration: options.iteration ?? null,
    prompt,
    response: text,
    parsed_description: description,
    char_count: description.length,
    over_limit: description.length > DESCRIPTION_LIMIT,
  };
  if (description.length > DESCRIPTION_LIMIT) {
    const shortenPrompt = `${prompt}\n\n---\n\nA previous attempt produced this description, which at ${description.length} characters is over the 1024-character hard limit:\n\n"${description}"\n\nRewrite it to be under 1024 characters while keeping the most important trigger words and intent coverage. Respond with only the new description in <new_description> tags.`;
    const shortenText = await callModel(shortenPrompt);
    const shortened = parseDescription(shortenText);
    transcript.rewrite_prompt = shortenPrompt;
    transcript.rewrite_response = shortenText;
    transcript.rewrite_description = shortened;
    transcript.rewrite_char_count = shortened.length;
    description = shortened;
  }
  transcript.final_description = description;
  if (options.logDir) {
    mkdirSync(options.logDir, { recursive: true });
    writeFileSync(
      join(
        options.logDir,
        `improve_iter_${options.iteration ?? 'unknown'}.json`,
      ),
      JSON.stringify(transcript, null, 2),
    );
  }
  return description;
}

function isEvalOutput(value: unknown): value is EvalOutput {
  return (
    isJsonObject(value) &&
    typeof value.description === 'string' &&
    Array.isArray(value.results) &&
    isJsonObject(value.summary)
  );
}

function isAttemptList(value: unknown): value is Array<Attempt> {
  return (
    Array.isArray(value) &&
    value.every(
      (item) => isJsonObject(item) && typeof item.description === 'string',
    )
  );
}

const USAGE = `usage: improve-description.ts --eval-results FILE --skill-path PATH
                              [--history FILE] [--provider NAME] [--model ID] [--verbose]

Improve a skill description based on eval results (from run-eval.ts).`;

async function main(): Promise<void> {
  const { values } = parseArgs(USAGE, {
    options: {
      'eval-results': { type: 'string' },
      'skill-path': { type: 'string' },
      history: { type: 'string' },
      provider: { type: 'string' },
      model: { type: 'string' },
      verbose: { type: 'boolean', default: false },
    },
  });
  if (!values['eval-results'] || !values['skill-path']) {
    throw new ScriptError(USAGE, 2);
  }
  applyModelOptions(values);
  const skillPath = resolveSkillPath(values['skill-path']);
  const evalResults: unknown = JSON.parse(
    readFileSync(userPath(values['eval-results']), 'utf8'),
  );
  if (!isEvalOutput(evalResults)) {
    throw new ScriptError(
      `${values['eval-results']} is not run-eval.ts output`,
    );
  }
  const history: unknown = values.history
    ? JSON.parse(readFileSync(userPath(values.history), 'utf8'))
    : [];
  if (!isAttemptList(history)) {
    throw new ScriptError(`${values.history} is not a list of attempts`);
  }
  const { name, content } = parseSkillMd(skillPath);
  const currentDescription = evalResults.description;
  if (values.verbose) {
    process.stderr.write(`Current: ${currentDescription}\n`);
    process.stderr.write(
      `Score: ${evalResults.summary.passed}/${evalResults.summary.total}\n`,
    );
  }
  const newDescription = await improveDescription({
    skillName: name,
    skillContent: content,
    currentDescription,
    evalResults,
    history,
  });
  if (values.verbose) {
    process.stderr.write(`Improved: ${newDescription}\n`);
  }
  const output = {
    description: newDescription,
    history: [
      ...history,
      {
        description: currentDescription,
        passed: evalResults.summary.passed,
        failed: evalResults.summary.failed,
        total: evalResults.summary.total,
        results: evalResults.results,
      },
    ],
  };
  process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
}

if (process.argv[1] === import.meta.filename) {
  runMain(main);
}
