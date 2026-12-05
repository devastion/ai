/* oxlint-disable new-cap, max-lines -- TypeBox builders are capitalised; the experimental implementation remains testable here */
import type { ExtensionAPI, ExtensionToolContext } from '@earendil-works/pi-coding-agent';
import { visibleWidth, wrapTextWithAnsi } from '@earendil-works/pi-tui';
import { Type } from 'typebox';

import type { CallQueue } from './queue.ts';

const TIMEOUT = 600_000;
const MAX_LENGTH = 500;
const APPROVE = 'Approve once';
const DECLINE = 'Decline';
const HEX_BASE = 16;
const HEX_WIDTH = 4;
type Status = 'approved' | 'declined' | 'cancelled' | 'timeout' | 'unavailable';
type Params = { action: string; target: string };

// oxlint-disable-next-line complexity -- validate both the parameter shape and safe display values
function validate(params: unknown): asserts params is Params {
  if (params === null || typeof params !== 'object' || Array.isArray(params)) {
    throw new TypeError('request_approval: action and target are required');
  }
  for (const [name, value] of Object.entries(params)) {
    if (name !== 'action' && name !== 'target') {
      throw new Error(`request_approval: unexpected parameter ${name}`);
    }
    if (
      typeof value !== 'string' ||
      value.trim() === '' ||
      value.length > MAX_LENGTH ||
      /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
    ) {
      throw new Error(
        `request_approval: ${name} must be a nonblank single line of at most ${String(MAX_LENGTH)} characters without controls`,
      );
    }
  }
  if (
    !('action' in params) ||
    !('target' in params) ||
    typeof params.action !== 'string' ||
    typeof params.target !== 'string'
  ) {
    throw new TypeError('request_approval: action and target are required');
  }
}

function displayValue(value: string): string {
  return JSON.stringify(value).replaceAll(
    /\p{White_Space}/gu,
    (space) => `\\u${(space.codePointAt(0) ?? 0).toString(HEX_BASE).padStart(HEX_WIDTH, '0')}`,
  );
}

async function prompt(
  ctx: ExtensionToolContext,
  params: Params,
  signal: AbortSignal,
  timeout: number,
): Promise<Status> {
  if (ctx.mode !== 'tui') {
    const choice = await ctx.ui.select(
      `Approval requested (JSON strings; whitespace escaped)\nAction: ${displayValue(params.action)}\nTarget: ${displayValue(params.target)}`,
      [DECLINE, APPROVE],
      { signal, timeout, blockedKind: 'question' },
    );
    if (choice === APPROVE) {
      return 'approved';
    }
    return choice === DECLINE ? 'declined' : 'cancelled';
  }
  return ctx.ui.custom<Status>(
    (tui, _theme, keys, done) => {
      let selected: Status | undefined;
      let renderedSelection: Status | undefined;
      let renderedWidth = 0;
      let renderedColumns = 0;
      let renderedRows = 0;
      let fits = false;
      function abort(): void {
        done('cancelled');
      }
      signal.addEventListener('abort', abort, { once: true });
      if (signal.aborted) {
        abort();
      }
      return {
        // oxlint-disable-next-line complexity -- reject invalid dimensions and clipped content
        render: (width) => {
          renderedWidth = width;
          renderedColumns = tui.terminal.columns;
          renderedRows = tui.terminal.rows;
          const lines = [
            'Approval requested (JSON; whitespace escaped)',
            `Action: ${displayValue(params.action)}`,
            `Target: ${displayValue(params.target)}`,
            `${selected === 'declined' ? '> ' : '  '}${DECLINE}`,
            `${selected === 'approved' ? '> ' : '  '}${APPROVE}`,
            'Up/down: choose; Enter: confirm; Escape: cancel.',
          ];
          fits =
            Number.isSafeInteger(width) &&
            width > 0 &&
            Number.isSafeInteger(renderedColumns) &&
            renderedColumns >= width &&
            Number.isSafeInteger(renderedRows) &&
            renderedRows > 0 &&
            lines.length <= renderedRows &&
            lines.every((line) => visibleWidth(line) <= width);
          renderedSelection = fits ? selected : undefined;
          return fits
            ? lines
            : wrapTextWithAnsi('Screen too small; resize or cancel.', Math.max(width, 1)).slice(
                0,
                Math.max(renderedRows, 0),
              );
        },
        // oxlint-disable-next-line complexity -- input routing also checks the last rendered dimensions
        handleInput: (data) => {
          if (keys.matches(data, 'tui.select.cancel')) {
            done('cancelled');
          } else if (keys.matches(data, 'tui.select.up')) {
            renderedSelection = undefined;
            selected = 'declined';
            tui.requestRender();
          } else if (keys.matches(data, 'tui.select.down')) {
            renderedSelection = undefined;
            selected = 'approved';
            tui.requestRender();
          } else if (
            keys.matches(data, 'tui.select.confirm') &&
            selected !== undefined &&
            (selected === 'declined' ||
              (fits &&
                renderedSelection === 'approved' &&
                renderedWidth > 0 &&
                renderedColumns === tui.terminal.columns &&
                renderedRows === tui.terminal.rows))
          ) {
            done(selected);
          }
        },
        invalidate: () => {
          /* rendering reads current dimensions */
        },
        dispose: () => {
          signal.removeEventListener('abort', abort);
        },
      };
    },
    {
      overlay: false,
      blocked: { kind: 'question', message: 'request_approval: waiting for consent' },
    },
  );
}

