/* oxlint-disable max-statements, complexity, max-lines-per-function -- #run is the single sequential pipeline for one pi run; runError lists each failure mode in priority order */
import path from 'node:path';

import { discoverSkills } from 'agent-skills-eval';
import type { CompleteChatArgs, Provider, ProviderResult } from 'agent-skills-eval';

import { buildArgv, buildPrompt, parseSkillName } from './argv.ts';
import type { ExtensionsOption, Mode } from './argv.ts';
import { initialState, reduce, totalUsage } from './events.ts';
import type { EventState } from './events.ts';
import { createLineSplitter } from './jsonl.ts';
import { runProcess } from './process.ts';
import {
  collectDiff,
  createWorkspace,
  initBaseCommit,
  releaseWorkspace,
  removeWorkspace,
  writeAttachments,
} from './workspace.ts';

export type PiProviderOptions = {
  /** Same root passed to evaluateSkills; maps skill name → dir. */
  skillsRoot: string;
  /** Passed as --model, e.g. "sonnet:high". */
  model: string;
  piBin?: string | undefined;
  /** Same filters passed to evaluateSkills, so skills outside them can't cause name clashes. */
  include?: string[] | undefined;
  exclude?: string[] | undefined;
  extensions?: ExtensionsOption | undefined;
  /** Sets PI_CODING_AGENT_DIR. Default: inherit. */
  agentDir?: string | undefined;
  skillInvocation?: 'discover' | 'force' | undefined;
  output?: 'text' | 'text+diff' | undefined;
  maxDiffBytes?: number | undefined;
  timeoutMs?: number | undefined;
  keepWorkspaces?: boolean | undefined;
  extraArgs?: string[] | undefined;
  /** Warning sink; default stderr. */
  warn?: ((message: string) => void) | undefined;
  /** Delay between SIGTERM and SIGKILL on timeout; default 5000 ms. */
  killGraceMs?: number | undefined;
};

export const DIFF_MARKER = '\n\n---WORKSPACE CHANGES---\n';

const STDERR_TAIL_BYTES = 2048;
const NON_JSON_PREVIEW_CHARS = 200;
const DEFAULT_TIMEOUT_MS = 600_000;
const DEFAULT_MAX_DIFF_BYTES = 50_000;
const MS_PER_SECOND = 1000;

/** pi takes `--thinking <level>`; non-string params are serialised as JSON. */
function thinkingFlag(thinking: unknown): string | undefined {
  if (thinking === undefined) {
    return undefined;
  }
  return typeof thinking === 'string' ? thinking : JSON.stringify(thinking);
}

/** First applicable error, most fundamental first. */
function runError(
  run: Awaited<ReturnType<typeof runProcess>>,
  state: EventState,
  parseError: string | undefined,
  timeoutMs: number,
): string | undefined {
  if (run.spawnError !== undefined) {
    return `PiProvider: failed to start pi: ${run.spawnError}`;
  }
  if (run.timedOut) {
    return `PiProvider: timed out after ${Math.round(timeoutMs / MS_PER_SECOND)} s`;
  }
  if (parseError !== undefined) {
    return parseError;
  }
  if (state.records === 0 && run.code === 0) {
    return 'PiProvider: no session header';
  }
  if (state.error !== undefined) {
    return state.error;
  }
  // VERIFY (spec §4.6): pi's exit codes are undocumented; any non-zero is an error.
  if (run.code !== 0) {
    const how =
      run.code === null ? `was killed by ${run.signal ?? 'a signal'}` : `exited ${run.code}`;
    return `PiProvider: pi ${how}: ${run.stderr.slice(-STDERR_TAIL_BYTES).trim()}`;
  }
  if (!state.sawAssistantMessage) {
    return 'PiProvider: pi produced no assistant message';
  }
  return undefined;
}

export class PiProvider implements Provider {
  public readonly name = 'pi';
  public readonly model: string;
  public readonly capabilities = { systemRole: true, attachments: true, toolCalls: true };

  readonly #skills = new Map<string, string>();
  readonly #options: PiProviderOptions;
  readonly #extensions: ExtensionsOption;
  // Per instance rather than per process (spec §4.2 step 3): the runner makes
  // one target provider, and it keeps tests independent.
  readonly #warned = new Set<string>();

  public constructor(options: PiProviderOptions) {
    this.#options = options;
    this.model = options.model;
    // pi runs in a temp workspace, so every path it receives must be absolute.
    const extensions = options.extensions ?? 'none';
    this.#extensions =
      extensions === 'none' || extensions === 'default'
        ? extensions
        : extensions.map((p) => path.resolve(p));
    const refs = discoverSkills(path.resolve(options.skillsRoot), {
      ...(options.include === undefined ? {} : { include: options.include }),
      ...(options.exclude === undefined ? {} : { exclude: options.exclude }),
    });
    for (const ref of refs) {
      const existing = this.#skills.get(ref.name);
      if (existing !== undefined) {
        throw new Error(
          `PiProvider: duplicate skill name "${ref.name}" in ${existing} and ${ref.dir}`,
        );
      }
      this.#skills.set(ref.name, ref.dir);
    }
  }

