import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arr, isJsonObject, str } from '@devastion/harness';
import type { Json, JsonObject } from '@devastion/harness';
import {
  anyToolResultContains,
  commandOutputMatches,
  commandSucceeds,
  fileEquals,
  fileExists,
  finalTextContainsUrl,
  finalTextMatches,
  skillRead,
  toolCalled,
  toolCalledWithPrefix,
  workspaceUnchanged,
} from './checks.ts';
import type { Check } from './checks.ts';

export type CheckSpec =
  | { type: 'fileEquals'; path: string; expected: string }
  | { type: 'fileExists'; path: string; exists: boolean }
  | { type: 'command'; argv: Array<string> }
  | {
      type: 'commandOutputMatches';
      argv: Array<string>;
      pattern: string;
      flags: string;
    }
  | { type: 'toolCalled'; name: string }
  | { type: 'anyToolResultContains'; text: string }
  | { type: 'toolCalledWithPrefix'; prefix: string }
  | { type: 'finalTextMatches'; pattern: string; flags: string }
  | { type: 'finalTextContainsUrl' }
  | { type: 'skillRead'; skill: string; read: boolean }
  | { type: 'workspaceUnchanged' };

export interface SkillCase {
  id: number;
  prompt: string;
  expectedOutput: string;
  files: Array<string>;
  fixture?: string;
  git: boolean;
  setup: Array<string>;
  checks: Array<CheckSpec>;
  assertions: Array<string>;
}

interface TriggerQuery {
  query: string;
  shouldTrigger: boolean;
  split: 'train' | 'validation';
}

export interface SkillEvals {
  skill: string;
  dir: string;
  cases: Array<SkillCase>;
  triggers: Array<TriggerQuery>;
}

export interface PromptEvals {
  template: string;
  dir: string;
  file: string;
  cases: Array<SkillCase>;
}

export const EVALS_DIRNAME = 'evals';
const CASES_FILE = 'evals.json';
const TRIGGERS_FILE = 'triggers.json';
export const FILES_DIRNAME = 'files';
const SHARED_FIXTURES = join(import.meta.dirname, '..', 'fixtures');
const SPLITS = ['train', 'validation'] as const;

export function toCheck(spec: CheckSpec): Check {
  switch (spec.type) {
    case 'fileEquals': {
      return fileEquals(spec.path, spec.expected);
    }
    case 'fileExists': {
      return fileExists(spec.path, spec.exists);
    }
    case 'command': {
      return commandSucceeds(spec.argv);
    }
    case 'commandOutputMatches': {
      return commandOutputMatches(
        spec.argv,
        new RegExp(spec.pattern, spec.flags),
      );
    }
    case 'toolCalled': {
      return toolCalled(spec.name);
    }
    case 'anyToolResultContains': {
      return anyToolResultContains(spec.text);
    }
    case 'toolCalledWithPrefix': {
      return toolCalledWithPrefix(spec.prefix);
    }
    case 'finalTextMatches': {
      return finalTextMatches(new RegExp(spec.pattern, spec.flags));
    }
    case 'finalTextContainsUrl': {
      return finalTextContainsUrl();
    }
    case 'skillRead': {
      return skillRead(spec.skill, spec.read);
    }
    case 'workspaceUnchanged': {
      return workspaceUnchanged();
    }
  }
}

export function resolveFixture(
  skillDir: string,
  fixture: string,
): string | undefined {
  return [
    join(skillDir, EVALS_DIRNAME, FILES_DIRNAME, fixture),
    join(SHARED_FIXTURES, fixture),
  ].find((candidate) => existsSync(candidate));
}

interface Problems {
  list: Array<string>;
  add: (field: string, message: string) => void;
}

function createProblems(file: string): Problems {
  const list: Array<string> = [];
  return {
    list,
    add(field, message) {
      list.push(`${file}: ${field}: ${message}`);
    },
  };
}

interface Pattern {
  pattern: string;
  flags: string;
}

function isJson(value: unknown): value is Json {
  return (
    value === null ||
    ['string', 'number', 'boolean'].includes(typeof value) ||
    (Array.isArray(value) && value.every((item) => isJson(item))) ||
    (isJsonObject(value) && Object.values(value).every((item) => isJson(item)))
  );
}