function signals(
  first: AbortSignal | undefined,
  second: AbortSignal | undefined,
): AbortSignal | undefined {
  if (first === undefined) {
    return second;
  }
  if (second === undefined) {
    return first;
  }
  return AbortSignal.any([first, second]);
}

async function request(
  ctx: ExtensionToolContext,
  params: Params,
  signal: AbortSignal | undefined,
  queue: CallQueue,
): Promise<Status> {
  const deadline = Date.now() + TIMEOUT;
  const controller = new AbortController();
  const combined = signals(signal, controller.signal);
  let onAbort: (() => void) | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // The caller can return while the queue remains occupied until the UI promise settles.
  // oxlint-disable-next-line promise/avoid-new -- bridge abort and timeout events into the queue race
  const interrupted = new Promise<Status>((resolve) => {
    onAbort = () => {
      controller.abort();
      resolve('cancelled');
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      controller.abort();
      resolve('timeout');
    }, TIMEOUT);
    if (signal?.aborted === true) {
      onAbort();
    }
  });
  const queued = queue.run(async (): Promise<Status> => {
    if (signal?.aborted === true || controller.signal.aborted) {
      return 'cancelled';
    }
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      return 'timeout';
    }
    if (!ctx.hasUI || combined === undefined) {
      return 'unavailable';
    }
    try {
      const status = await prompt(ctx, params, combined, remaining);
      if (combined.aborted) {
        return 'cancelled';
      }
      return Date.now() >= deadline ? 'timeout' : status;
    } catch {
      return 'unavailable';
    }
  });
  try {
    return await Promise.race([queued, interrupted]);
  } finally {
    clearTimeout(timer);
    if (onAbort !== undefined) {
      signal?.removeEventListener('abort', onAbort);
    }
    controller.abort();
  }
}

const ApprovalStatusSchema = Type.Union([
  Type.Literal('approved'),
  Type.Literal('declined'),
  Type.Literal('cancelled'),
  Type.Literal('timeout'),
  Type.Literal('unavailable'),
]);

export async function executeExperimentalApprovalForTests(
  ctx: ExtensionToolContext,
  params: Params,
  signal: AbortSignal | undefined,
  queue: CallQueue,
): Promise<{
  content: Array<{ type: 'text'; text: string }>;
  details: Record<string, unknown>;
  structuredContent: Record<string, unknown>;
}> {
  validate(params);
  const status = await request(ctx, params, signals(signal, ctx.signal), queue);
  const details = { status, action: params.action, target: params.target };
  return {
    content: [
      {
        type: 'text' as const,
        text: `Consent: ${status}. Action: ${params.action}; target: ${params.target}. This description is advisory and not enforced. Changed actions or targets require fresh consent.`,
      },
    ],
    details,
    structuredContent: details,
  };
}

export function registerApproval(pi: ExtensionAPI): void {
  pi.registerTool({
    name: 'request_approval',
    label: 'Request approval',
    description:
      'Execution is disabled: no verified presentation capability is available for approval.',
    promptSnippet: 'request_approval: disabled; cannot obtain consent',
    promptGuidelines: [
      'Do not use request_approval for consent; execution is disabled and always unavailable.',
    ],
    parameters: Type.Object(
      {
        action: Type.String({ maxLength: MAX_LENGTH }),
        target: Type.String({ maxLength: MAX_LENGTH }),
      },
      { additionalProperties: false },
    ),
    outputSchema: Type.Object({
      status: ApprovalStatusSchema,
      action: Type.String(),
      target: Type.String(),
    }),
    exposure: 'direct',
    defaultActive: false,
    // oxlint-disable-next-line require-await, typescript/require-await -- pi expects validation failures as rejected promises
    execute: async (_id, params) => {
      validate(params);
      const details = {
        status: 'unavailable' as const,
        action: params.action,
        target: params.target,
      };
      return {
        content: [
          {
            type: 'text',
            text: 'Consent: unavailable. Execution is disabled because there is no verified presentation capability for the complete action and target. No approval was granted.',
          },
        ],
        details,
        structuredContent: details,
      };
    },
  });
}
