import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { asRecord } from '@devastion/shared/json';

const worker = fileURLToPath(new URL('./worker.ts', import.meta.url));
const cwd = fileURLToPath(new URL('../../', import.meta.url));

type WorkerOptions = {
  signal: AbortSignal;
  timeoutMs: number;
  progress?: (text: string) => void;
};

export async function runWorker(
  args: Array<string>,
  approval: string,
  { signal, timeoutMs, progress }: WorkerOptions,
) {
  signal.throwIfAborted();
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) =>
      /^(?:PATH|TMPDIR|EVAL_[A-Z0-9_]+|[A-Z0-9_]+_API_KEY|HF_TOKEN|COPILOT_GITHUB_TOKEN|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_OAUTH_TOKEN|AWS_BEARER_TOKEN_BEDROCK|AWS_BEDROCK_SKIP_AUTH|AWS_REGION|AWS_DEFAULT_REGION|GOOGLE_CLOUD_PROJECT|GOOGLE_CLOUD_LOCATION|GCLOUD_PROJECT|AZURE_OPENAI_RESOURCE_NAME)$/.test(
        key,
      ),
    ),
  );
  const child = spawn(process.execPath, [worker, approval, ...args], {
    cwd,
    env,
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  let pending = '';
  let id: string | undefined;
  let status: 'complete' | 'incomplete' | 'cancelled' | undefined;
  let failure: string | undefined;
  let killTimer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    if (
      killTimer ||
      !child.pid ||
      child.exitCode !== null ||
      child.signalCode !== null
    ) {
      return;
    }
    child.kill('SIGTERM');
    killTimer = setTimeout(() => child.kill('SIGKILL'), 5000);
  };
  const failOutput = () => {
    failure ??= 'Invalid progress from the evaluation worker.';
    stop();
  };
  const deadline = setTimeout(
    () => {
      failure ??= 'The evaluation worker exceeded its deadline.';
      stop();
    },
    Math.min(timeoutMs, 2_147_483_647),
  );
  try {
    const closed = new Promise<number | null>((done) => {
      child.once('close', done);
      child.on('error', () => {
        failure = 'Could not launch the Node.js worker.';
      });
      child.stdout.setEncoding('utf8');
      child.stdout.on('error', failOutput);
      child.stdout.on('data', (text: string) => {
        pending += text;
        const lines = pending.split('\n');
        pending = lines.pop() ?? '';
        if (pending.length > 4096) {
          return failOutput();
        }
        for (const line of lines) {
          try {
            if (line.length > 4096) {
              return failOutput();
            }
            const event = asRecord(JSON.parse(line));
            if (event?.type === 'progress' && typeof event.text === 'string') {
              progress?.(event.text.slice(0, 160));
            } else if (
              event?.type === 'report' &&
              typeof event.id === 'string' &&
              /^[a-z\d][a-z\d_-]{0,127}$/i.test(event.id) &&
              (event.status === 'complete' ||
                event.status === 'incomplete' ||
                event.status === 'cancelled')
            ) {
              id = event.id;
              status = event.status;
            } else if (event?.type === 'error') {
              switch (event.reason) {
                case 'plan':
                  failure ??=
                    'The evaluation plan changed. Review it again before running.';
                  break;
                default:
                  failure ??=
                    'The evaluation runner failed. Check the saved report or use the standalone CLI.';
              }
            } else {
              return failOutput();
            }
          } catch {
            return failOutput();
          }
        }
      });
    });
    signal.addEventListener('abort', stop, { once: true });
    if (signal.aborted) {
      stop();
    }
    const code = await closed;
    if (pending) {
      failure ??= 'The evaluation worker returned incomplete output.';
    }
    if (code === 0 && id && status === 'complete' && !failure) {
      return { id, status, failure };
    }
    if (signal.aborted || (code === 130 && !failure)) {
      return { id, status: 'cancelled' as const, failure };
    }
    return {
      id,
      status: 'incomplete' as const,
      failure: failure ?? 'The evaluation did not complete.',
    };
  } finally {
    signal.removeEventListener('abort', stop);
    clearTimeout(deadline);
    clearTimeout(killTimer);
  }
}