const text = (
  problems: Problems,
  field: string,
  value: Json | undefined,
): string => {
  const result = str(value);
  if (result === undefined || result.trim() === '') {
    problems.add(field, 'must be a non-empty string');
    return '';
  }
  return result;
};

const strings = (
  problems: Problems,
  field: string,
  value: Json | undefined,
): Array<string> => {
  if (value !== undefined && !Array.isArray(value)) {
    problems.add(field, 'must be an array of strings');
    return [];
  }
  return arr(value).flatMap((item, index) => {
    if (typeof item === 'string' && item !== '') {
      return [item];
    }
    problems.add(`${field}[${index}]`, 'must be a non-empty string');
    return [];
  });
};

const argvOf = (
  problems: Problems,
  field: string,
  value: Json | undefined,
): Array<string> => {
  const argv = strings(problems, field, value);
  if (argv.length === 0) {
    problems.add(field, 'must hold at least one argument');
  }
  return argv;
};

function flagsOf(
  problems: Problems,
  field: string,
  object: JsonObject,
): string {
  const flags = object.flags === undefined ? '' : str(object.flags);
  if (flags === undefined) {
    problems.add(`${field}.flags`, 'must be a string');
    return '';
  }
  return flags;
}

function patternOf(
  problems: Problems,
  field: string,
  object: JsonObject,
): Pattern {
  const pattern = text(problems, `${field}.pattern`, object.pattern);
  const flags = flagsOf(problems, field, object);
  try {
    new RegExp(pattern, flags);
  } catch (error) {
    problems.add(
      `${field}.pattern`,
      error instanceof Error ? error.message : 'is not a regular expression',
    );
  }
  return { pattern, flags };
}

const booleanOf = (
  problems: Problems,
  field: string,
  value: Json | undefined,
  fallback: boolean,
): boolean => {
  if (value === undefined) {
    return fallback;
  }
  if (typeof value !== 'boolean') {
    problems.add(field, 'must be a boolean');
    return fallback;
  }
  return value;
};

function parseCheck(
  problems: Problems,
  field: string,
  value: Json,
): CheckSpec | undefined {
  if (!isJsonObject(value)) {
    problems.add(field, 'must be an object');
    return undefined;
  }
  const type = str(value.type);
  switch (type) {
    case 'fileEquals': {
      return {
        type,
        path: text(problems, `${field}.path`, value.path),
        expected: str(value.expected) ?? '',
      };
    }
    case 'fileExists': {
      return {
        type,
        path: text(problems, `${field}.path`, value.path),
        exists: booleanOf(problems, `${field}.exists`, value.exists, true),
      };
    }
    case 'command': {
      return { type, argv: argvOf(problems, `${field}.argv`, value.argv) };
    }
    case 'commandOutputMatches': {
      return {
        type,
        argv: argvOf(problems, `${field}.argv`, value.argv),
        ...patternOf(problems, field, value),
      };
    }
    case 'toolCalled': {
      return { type, name: text(problems, `${field}.name`, value.name) };
    }
    case 'anyToolResultContains': {
      return { type, text: text(problems, `${field}.text`, value.text) };
    }
    case 'toolCalledWithPrefix': {
      return { type, prefix: text(problems, `${field}.prefix`, value.prefix) };
    }
    case 'finalTextMatches': {
      return { type, ...patternOf(problems, field, value) };
    }
    case 'finalTextContainsUrl':
    case 'workspaceUnchanged': {
      return { type };
    }
    case 'skillRead': {
      return {
        type,
        skill: text(problems, `${field}.skill`, value.skill),
        read: booleanOf(problems, `${field}.read`, value.read, true),
      };
    }
    default: {
      problems.add(
        `${field}.type`,
        `unknown check type ${JSON.stringify(type)}`,
      );
      return undefined;
    }
  }
}

