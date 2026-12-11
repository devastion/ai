export interface Settings {
  provider: string;
  model: string;
  keyVar: string;
  isolation: 'docker' | 'local';
  image: string;
  runs: number;
  agent?: string;
}

export function settings(): Settings {
  const provider = process.env.EVAL_PROVIDER?.trim();
  const model = process.env.EVAL_MODEL?.trim();
  if (!provider || !model) {
    throw new Error(
      'Set EVAL_PROVIDER and EVAL_MODEL (for example anthropic and claude-opus-5-5).',
    );
  }
  const keyVar =
    process.env.EVAL_API_KEY_VAR ??
    `${provider.toUpperCase().replaceAll(/[^A-Z0-9]/g, '_')}_API_KEY`;
  if (!process.env[keyVar]) {
    throw new Error(
      `Set ${keyVar} (or name another variable in EVAL_API_KEY_VAR): it is the only credential the run gets.`,
    );
  }
  const isolation = process.env.EVAL_ISOLATION === 'local' ? 'local' : 'docker';
  const agent = process.env.EVAL_AGENT;
  return {
    provider,
    model,
    keyVar,
    isolation,
    image: process.env.EVAL_IMAGE ?? 'node:22-bookworm',
    runs: Math.max(1, Number(process.env.EVAL_RUNS ?? '1') || 1),
    ...(agent && { agent }),
  };
}

export interface JudgeSettings {
  provider: string;
  model: string;
  keyVar: string;
  agent?: string;
}

const DEFAULT_JUDGE_PROVIDER = 'anthropic';
const DEFAULT_JUDGE_MODEL = 'claude-opus-5-5';

export function judgeSettings(): JudgeSettings {
  const base = settings();
  const provider =
    process.env.EVAL_JUDGE_PROVIDER?.trim() || DEFAULT_JUDGE_PROVIDER;
  const model = process.env.EVAL_JUDGE_MODEL?.trim() || DEFAULT_JUDGE_MODEL;
  const keyVar =
    process.env.EVAL_JUDGE_API_KEY_VAR ??
    (provider === base.provider
      ? base.keyVar
      : `${provider.toUpperCase().replaceAll(/[^A-Z0-9]/g, '_')}_API_KEY`);
  if (!process.env[keyVar]) {
    throw new Error(
      `Set ${keyVar} (or name another variable in EVAL_JUDGE_API_KEY_VAR): it is the only credential the judge gets.`,
    );
  }
  return { provider, model, keyVar, ...(base.agent && { agent: base.agent }) };
}
