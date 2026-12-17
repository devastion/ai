function read(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value ? value : undefined;
}

export function integer(
  value: string,
  label: string,
  min: number,
  max: number,
): number {
  const number = Number(value);
  if (
    !/^\d+$/.test(value) ||
    !Number.isSafeInteger(number) ||
    number < min ||
    number > max
  ) {
    throw new Error(`${label} must be an integer from ${min} to ${max}`);
  }
  return number;
}

function envInteger(name: string, fallback: number, min: number, max: number) {
  const value = read(name);
  return value === undefined ? fallback : integer(value, name, min, max);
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
  return envInteger('EVAL_CONCURRENCY', 4, 1, 64);
}

export function sessionLimits() {
  return {
    timeoutMs: envInteger('EVAL_TIMEOUT_MS', 60_000, 5000, 600_000),
    solverTurns: 6,
    outputTokens: envInteger('EVAL_MAX_OUTPUT_TOKENS', 2048, 256, 32_768),
    maxRetries: envInteger('EVAL_MAX_RETRIES', 2, 0, 10),
  } as const;
}
