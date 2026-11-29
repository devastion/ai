/* oxlint-disable complexity -- complete() maps each failure mode of one spawned process to an error result */
import path from 'node:path';

import type { Provider, ProviderResult } from 'agent-skills-eval';

import { buildJudgeArgv } from './argv.ts';
import { runProcess } from './process.ts';
import { createWorkspace, removeWorkspace } from './workspace.ts';

export type PiJudgeOptions = {
  model: string;
  piBin?: string | undefined;
  agentDir?: string | undefined;
  timeoutMs?: number | undefined;
  extraArgs?: string[] | undefined;
};

const BYTES_PER_KIB = 1024;
const STDOUT_CAP_MIB = 4;
const STDOUT_CAP_BYTES = STDOUT_CAP_MIB * BYTES_PER_KIB * BYTES_PER_KIB;
const DEFAULT_TIMEOUT_MS = 300_000;
const MS_PER_SECOND = 1000;
const STDERR_TAIL_KIB = 2;
const STDERR_TAIL_BYTES = -STDERR_TAIL_KIB * BYTES_PER_KIB;

/**
 * Judge that runs `pi --print` with tools, skills and extensions off, so no
 * separate API key is needed. No capabilities: upstream calls complete(prompt).
 * Print mode exposes no usage, so tokens and cost are 0.
 */
export class PiJudgeProvider implements Provider {
  public readonly name = 'pi-judge';
  public readonly model: string;
  readonly #options: PiJudgeOptions;

  public constructor(options: PiJudgeOptions) {
    this.#options = options;
    this.model = options.model;
  }

  public async complete(prompt: string): Promise<ProviderResult> {
    const options = this.#options;
    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (options.agentDir !== undefined) {
      env['PI_CODING_AGENT_DIR'] = path.resolve(options.agentDir);
    }

    const base = {
      provider: this.name,
      model: this.model,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
    };
    const cwd = await createWorkspace('pi-judge-');
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      const run = await runProcess({
        bin: options.piBin ?? 'pi',
        argv: buildJudgeArgv(options.model, options.extraArgs),
        cwd,
        env,
        stdin: prompt,
        timeoutMs,
        onStdout: (chunk) => {
          if (size >= STDOUT_CAP_BYTES) {
            return;
          }
          chunks.push(chunk);
          size += chunk.length;
        },
      });
      const output = Buffer.concat(chunks).toString('utf8').trim();

      let error: string | undefined;
      if (run.spawnError !== undefined) {
        error = `PiJudgeProvider: failed to start pi: ${run.spawnError}`;
      } else if (run.timedOut) {
        error = `PiJudgeProvider: timed out after ${Math.round(timeoutMs / MS_PER_SECOND)} s`;
      } else if (run.code !== 0) {
        const how =
          run.code === null ? `was killed by ${run.signal ?? 'a signal'}` : `exited ${run.code}`;
        error = `PiJudgeProvider: pi ${how}: ${run.stderr.slice(STDERR_TAIL_BYTES).trim()}`;
      } else if (output === '') {
        error = 'PiJudgeProvider: empty output';
      }

      return error === undefined
        ? { ...base, output, latencyMs: run.durationMs }
        : { ...base, output: '', latencyMs: run.durationMs, error };
    } catch (error) {
      return {
        ...base,
        output: '',
        latencyMs: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      await removeWorkspace(cwd);
    }
  }
}
