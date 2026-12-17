function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

function integer(name: string, fallback: number, min: number, max: number) {
  const value = read(name);
  if (value === undefined) {
    return fallback;
  }
  const number = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(number) ||
    number < min ||
    number > max
  ) {
    throw new Error(`${name} must be an integer from ${min} to ${max}`);
  }
  return number;
}

export function envModel(): string | undefined {
  const model = read('EVAL_MODEL');
  const provider = read('EVAL_PROVIDER');
  if (!model) {
    return undefined;
  }
  if (model.includes('/') || !provider) {
    return model;
  }
  return `${provider}/${model}`;
}

export function envProvider(): string | undefined {
  return read('EVAL_PROVIDER') ?? envModel()?.split('/', 1)[0];
}

export const defaults = {
  repetitions: read('EVAL_REPETITIONS') ?? '3',
  iterations: read('EVAL_ITERATIONS') ?? '3',
  seed: read('EVAL_SEED') ?? '1',
};

export function concurrency(): number {
  return integer('EVAL_CONCURRENCY', 4, 1, 64);
}

export function sessionLimits() {
  return {
    timeoutMs: integer('EVAL_TIMEOUT_MS', 60_000, 5000, 600_000),
    solverTurns: 6,
    outputTokens: integer('EVAL_MAX_OUTPUT_TOKENS', 2048, 256, 32_768),
    maxRetries: integer('EVAL_MAX_RETRIES', 2, 0, 10),
  } as const;
}
