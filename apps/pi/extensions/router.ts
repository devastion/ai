import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { getAgentDir } from '@earendil-works/pi-coding-agent';
import type {
  ExtensionAPI,
  ExtensionContext,
  ModelRouteRequest,
} from '@earendil-works/pi-coding-agent';

import { routerTargets } from '../config/models.ts';
import { completeArgs } from '../lib/completions.ts';
import { routerReviewPhase } from '../lib/events.ts';
import type { RouterReviewPhaseRequest } from '../lib/events.ts';
import {
  classifyTask,
  editedThisTurn,
  isNewTask,
  isProvider,
  isReadOnlyTool,
  isThinkingOverride,
  phaseForBranch,
  pinnedPhaseForBranch,
  routeStateForBranch,
  successUsage,
  thinkingOverrides,
  userText,
} from '../lib/router-logic.ts';
import type {
  Phase,
  Provider,
  RouteState,
  ThinkingOverride,
} from '../lib/router-logic.ts';
import { toast } from '../lib/ui/toast.ts';

const ROUTER_STATE = 'router-session-state';
const REVIEW_PHASE = 'router-review-phase';
const PINNED_PHASE = 'router-pinned-phase';
const THINKING_OVERRIDE = 'router-thinking-override';
type Request = ModelRouteRequest<RouteState>;
type ThinkingLevel = Request['thinkingLevel'];
const DEFAULT_THINKING: Record<Provider, Record<Phase, ThinkingLevel>> = {
  openai: { planning: 'high', implementation: 'low' },
  anthropic: { planning: 'high', implementation: 'low' },
};
function loadProvider(path: string): Provider {
  try {
    const saved = readFileSync(path, 'utf8').trim();
    if (isProvider(saved)) {
      return saved;
    }
  } catch (error) {
    if (
      !(error instanceof Error && 'code' in error && error.code === 'ENOENT')
    ) {
      throw error;
    }
  }
  return 'openai';
}

function stateFor(ctx: ExtensionContext): RouteState | undefined {
  return routeStateForBranch(ctx.sessionManager.getBranch(), ROUTER_STATE);
}

function setReviewTools(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  phase: Phase,
): void {
  const allTools = pi.getAllTools();
  if (phase === 'planning') {
    const stored = ctx.sessionManager
      .getBranch()
      .toReversed()
      .find(
        (entry) =>
          entry.type === 'custom' && entry.customType === 'router-review-tools',
      );
    if (!stored) {
      pi.appendEntry('router-review-tools', pi.getActiveTools());
    }
    pi.setActiveTools(
      allTools
        .filter((tool) => isReadOnlyTool(tool.name, tool.sourceInfo))
        .map((tool) => tool.name),
    );
  } else {
    const stored = ctx.sessionManager
      .getBranch()
      .toReversed()
      .find(
        (entry) =>
          entry.type === 'custom' && entry.customType === 'router-review-tools',
      );
    if (stored?.type === 'custom' && Array.isArray(stored.data)) {
      pi.setActiveTools(
        stored.data.filter((name): name is string => typeof name === 'string'),
      );
    } else {
      pi.setActiveTools(
        allTools
          .filter((tool) => tool.sourceInfo.source === 'builtin')
          .map((tool) => tool.name),
      );
    }
  }
}

