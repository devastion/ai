import { cpSync } from 'node:fs';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseJsonLines, resolveAgent } from '@devastion/harness';
import { exec } from './proc.ts';
import { readTranscript } from './transcript.ts';
import type { Transcript } from './transcript.ts';

export interface ModelSettings {
  provider: string;
  model: string;
  keyVar: string;
  agent?: string;
}

export interface AskOptions {
  cwd?: string;
  tools?: ReadonlyArray<string>;
  timeoutMs?: number;
}

export interface Answer {
  text: string;
  code: number | null;
  stderr: string;
  usage: Transcript['usage'];
}

export async function ask(
  prompt: string,
  model: ModelSettings,
  options: AskOptions = {},
): Promise<Answer> {
  const agent = resolveAgent(model.agent);
  const root = await realpath(await mkdtemp(join(tmpdir(), 'eval-ask-')));
  try {
    const home = join(root, 'home');
    await mkdir(join(home, agent.configDir), { recursive: true, mode: 0o700 });
    if (process.env.EVAL_MODELS_JSON) {
      cpSync(
        process.env.EVAL_MODELS_JSON,
        join(home, agent.configDir, 'models.json'),
      );
    }
    const tools =
      options.tools && options.tools.length > 0
        ? ['--tools', options.tools.join(',')]
        : ['--no-tools'];
    const proc = await exec(
      agent.bin,
      [
        '--provider',
        model.provider,
        '--model',
        model.model,
        '--mode',
        'json',
        '-p',
        ...tools,
        '--no-skills',
        prompt,
      ],
      {
        cwd: options.cwd ?? root,
        ...(options.timeoutMs !== undefined && {
          timeoutMs: options.timeoutMs,
        }),
        env: {
          TERM: 'dumb',
          HOME: home,
          PATH: process.env.PATH ?? '/usr/bin:/bin',
          [model.keyVar]: process.env[model.keyVar] ?? '',
        },
      },
    );
    const transcript = readTranscript(parseJsonLines(proc.stdout));
    return {
      text: transcript.finalText,
      code: proc.code,
      stderr: proc.stderr,
      usage: transcript.usage,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
