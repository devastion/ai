import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import {
  autocomplete,
  cancel,
  confirm,
  isCancel,
  log,
  password,
  select,
  text,
} from '@clack/prompts';
import type { CANCEL_SYMBOL } from '@clack/prompts';
import { agentBin, agentModels } from '@devastion/evals/agent';
import { defaults, envModel, envProvider } from '@devastion/evals/config';
import { repositorySkills } from '@devastion/evals/fixtures';
import { recentReports } from '@devastion/evals/report';

type Choice = { value: string; label: string };

class Cancelled extends Error {}

function answer<T>(value: T | typeof CANCEL_SYMBOL): T {
  if (isCancel(value)) {
    throw new Cancelled();
  }
  return value;
}

function handleCancel(error: unknown): undefined {
  if (!(error instanceof Cancelled) && !isCancel(error)) {
    throw error;
  }
  cancel('Cancelled.');
  process.exitCode = 130;
  return undefined;
}

// The usual key variable for a provider. Providers that read a differently
// named variable are listed; the rest use <PROVIDER>_API_KEY.
const keyNames: Record<string, string> = {
  'amazon-bedrock': 'AWS_BEARER_TOKEN_BEDROCK',
  google: 'GEMINI_API_KEY',
};

function getKeyName(provider: string): string {
  return (
    keyNames[provider] ??
    `${provider.toUpperCase().replaceAll('-', '_')}_API_KEY`
  );
}

function hasValue(name: string): boolean {
  return Boolean(process.env[name]?.trim());
}

export async function chooseModel(): Promise<string | undefined> {
  try {
    const preset = envModel();
    if (preset) {
      return preset;
    }
    const models = await agentModels(agentBin());
    if (!models.length) {
      log.warn(
        'agent lists no models: no provider key is set. Enter one as provider/model.',
      );
      return answer(
        await text({
          message: 'Model',
          placeholder: 'anthropic/claude-sonnet-5-5',
          validate: (input) =>
            /^[\w.-]+\/\S+$/u.test(input?.trim() ?? '')
              ? undefined
              : 'Use provider/model',
        }),
      ).trim();
    }
    const providers = [
      ...new Set(models.map((item) => item.provider)),
    ].toSorted();
    let provider = envProvider();
    if (!provider || !providers.includes(provider)) {
      provider = answer(
        await autocomplete({
          message: 'Provider',
          options: providers.map((item) => ({ value: item, label: item })),
        }),
      );
    }
    const model = answer(
      await autocomplete({
        message: 'Model',
        options: models
          .filter((item) => item.provider === provider)
          .map(({ id }) => ({ value: id, label: id })),
      }),
    );
    return `${provider}/${model}`;
  } catch (error) {
    return handleCancel(error);
  }
}

const envFile = fileURLToPath(new URL('../../.env', import.meta.url));

function saveVariable(name: string, value: string): void {
  const current = existsSync(envFile) ? readFileSync(envFile, 'utf8') : '';
  const line = `${name}=${JSON.stringify(value)}`;
  const pattern = new RegExp(`^${name}=.*$`, 'm');
  const next = pattern.test(current)
    ? current.replace(pattern, () => line)
    : `${current}${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`;
  writeFileSync(envFile, next, { mode: 0o600 });
}

export async function ensureApiKey(identifier: string): Promise<boolean> {
  try {
    const provider = identifier.slice(0, identifier.indexOf('/'));
    const name = getKeyName(provider);
    if (
      hasValue(name) ||
      (await agentModels(agentBin())).some((item) => item.provider === provider)
    ) {
      return true;
    }
    log.warn(`${name} is not set.`);
    const value = answer(
      await password({
        message: `${provider} API key (${name})`,
        validate: (input) => (input?.trim() ? undefined : 'Enter a key'),
      }),
    ).trim();
    process.env[name] = value;
    const save = answer(
      await confirm({
        message: `Save ${name} to .env for later runs?`,
        initialValue: false,
      }),
    );
    if (save) {
      saveVariable(name, value);
      log.success(`Saved ${name} to .env`);
    }
    return true;
  } catch (error) {
    handleCancel(error);
    return false;
  }
}

async function ask(message: string, placeholder?: string): Promise<string> {
  return answer(await text({ message, placeholder })).trim();
}

async function choose(
  message: string,
  options: Array<Choice>,
): Promise<string> {
  return answer(await autocomplete({ message, options }));
}

/** Asks for an evaluation in a terminal; undefined when the user cancels. */
export async function interactiveArgs(
  options: Array<Choice>,
): Promise<Array<string> | undefined> {
  try {
    const command = answer(
      await select({ message: 'Skill evaluations', options }),
    );
    if (['report', 'compare', 'matrix'].includes(command)) {
      const reports = recentReports();
      if (!reports.length) {
        throw new Error('No saved reports in packages/evals/results');
      }
      const choices = reports.map(({ id, date }) => ({
        value: id,
        label: `${date.toLocaleString()}  ${id}`,
      }));
      if (command !== 'compare') {
        return [command, await choose('Recent runs', choices)];
      }
      if (choices.length < 2) {
        throw new Error('Comparison requires two saved runs');
      }
      const baseline = await choose('Baseline', choices);
      const candidate = await choose(
        'Candidate',
        choices.filter(({ value }) => value !== baseline),
      );
      return [command, baseline, candidate];
    }

    const skills = repositorySkills().map(({ name }) => ({
      value: name,
      label: name.replaceAll(/[\p{Cc}\p{Bidi_Control}]/gu, '�'),
    }));
    if (!skills.length) {
      throw new Error('No repository skills found');
    }
    if (command !== 'improve') {
      skills.push({ value: '--all', label: 'All skills' });
    }
    const target = await choose('Skill', skills);
    const model = await chooseModel();
    if (!model) {
      return undefined;
    }
    const args = [command, target, `--model=${model}`];
    if (command !== 'run') {
      const repetitions = await ask(
        `Repetitions per query (1–25, default ${defaults.repetitions})`,
        defaults.repetitions,
      );
      if (repetitions) {
        args.push(`--repetitions=${repetitions}`);
      }
    }
    if (command === 'improve') {
      const iterations = await ask(
        `Maximum iterations (1–10, default ${defaults.iterations})`,
        defaults.iterations,
      );
      const seed = await ask(
        `Split seed (default ${defaults.seed})`,
        defaults.seed,
      );
      if (iterations) {
        args.push(`--iterations=${iterations}`);
      }
      if (seed) {
        args.push(`--seed=${seed}`);
      }
    }
    return args;
  } catch (error) {
    return handleCancel(error);
  }
}

/** Asks before sending evaluation data; undefined when the user cancels. */
export async function confirmRun(): Promise<boolean | undefined> {
  const approved = await confirm({
    message: 'Send evaluation data to this provider? Usage may incur charges.',
    initialValue: false,
  });
  if (approved === true) {
    return true;
  }
  cancel('Cancelled.');
  return isCancel(approved) ? undefined : false;
}