function parseCase(
  problems: Problems,
  skillDir: string,
  field: string,
  value: Json,
): SkillCase | undefined {
  if (!isJsonObject(value)) {
    problems.add(field, 'must be an object');
    return undefined;
  }
  const id =
    typeof value.id === 'number' && Number.isInteger(value.id)
      ? value.id
      : undefined;
  if (id === undefined) {
    problems.add(`${field}.id`, 'must be an integer');
  }
  const files = strings(problems, `${field}.files`, value.files);
  for (const file of files) {
    if (!existsSync(join(skillDir, EVALS_DIRNAME, FILES_DIRNAME, file))) {
      problems.add(
        `${field}.files`,
        `${file} is not in ${EVALS_DIRNAME}/${FILES_DIRNAME}/`,
      );
    }
  }
  const fixture =
    value.fixture === undefined
      ? undefined
      : text(problems, `${field}.fixture`, value.fixture);
  if (fixture && !resolveFixture(skillDir, fixture)) {
    problems.add(
      `${field}.fixture`,
      `${fixture} is in neither ${EVALS_DIRNAME}/${FILES_DIRNAME}/ nor tools/evals/fixtures/`,
    );
  }
  const parsedChecks = arr(value.checks).flatMap((item, index) => {
    const spec = parseCheck(problems, `${field}.checks[${index}]`, item);
    return spec ? [spec] : [];
  });
  if (value.checks !== undefined && !Array.isArray(value.checks)) {
    problems.add(`${field}.checks`, 'must be an array');
  }
  const assertions = strings(problems, `${field}.assertions`, value.assertions);
  if (parsedChecks.length + assertions.length === 0) {
    problems.add(field, 'needs at least one check or assertion');
  }
  return {
    id: id ?? -1,
    prompt: text(problems, `${field}.prompt`, value.prompt),
    expectedOutput: text(
      problems,
      `${field}.expected_output`,
      value.expected_output,
    ),
    files,
    ...(fixture && { fixture }),
    git: booleanOf(problems, `${field}.git`, value.git, false),
    setup: strings(problems, `${field}.setup`, value.setup),
    checks: parsedChecks,
    assertions,
  };
}

function readJson(problems: Problems, file: string): Json | undefined {
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'));
    return isJson(value) ? value : undefined;
  } catch (error) {
    problems.add(
      'file',
      error instanceof Error ? error.message : 'is not valid JSON',
    );
    return undefined;
  }
}

function loadCases(
  skill: string,
  skillDir: string,
  file: string,
  errors: Array<string>,
): Array<SkillCase> {
  const problems = createProblems(file);
  const json = readJson(problems, file);
  const cases: Array<SkillCase> = [];
  if (json !== undefined) {
    if (!isJsonObject(json)) {
      problems.add('file', 'must be an object');
    } else {
      if (json.skill_name !== skill) {
        problems.add(
          'skill_name',
          `must equal the directory name ${JSON.stringify(skill)}`,
        );
      }
      if (!Array.isArray(json.evals) || json.evals.length === 0) {
        problems.add('evals', 'must be a non-empty array');
      }
      for (const [index, item] of arr(json.evals).entries()) {
        const parsed = parseCase(problems, skillDir, `evals[${index}]`, item);
        if (parsed) {
          cases.push(parsed);
        }
      }
      const seen = new Set<number>();
      for (const { id } of cases) {
        if (seen.has(id)) {
          problems.add('evals', `id ${id} is used twice`);
        }
        seen.add(id);
      }
    }
  }
  errors.push(...problems.list);
  return cases;
}

function loadTriggers(
  file: string,
  errors: Array<string>,
): Array<TriggerQuery> {
  const problems = createProblems(file);
  const json = readJson(problems, file);
  const queries: Array<TriggerQuery> = [];
  if (json !== undefined) {
    if (!Array.isArray(json) || json.length === 0) {
      problems.add('file', 'must be a non-empty array');
    }
    for (const [index, item] of arr(json).entries()) {
      const field = `[${index}]`;
      if (!isJsonObject(item)) {
        problems.add(field, 'must be an object');
        continue;
      }
      const split = SPLITS.find((candidate) => candidate === item.split);
      if (!split) {
        problems.add(`${field}.split`, 'must be "train" or "validation"');
      }
      if (typeof item.should_trigger !== 'boolean') {
        problems.add(`${field}.should_trigger`, 'must be a boolean');
      }
      queries.push({
        query: text(problems, `${field}.query`, item.query),
        shouldTrigger: item.should_trigger === true,
        split: split ?? 'train',
      });
    }
    for (const split of SPLITS) {
      for (const shouldTrigger of [true, false]) {
        if (
          !queries.some(
            (q) => q.split === split && q.shouldTrigger === shouldTrigger,
          )
        ) {
          problems.add(
            'file',
            `the ${split} split has no ${shouldTrigger ? 'positive' : 'negative'} query`,
          );
        }
      }
    }
  }
  errors.push(...problems.list);
  return queries;
}

