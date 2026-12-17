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
import { defaults, envModel, envProvider } from '@devastion/evals/config';
import { repositorySkills } from '@devastion/evals/fixtures';
import { recentReports } from '@devastion/evals/report';
import type { Provider } from '@earendil-works/pi-ai';

type Choice = { value: string; label: string };

class Cancelled extends Error {}

function answer<T>(value: T | typeof CANCEL_SYMBOL): T {
  if (isCancel(value)) {
    throw new Cancelled();
  }
  return value;
}

function cancelled(error: unknown) {
  if (!(error instanceof Cancelled) && !isCancel(error)) {
    throw error;
  }
  cancel('Cancelled.');
  process.exitCode = 130;
  return undefined;
}

async function catalog() {
  const { builtinModels } = await import('@earendil-works/pi-ai/providers/all');
  return builtinModels();
}

async function keyVariables(provider: Provider): Promise<Array<string>> {
  if (provider.id === 'amazon-bedrock') {
    return ['AWS_BEARER_TOKEN_BEDROCK'];
  }
  const names: Array<string> = [];

  await provider.auth.apiKey
    ?.resolve({
      ctx: {
        env: (name) => {
          names.push(name);
          return Promise.resolve(undefined);
        },
        fileExists: () => Promise.resolve(false),
      },
      signal: AbortSignal.timeout(5000),
    })
    .catch(() => undefined);
  const valid = [...new Set(names)].filter((name) =>
    /^[A-Z][A-Z_0-9]+$/.test(name),
  );
  const rank = (name: string) =>
    name.endsWith('_API_KEY') ? 2 : /(?:KEY|TOKEN)$/.test(name) ? 1 : 0;
  return valid.toSorted((a, b) => rank(b) - rank(a));
}

const hasValue = (name: string) => Boolean(process.env[name]?.trim());

export async function chooseModel(): Promise<string | undefined> {
  try {
    const preset = envModel();
    if (preset) {
      return preset;
    }
    const models = await catalog();

    const providers = (
      await Promise.all(
        models.getProviders().map(async (item) => ({
          item,
          names: await keyVariables(item),
        })),
      )
    )
      .filter(
        ({ item, names }) => names.length && models.getModels(item.id).length,
      )
      .toSorted((a, b) => a.item.name.localeCompare(b.item.name));
    let provider = envProvider();
    if (!provider || !providers.some(({ item }) => item.id === provider)) {
      provider = answer(
        await autocomplete({
          message: 'Provider',
          options: providers.map(({ item, names }) => ({
            value: item.id,
            label: item.name,
            hint: names.some(hasValue) ? 'API key set' : item.id,
          })),
        }),
      );
    }
    const model = answer(
      await autocomplete({
        message: 'Model',
        options: models.getModels(provider).map(({ id, name }) => ({
          value: id,
          label: name || id,
          hint: name && name !== id ? id : undefined,
        })),
      }),
    );
    return `${provider}/${model}`;
  } catch (error) {
    return cancelled(error);
  }
}

const envFile = fileURLToPath(new URL('../../.env', import.meta.url));

function saveVariable(name: string, value: string) {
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
    const providerId = identifier.slice(0, identifier.indexOf('/'));
    const provider = (await catalog()).getProvider(providerId);
    if (!provider) {
      return true;
    }
    const names = await keyVariables(provider);
    const [name] = names;
    if (!name || names.some(hasValue)) {
      return true;
    }
    log.warn(`${name} is not set.`);
    const value = answer(
      await password({
        message: `${provider.name} API key (${name})`,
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
    cancelled(error);
    return false;
  }
}

async function ask(message: string, placeholder?: string) {
  return answer(await text({ message, placeholder })).trim();
}

async function choose(message: string, options: Array<Choice>) {
  return answer(await autocomplete({ message, options }));
}

export async function interactiveArgs(options: Array<Choice>) {
  try {
    const command = answer(
      await select({ message: 'Skill evaluations', options }),
    );
    if (['report', 'compare', 'matrix'].includes(command)) {
      const reports = recentReports();
      if (!reports.length) {
        throw new Error('No saved reports in evals/results');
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
    return cancelled(error);
  }
}

export async function confirmRun() {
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