export default function router(pi: ExtensionAPI): void {
  const path = join(getAgentDir(), 'router-provider');
  let defaultProvider = loadProvider(path);
  const getThinkingOverride = (ctx: ExtensionContext): ThinkingOverride => {
    const entry = ctx.sessionManager
      .getBranch()
      .toReversed()
      .find(
        (item) =>
          item.type === 'custom' && item.customType === THINKING_OVERRIDE,
      );
    return entry?.type === 'custom' &&
      typeof entry.data === 'string' &&
      isThinkingOverride(entry.data)
      ? entry.data
      : 'auto';
  };

  pi.registerCommand('router', {
    description: 'Manage router provider, state, thinking level, and usage',
    getArgumentCompletions: completeArgs([
      'status',
      'openai',
      'anthropic',
      'reset',
      'thinking',
      ...thinkingOverrides,
    ]),
    async handler(args, ctx) {
      if (!ctx.hasUI) {
        throw new Error('/router requires interactive TUI or RPC mode.');
      }
      const [action = 'status', value] = args.trim().split(/\s+/u);
      if (action === 'status') {
        const state = stateFor(ctx);
        const usage = successUsage(ctx.sessionManager.getBranch());
        const pinned =
          ctx.model?.id === 'auto'
            ? pinnedPhaseForBranch(ctx.sessionManager.getBranch(), PINNED_PHASE)
            : undefined;
        const phase = pinned ?? state?.phase;
        const provider = state?.provider ?? defaultProvider;
        const model =
          (state || pinned) &&
          phase &&
          routerTargets[provider][
            phase === 'planning'
              ? ctx.model?.id === 'review'
                ? 'reviewPlanning'
                : 'autoPlanning'
              : 'implementation'
          ];
        toast(
          ctx,
          `Default provider: ${defaultProvider}; session: ${state?.provider ?? 'not pinned'}; phase: ${phase ?? 'not started'}${pinned ? ' (pinned by /feature)' : ''}; target: ${model ? `${provider}/${model}` : 'selected by next request'}; thinking: ${getThinkingOverride(ctx)}; usage: ${usage.requests} responses, ${usage.tokens} tokens, $${usage.cost.toFixed(4)}.`,
          'info',
        );
        return;
      }
      if (action === 'reset') {
        if (!ctx.isIdle() || ctx.hasPendingMessages()) {
          return toast(ctx, 'Wait for the agent to settle first.', 'warning');
        }
        const state = stateFor(ctx);
        if (state) {
          pi.appendEntry(ROUTER_STATE, {
            ...state,
            phase: 'planning',
            escalated: false,
            selectedThinking: undefined,
          });
        }
        if (ctx.model?.provider === 'router' && ctx.model.id === 'review') {
          pi.appendEntry(REVIEW_PHASE, 'plan');
          setReviewTools(pi, ctx, 'planning');
        }
        toast(
          ctx,
          'Router phase reset to planning. The next request will classify a new task.',
          'info',
        );
        return;
      }
      if (action === 'thinking') {
        if (!value || !isThinkingOverride(value)) {
          return toast(
            ctx,
            `Usage: /router thinking [${thinkingOverrides.join('|')}]`,
            'warning',
          );
        }
        pi.appendEntry(THINKING_OVERRIDE, value);
        const state = stateFor(ctx);
        if (state) {
          pi.appendEntry(ROUTER_STATE, {
            ...state,
            selectedThinking: value === 'auto' ? undefined : value,
          });
        }
        toast(
          ctx,
          `Router thinking override for this session: ${value}.`,
          'info',
        );
        return;
      }
      if (!isProvider(action) || value) {
        return toast(
          ctx,
          'Usage: /router [status|openai|anthropic|thinking LEVEL|reset]',
          'warning',
        );
      }
      if (!ctx.isIdle() || ctx.hasPendingMessages()) {
        return toast(ctx, 'Wait for the agent to settle first.', 'warning');
      }
      const requested = action;
      const temporary = `${path}.${process.pid}.tmp`;
      try {
        writeFileSync(temporary, `${requested}\n`, { mode: 0o600 });
        renameSync(temporary, path);
      } catch {
        toast(ctx, 'Could not save the router provider.', 'error');
        return;
      }
      defaultProvider = requested;
      toast(
        ctx,
        `Default provider for new sessions: ${defaultProvider}. This session stays pinned to its current provider.`,
        'info',
      );
    },
  });

  for (const id of ['auto', 'review'] as const) {
    const planning = id === 'review' ? 'reviewPlanning' : 'autoPlanning';
    pi.registerVirtualModel<RouteState>({
      provider: 'router',
      id,
      name: id === 'auto' ? 'Auto (Plan → Implement)' : 'Reviewed Handoff',
      thinkingLevels: [
        'off',
        'minimal',
        'low',
        'medium',
        'high',
        'xhigh',
        'max',
      ],
      route(request, ctx) {
        const { reason, failed, messages, state, thinkingLevel } = request;
        const branchState = state ?? stateFor(ctx);
        const provider = branchState?.provider ?? defaultProvider;
        const override = getThinkingOverride(ctx);
        const selectedThinking =
          override === 'auto' ? branchState?.selectedThinking : override;
        const targetFor = (phase: Phase) =>
          routerTargets[provider][
            phase === 'implementation' ? 'implementation' : planning
          ];
        const pick = (target: string, phase: Phase, nextState?: RouteState) => {
          const model = ctx.modelRegistry.find(provider, target);
          if (!model) {
            throw new Error(
              `router/${id}: ${provider}/${target} is not in Pi's model catalog`,
            );
          }
          if (!ctx.modelRegistry.hasConfiguredAuth(model)) {
            throw new Error(
              `router/${id}: ${provider}/${target} has no credentials`,
            );
          }
          const level = selectedThinking ?? DEFAULT_THINKING[provider][phase];
          return {
            model,
            thinkingLevel: level === 'auto' ? thinkingLevel : level,
            ...(nextState ? { state: nextState } : null),
          };
        };

        if (reason === 'retry' && failed) {
          const failedState = branchState ?? {
            provider,
            phase: 'planning' as const,
          };
          if (failed.message.stopReason === 'error' && !failedState.escalated) {
            const stronger = routerTargets[provider].autoPlanning;
            if (failed.model.id !== stronger) {
              return pick(stronger, 'planning', {
                ...failedState,
                phase: 'planning',
                escalated: true,
              });
            }
          }
          return {
            model: failed.model,
            thinkingLevel: failed.thinkingLevel ?? thinkingLevel,
            state: failedState,
          };
        }

        if (reason === 'direct') {
          return pick(
            targetFor('implementation'),
            'implementation',
            branchState,
          );
        }

        if (id === 'review') {
          const phase = phaseForBranch(
            ctx.sessionManager.getBranch(),
            REVIEW_PHASE,
          );
          const nextState: RouteState = {
            provider,
            phase,
            ...(selectedThinking ? { selectedThinking } : null),
          };
          return pick(targetFor(phase), phase, nextState);
        }

        const pinned = pinnedPhaseForBranch(
          ctx.sessionManager.getBranch(),
          PINNED_PHASE,
        );
        if (pinned) {
          const nextState: RouteState = {
            provider,
            phase: pinned,
            ...(selectedThinking ? { selectedThinking } : null),
          };
          return pick(targetFor(pinned), pinned, nextState);
        }

        const latestUserText = reason === 'user' ? userText(messages) : '';
        const newTask =
          reason === 'user' &&
          isNewTask(latestUserText) &&
          classifyTask(latestUserText) === 'complex';
        if (newTask) {
          const nextState: RouteState = {
            provider,
            phase: 'planning',
            ...(selectedThinking ? { selectedThinking } : null),
          };
          return pick(targetFor('planning'), 'planning', nextState);
        }
        if (
          reason === 'user' &&
          isNewTask(latestUserText) &&
          classifyTask(latestUserText) === 'simple'
        ) {
          const nextState: RouteState = {
            provider,
            phase: 'implementation',
            ...(selectedThinking ? { selectedThinking } : null),
          };
          return pick(targetFor('implementation'), 'implementation', nextState);
        }
        const edited = editedThisTurn(messages);
        if (!branchState || (branchState.phase === 'planning' && edited)) {
          const phase = branchState ? 'implementation' : 'planning';
          const nextState: RouteState = {
            provider,
            phase,
            ...(selectedThinking ? { selectedThinking } : null),
          };
          return pick(targetFor(phase), phase, nextState);
        }
        return pick(
          targetFor(branchState.phase),
          branchState.phase,
          branchState,
        );
      },
    });
  }

  pi.on('session_start', (_event, ctx) => {
    if (ctx.model?.provider === 'router' && ctx.model.id === 'review') {
      setReviewTools(
        pi,
        ctx,
        phaseForBranch(ctx.sessionManager.getBranch(), REVIEW_PHASE),
      );
    }
  });
  pi.on('session_tree', (_event, ctx) => {
    if (ctx.model?.provider === 'router' && ctx.model.id === 'review') {
      setReviewTools(
        pi,
        ctx,
        phaseForBranch(ctx.sessionManager.getBranch(), REVIEW_PHASE),
      );
    }
  });
  pi.on('tool_call', (event, ctx) => {
    if (
      ctx.model?.provider !== 'router' ||
      ctx.model.id !== 'review' ||
      phaseForBranch(ctx.sessionManager.getBranch(), REVIEW_PHASE) !==
        'planning'
    ) {
      return;
    }
    const definition = pi
      .getAllTools()
      .find((tool) => tool.name === event.toolName);
    if (!isReadOnlyTool(event.toolName, definition?.sourceInfo)) {
      return {
        block: true,
        reason:
          'Reviewed Handoff is read-only during planning. Use /feature and choose Implement to enable tools.',
      };
    }
  });

  let context: ExtensionContext | undefined;
  pi.on('session_start', (_event, ctx) => {
    context = ctx;
  });
  pi.on('session_shutdown', () => {
    context = undefined;
  });
  pi.events.on(routerReviewPhase, (data) => {
    const request: Partial<RouterReviewPhaseRequest> | undefined =
      data && typeof data === 'object' ? data : undefined;
    const ctx = context;
    if (!request || !ctx || ctx.model?.provider !== 'router') {
      return;
    }
    if (
      request.phase !== 'plan' &&
      request.phase !== 'implement' &&
      request.phase !== 'release'
    ) {
      return;
    }
    if (ctx.model.id === 'auto') {
      pi.appendEntry(PINNED_PHASE, request.phase);
      request.applied = true;
      return;
    }
    if (ctx.model.id !== 'review') {
      return;
    }
    // Reviewed Handoff has no unpinned state: releasing leaves the session
    // with implementation tools, where an implemented plan used to leave it.
    const requested = request.phase === 'plan' ? 'plan' : 'implement';
    const current = phaseForBranch(
      ctx.sessionManager.getBranch(),
      REVIEW_PHASE,
    );
    const next: Phase = requested === 'plan' ? 'planning' : 'implementation';
    if (next !== current) {
      if (
        next === 'implementation' &&
        !ctx.sessionManager
          .getBranch()
          .some(
            (entry) =>
              entry.type === 'custom' &&
              entry.customType === 'router-review-tools',
          )
      ) {
        pi.appendEntry('router-review-tools', pi.getActiveTools());
      }
      pi.appendEntry(REVIEW_PHASE, requested);
    }
    setReviewTools(pi, ctx, next);
    request.applied = true;
  });
}