export function loadSkillEvals(root: string): Array<SkillEvals> {
  const errors: Array<string> = [];
  const loaded: Array<SkillEvals> = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const dir = join(root, entry.name);
    const casesFile = join(dir, EVALS_DIRNAME, CASES_FILE);
    const triggersFile = join(dir, EVALS_DIRNAME, TRIGGERS_FILE);
    if (
      !entry.isDirectory() ||
      !(existsSync(casesFile) || existsSync(triggersFile))
    ) {
      continue;
    }
    loaded.push({
      skill: entry.name,
      dir,
      cases: existsSync(casesFile)
        ? loadCases(entry.name, dir, casesFile, errors)
        : [],
      triggers: existsSync(triggersFile)
        ? loadTriggers(triggersFile, errors)
        : [],
    });
  }
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }
  return loaded;
}

function loadPromptCases(
  template: string,
  promptsDir: string,
  file: string,
  errors: Array<string>,
): Array<SkillCase> {
  const problems = createProblems(file);
  const json = readJson(problems, file);
  const cases: Array<SkillCase> = [];
  if (json !== undefined) {
    if (!isJsonObject(json)) {
      problems.add('file', 'must be an object');
    } else {
      if (json.template !== template) {
        problems.add(
          'template',
          `must equal the file name ${JSON.stringify(template)}`,
        );
      }
      if (!existsSync(join(promptsDir, `${template}.md`))) {
        problems.add('template', `prompts/${template}.md does not exist`);
      }
      if (!Array.isArray(json.evals) || json.evals.length === 0) {
        problems.add('evals', 'must be a non-empty array');
      }
      for (const [index, item] of arr(json.evals).entries()) {
        const field = `evals[${index}]`;
        const parsed = parseCase(problems, promptsDir, field, item);
        if (!parsed) {
          continue;
        }
        const command = `/${template}`;
        if (
          !parsed.prompt.startsWith(command) ||
          !/^(?:\s|$)/.test(parsed.prompt.slice(command.length))
        ) {
          problems.add(`${field}.prompt`, `must start with /${template}`);
        }
        cases.push(parsed);
      }
      const seen = new Set<number>();
      for (const { id } of cases) {
        if (seen.has(id)) {
          problems.add('evals', `id ${id} is used twice`);
        }
        seen.add(id);
      }
    }
  }
  errors.push(...problems.list);
  return cases;
}

export function loadPromptEvals(promptsDir: string): Array<PromptEvals> {
  const dir = join(promptsDir, EVALS_DIRNAME);
  if (!existsSync(dir)) {
    return [];
  }
  const errors: Array<string> = [];
  const loaded = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .map((entry) => {
      const template = entry.name.slice(0, -'.json'.length);
      const file = join(dir, entry.name);
      return {
        template,
        dir: promptsDir,
        file,
        cases: loadPromptCases(template, promptsDir, file, errors),
      };
    });
  if (errors.length > 0) {
    throw new Error(errors.join('\n'));
  }
  return loaded;
}

export function hashEvals(skillDir: string): string {
  const file = join(skillDir, EVALS_DIRNAME, CASES_FILE);
  return createHash('sha256')
    .update(existsSync(file) ? readFileSync(file) : '')
    .digest('hex')
    .slice(0, 12);
}

function skillFiles(dir: string, prefix = ''): Array<string> {
  return readdirSync(join(dir, prefix), { withFileTypes: true })
    .toSorted((a, b) => a.name.localeCompare(b.name))
    .flatMap((entry) => {
      const path = join(prefix, entry.name);
      if (prefix === '' && entry.name === EVALS_DIRNAME) {
        return [];
      }
      return entry.isDirectory() ? skillFiles(dir, path) : [path];
    });
}

export function hashSkill(skillDir: string): string {
  const hash = createHash('sha256');
  for (const path of skillFiles(skillDir)) {
    hash.update(path).update(readFileSync(join(skillDir, path)));
  }
  return hash.digest('hex').slice(0, 12);
}
