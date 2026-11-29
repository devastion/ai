/* oxlint-disable typescript/prefer-readonly-parameter-types, typescript/no-unsafe-type-assertion, typescript/promise-function-async -- test harness holds mutable fakes and casts the untyped fake result */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';

import guard from '../src/index.ts';
import { createContext, createFakePi, createFakeUi } from './fake-pi.ts';
import type { FakeContext, FakePi, FakeUi } from './fake-pi.ts';

const ENV_KEY = 'PI_CODING_AGENT_DIR';

export type Result = { block?: boolean; reason?: string } | undefined;

export type StartOptions = { hasUI?: boolean; trusted?: boolean; cwd?: string };

/** A guard extension wired to a fake pi, with a private agent directory for config files. */
export class Harness {
  public readonly agentDir: string;
  public pi: FakePi = createFakePi();
  public ui: FakeUi = createFakeUi();
  public ctx: FakeContext = createContext(this.ui);
  private readonly previousEnv: string | undefined;

  private constructor(agentDir: string, previousEnv: string | undefined) {
    this.agentDir = agentDir;
    this.previousEnv = previousEnv;
  }

  public static async create(): Promise<Harness> {
    const agentDir = await mkdtemp(join(tmpdir(), 'guard-agent-'));
    const previous = process.env[ENV_KEY];
    process.env[ENV_KEY] = agentDir;
    if (getAgentDir() !== agentDir) {
      throw new Error(`${ENV_KEY} did not move the agent directory`);
    }
    return new Harness(agentDir, previous);
  }

  public async dispose(): Promise<void> {
    if (this.previousEnv === undefined) {
      Reflect.deleteProperty(process.env, ENV_KEY);
    } else {
      process.env[ENV_KEY] = this.previousEnv;
    }
    await rm(this.agentDir, { recursive: true, force: true });
  }

  /** Create a fresh extension instance and emit `session_start`. */
  public async start(options: StartOptions = {}): Promise<void> {
    this.ui = createFakeUi();
    this.ctx = createContext(this.ui, options);
    this.pi = createFakePi();
    guard(this.pi.api);
    await this.pi.emit('session_start', { type: 'session_start', reason: 'startup' }, this.ctx);
  }

  public async call(
    toolName: string,
    input: Record<string, unknown>,
    toolCallId = 'call-1',
  ): Promise<Result> {
    const event = { type: 'tool_call', toolCallId, toolName, input };
    const result = await this.pi.emit('tool_call', event, this.ctx);
    return result as Result;
  }

  /** Answer every confirmation with `answer`. */
  public answerWith(answer: string | undefined): void {
    this.ui.answer = () => Promise.resolve(answer);
  }

  public lastNotification(): string {
    return this.ui.notifications.at(-1)?.message ?? '';
  }
}
