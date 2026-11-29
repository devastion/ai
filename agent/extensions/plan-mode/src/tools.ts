import { isRecord } from '@devastion/pi-lib';
import type { ExtensionAPI, ToolCallEvent } from '@earendil-works/pi-coding-agent';

import { isPlanSafe } from './bash.ts';
import type { PlanModeConfig } from './config.ts';

export const SUBMIT_TOOL = 'submit_plan';
const MAX_COMMAND_SHOWN = 80;
const MAX_BLOCKED_KEPT = 20;

/** Tools plan mode keeps: read-only ones, the question and web tools, and subagent lookups. */
const BASE_TOOLS = [
  'read',
  'grep',
  'find',
  'ls',
  'bash',
  SUBMIT_TOOL,
  'ask_user',
  'web_search',
  'fetch_content',
  'get_search_content',
  'source_check',
  'web_enable',
  'Agent',
  'get_subagent_result',
  'list_subagents',
];

export type BlockedCall = { readonly tool: string; readonly reason: string };

/** What changes while the extension runs; the rest of the state is fixed. */
export type Mode = {
  active: boolean;
  /** The active tools from before plan mode turned on. */
  savedTools: string[];
  blocked: BlockedCall[];
};

/** What the gate needs from the plan-mode state. */
export type GateState = {
  readonly pi: ExtensionAPI;
  readonly config: PlanModeConfig;
  readonly mode: Mode;
};

/** The base tools plus `allowTools`, limited to tools that are registered. */
export function planToolNames(pi: ExtensionAPI, config: PlanModeConfig): string[] {
  const registered = new Set(pi.getAllTools().map((tool) => tool.name));
  return [...new Set([...BASE_TOOLS, ...config.allowTools])].filter((name) => registered.has(name));
}

function bashReason(command: string): string {
  return `Plan mode: \`${command.slice(0, MAX_COMMAND_SHOWN)}\` isn't on the read-only list. Use read, grep or find instead, or put the command in the plan.`;
}

function agentReason(agent: string): string {
  return `Plan mode: the ${agent} agent can change files. Put that work in the plan instead.`;
}

function field(input: unknown, key: string): unknown {
  return isRecord(input) ? input[key] : undefined;
}

function bashBlock(state: GateState, input: unknown): string | undefined {
  const command = field(input, 'command');
  if (typeof command === 'string' && isPlanSafe(command, state.config.bashAllow)) {
    return undefined;
  }
  return bashReason(typeof command === 'string' ? command : '');
}

/**
 * The keys of the `Agent` input that cannot change files or the repo. Anything else is blocked:
 * `resume` continues an agent with its own tools, `isolation` creates a worktree and a branch,
 * and `schedule` starts a job later.
 */
const AGENT_KEYS = new Set([
  'prompt',
  'description',
  'name',
  'subagent_type',
  'model',
  'thinking',
  'max_turns',
  'run_in_background',
  'inherit_context',
  'isolated',
]);

function agentBlock(state: GateState, input: unknown): string | undefined {
  const agent = field(input, 'subagent_type');
  const known = typeof agent === 'string' && state.config.allowAgents.includes(agent);
  const keysOk = isRecord(input) && Object.keys(input).every((key) => AGENT_KEYS.has(key));
  if (known && keysOk) {
    return undefined;
  }
  return agentReason(typeof agent === 'string' ? agent : 'unknown');
}

/** The reason to block this call in plan mode, or undefined to let it run. */
function reasonToBlock(
  state: GateState,
  toolName: string,
  input: unknown,
  allowed: readonly string[],
): string | undefined {
  if (!allowed.includes(toolName)) {
    return `Plan mode is on: ${toolName} is disabled. Explore with read-only tools and call submit_plan when the plan is ready.`;
  }
  if (toolName === 'bash') {
    return bashBlock(state, input);
  }
  return toolName === 'Agent' ? agentBlock(state, input) : undefined;
}

/**
 * The `tool_call` gate: the authority on what runs in plan mode. Active tools are only a hint to
 * the model; every call is checked here, including calls another tool makes.
 */
export function gateToolCall(
  state: GateState,
  event: Pick<ToolCallEvent, 'toolName' | 'input'>,
): { block: true; reason: string } | undefined {
  const { mode } = state;
  if (!mode.active) {
    return undefined;
  }
  const allowed = planToolNames(state.pi, state.config);
  const reason = reasonToBlock(state, event.toolName, event.input, allowed);
  if (reason === undefined) {
    return undefined;
  }
  mode.blocked = [...mode.blocked, { tool: event.toolName, reason }].slice(-MAX_BLOCKED_KEPT);
  return { block: true, reason };
}
