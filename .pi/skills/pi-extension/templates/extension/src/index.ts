import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { Type } from 'typebox';

/**
 * __NAME__: __DESCRIPTION__
 */

export type State = { items: string[] };

const TOOL = '__TOOL_NAME__';

/** Rebuild state from the current branch: the latest result of this tool wins. */
export function stateFromBranch(entries: readonly unknown[]): State {
  let state: State = { items: [] };
  for (const entry of entries as Array<{
    type?: string;
    message?: { role?: string; toolName?: string; details?: State };
  }>) {
    if (
      entry.type === 'message' &&
      entry.message?.role === 'toolResult' &&
      entry.message.toolName === TOOL
    ) {
      state = entry.message.details ?? state;
    }
  }
  return state;
}

export default function (pi: ExtensionAPI) {
  let state: State = { items: [] };

  // Rebuild on session start AND tree navigation, so state matches the current branch.
  const rebuild = async (_event: unknown, ctx: ExtensionContext) => {
    state = stateFromBranch(ctx.sessionManager.getBranch());
  };
  pi.on('session_start', rebuild);
  pi.on('session_tree', rebuild);

  pi.on('session_shutdown', async () => {
    // Stop timers, processes and watchers started by this extension.
  });

  pi.registerTool({
    name: TOOL,
    label: '__NAME__',
    description: 'Add an item to the list and return the full list.',
    promptGuidelines: [`Use ${TOOL} when the user asks to record an item.`],
    parameters: Type.Object({
      text: Type.String({ description: 'Item to add' }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, _ctx) {
      const text = params.text.trim();
      if (!text) {
        throw new Error('text must not be empty');
      }
      state = { items: [...state.items, text] };
      return {
        content: [{ type: 'text', text: state.items.map((t, i) => `${i + 1}. ${t}`).join('\n') }],
        details: state,
      };
    },
  });

  pi.registerCommand('__NAME__', {
    description: 'Show the current items',
    handler: async (_args, ctx) => {
      ctx.ui.notify(state.items.join(', ') || '(empty)', 'info');
    },
  });
}