  // oxlint-disable-next-line require-await -- Provider.complete returns a promise; promise-function-async demands `async`
  public async complete(_prompt: string): Promise<ProviderResult> {
    // Running pi on the merged prompt would silently test pasted skill text.
    return this.#errorResult('PiProvider requires completeChat; check capabilities.systemRole');
  }

  public async completeChat(args: CompleteChatArgs): Promise<ProviderResult> {
    try {
      return await this.#run(args);
    } catch (error) {
      // Never throw: upstream treats a throw as a crashed suite.
      return this.#errorResult(error instanceof Error ? error.message : String(error));
    }
  }

  async #run(args: CompleteChatArgs): Promise<ProviderResult> {
    let mode: Mode = 'without_skill';
    let skillName: string | undefined;
    let skillDir: string | undefined;
    if (args.system !== undefined) {
      mode = 'with_skill';
      skillName = parseSkillName(args.system);
      skillDir = skillName === undefined ? undefined : this.#skills.get(skillName);
      if (skillDir === undefined) {
        return this.#errorResult('PiProvider: cannot resolve skill from system message');
      }
    }

    this.#warnIgnored(args);

    const options = this.#options;
    const thinking = args.params?.['thinking'];
    const argv = buildArgv(mode, skillDir, {
      model: options.model,
      extensions: this.#extensions,
      thinking: thinkingFlag(thinking),
      extraArgs: options.extraArgs ?? [],
    });
    const prompt = buildPrompt(args.user, mode, skillName, options.skillInvocation ?? 'discover');
    const env: NodeJS.ProcessEnv = { ...process.env };
    if (options.agentDir !== undefined) {
      env['PI_CODING_AGENT_DIR'] = path.resolve(options.agentDir);
    }

    const workspace = await createWorkspace();
    try {
      await writeAttachments(workspace, args.attachments ?? []);
      const base = await initBaseCommit(workspace);

      let state: EventState = initialState();
      let parseError: string | undefined;
      const splitter = createLineSplitter((line) => {
        let record: unknown;
        try {
          record = JSON.parse(line);
        } catch {
          parseError ??= `PiProvider: non-JSON line on stdout: ${line.slice(0, NON_JSON_PREVIEW_CHARS)}`;
          return;
        }
        state = reduce(state, record);
      });

      const run = await runProcess({
        bin: options.piBin ?? 'pi',
        argv,
        cwd: workspace,
        env,
        stdin: prompt,
        timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
        killGraceMs: options.killGraceMs,
        onStdout: (chunk) => {
          splitter.push(chunk);
        },
      });
      splitter.end();

      const error = runError(run, state, parseError, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
      let output = state.lastAssistantText ?? '';
      if (error === undefined && (options.output ?? 'text+diff') === 'text+diff') {
        output +=
          DIFF_MARKER +
          (await collectDiff(workspace, base, options.maxDiffBytes ?? DEFAULT_MAX_DIFF_BYTES));
      }

      const usage = totalUsage(state);
      return {
        provider: this.name,
        model: this.model,
        output: error === undefined ? output : '',
        latencyMs: run.durationMs,
        inputTokens: usage.input + usage.cacheRead + usage.cacheWrite,
        outputTokens: usage.output,
        costUsd: usage.cost,
        toolCalls: state.toolCalls,
        ...(error === undefined ? {} : { error }),
      };
    } finally {
      if (options.keepWorkspaces === true) {
        releaseWorkspace(workspace);
        process.stderr.write(`PiProvider: kept workspace ${workspace}\n`);
      } else {
        await removeWorkspace(workspace);
      }
    }
  }

  #warnIgnored(args: CompleteChatArgs): void {
    const keys: string[] = [];
    if (args.tools && args.tools.length > 0) {
      keys.push('tools');
    }
    if (args.toolChoice !== undefined) {
      keys.push('toolChoice');
    }
    for (const key of Object.keys(args.params ?? {})) {
      if (key !== 'thinking') {
        keys.push(`params.${key}`);
      }
    }
    const warn = this.#options.warn ?? ((message: string) => process.stderr.write(`${message}\n`));
    for (const key of keys) {
      if (!this.#warned.has(key)) {
        this.#warned.add(key);
        warn(`PiProvider: ignoring ${key}; pi uses its own tools/params`);
      }
    }
  }

  #errorResult(error: string): ProviderResult {
    return {
      provider: this.name,
      model: this.model,
      output: '',
      latencyMs: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      toolCalls: [],
      error,
    };
  }
}
